import { createHmac } from 'node:crypto';
import {
  bookingSchema,
  bookingTicketsSchema,
  holdSchema,
  myBookingListSchema,
} from '@reservex/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app';
import { createFakeEmailSender } from '../../common/email/fake-email-sender';
import { createFakePaymentGateway } from '../../common/payments/fake-payment-gateway';
import type { JobQueue } from '../../common/queue/job-queue';
import { createUnitOfWork } from '../../common/unit-of-work';
import { createJobHandlers } from '../../jobs';
import { createTestDatabase } from '../../test/database';
import { createShowFixture } from '../../test/fixtures';
import { buildSilentLogger, buildTestEnv } from '../../test/helpers';
import { signAccessToken } from '../auth';
import { HOLD_SWEEP_JOB } from '../holds';
import { generateShowInventory } from '../inventory';
import { createShowsRepository } from '../shows';
import { createUsersRepository } from '../users';
import { TICKET_EMAIL_JOB } from './index';

const database = createTestDatabase();
const logger = buildSilentLogger();
const env = buildTestEnv({ HOLD_RATE_LIMIT_MAX: 1_000 });
const gateway = createFakePaymentGateway();
const enqueue = vi.fn<JobQueue['enqueue']>(() => Promise.resolve());
const jobs = { enqueue } as unknown as JobQueue;
const app = createApp({ env, logger, db: database.db, gateway, jobs });

let showId: string;
let seatIds: string[];
let token: string;

beforeEach(async () => {
  enqueue.mockClear();
  await database.reset();
  await createUnitOfWork(database.db)(async (tx) => {
    const fixture = await createShowFixture(tx);
    for (const section of fixture.sections) {
      await createShowsRepository(tx).setPrice(fixture.showId, section.id, 500_00);
    }
    await generateShowInventory(tx, fixture.showId);
    showId = fixture.showId;
  });
  const { rows } = await database.pool.query<{ seat_id: string }>(
    'select seat_id from show_seats order by seat_id',
  );
  seatIds = rows.map((row) => row.seat_id);
  token = await signedIn('asha');
});
afterAll(() => database.close());

async function signedIn(name: string, role: 'customer' | 'organizer' = 'customer') {
  const { id } = await createUsersRepository(database.db).upsertByEmail({
    email: `${name}@example.com`,
    passwordHash: 'not-a-real-hash',
    fullName: name,
    role,
  });
  return `Bearer ${signAccessToken({ userId: id, role }, env.JWT_ACCESS_SECRET)}`;
}

const post = (path: string, body: object, as = token) =>
  request(app)
    .post(`/api/v1${path}`)
    .set('Authorization', as)
    .set('Idempotency-Key', crypto.randomUUID())
    .send(body);
const get = (path: string, as = token) =>
  request(app).get(`/api/v1${path}`).set('Authorization', as);

async function booked(seats = seatIds.slice(0, 2)) {
  const hold = await post(`/shows/${showId}/holds`, { seatIds: seats }).expect(201);
  const res = await post('/bookings', { holdId: holdSchema.parse(hold.body).id }).expect(201);
  return bookingSchema.parse(res.body);
}

type Booked = Awaited<ReturnType<typeof booked>>;

function verify(booking: Booked) {
  const orderId = booking.payment!.orderId;
  const paymentId = `pay_${booking.id}`;
  return post(`/bookings/${booking.id}/payment/verify`, {
    razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: gateway.signPayment(orderId, paymentId),
  }).expect(200);
}

async function ticketsOf(bookingId: string) {
  const res = await get(`/bookings/${bookingId}/tickets`).expect(200);
  expect(res.headers['cache-control']).toBe('no-store');
  return bookingTicketsSchema.parse(res.body);
}

const jobsWith = (email = createFakeEmailSender(logger)) => ({
  email,
  handlers: createJobHandlers({
    db: database.db,
    logger,
    gateway,
    email,
    qrSecret: env.QR_SECRET,
    webUrl: 'https://tickets.example.com',
  }),
});

describe('tickets', () => {
  it('issues one signed ticket per seat, once, when the booking is confirmed', async () => {
    const booking = await booked();
    expect((await ticketsOf(booking.id)).tickets).toEqual([]);

    await verify(booking);
    await verify(booking);

    const { status, tickets } = await ticketsOf(booking.id);
    expect(status).toBe('confirmed');
    expect(tickets).toHaveLength(2);
    for (const ticket of tickets) {
      const [id, signature] = ticket.qrToken.split('.');
      expect(Buffer.from(id!, 'base64url').toString()).toBe(ticket.id);
      expect(signature).toBe(
        createHmac('sha256', env.QR_SECRET).update(ticket.id).digest('base64url'),
      );
    }
  });

  it('shows tickets to their owner only', async () => {
    const booking = await booked();
    await verify(booking);
    const path = `/bookings/${booking.id}/tickets`;

    await get(path, await signedIn('ravi')).expect(404);
    await get(path, await signedIn('olive', 'organizer')).expect(403);
    await request(app).get(`/api/v1${path}`).expect(401);
  });

  it('cannot hold two live tickets for one seat of a show', async () => {
    await verify(await booked());

    await expect(
      database.pool.query(`
        insert into tickets (booking_id, show_id, seat_id, qr_token)
        select booking_id, show_id, seat_id, 'another-token' from tickets limit 1`),
    ).rejects.toMatchObject({ constraint: 'uq_tickets_show_id_seat_id' });
  });
});

describe('ticket email', () => {
  it('is queued on confirmation and sent once, with a link and no QR token', async () => {
    const booking = await booked();
    await verify(booking);
    expect(enqueue).toHaveBeenCalledWith(
      TICKET_EMAIL_JOB,
      { bookingId: booking.id },
      { jobId: `ticket-email-${booking.id}` },
    );
    const { email, handlers } = jobsWith();

    await handlers[TICKET_EMAIL_JOB]!({ bookingId: booking.id });
    await handlers[TICKET_EMAIL_JOB]!({ bookingId: booking.id });

    expect(email.sent).toHaveLength(1);
    const [message] = email.sent;
    expect(message!.to).toBe('asha@example.com');
    expect(message!.text).toContain(`https://tickets.example.com/bookings/${booking.id}/tickets`);
    for (const ticket of (await ticketsOf(booking.id)).tickets) {
      expect(message!.text).toContain(`${ticket.rowLabel}${ticket.seatNumber}`);
      expect(message!.text).not.toContain(ticket.qrToken);
    }
  });

  it('is not sent for an unpaid booking', async () => {
    const booking = await booked();
    const { email, handlers } = jobsWith();

    await handlers[TICKET_EMAIL_JOB]!({ bookingId: booking.id });

    expect(email.sent).toEqual([]);
  });

  it('is sent by the sweeper after the job was lost or failed', async () => {
    const booking = await booked();
    await verify(booking);
    const { email, handlers } = jobsWith();
    const send = vi.spyOn(email, 'send').mockRejectedValueOnce(new Error('SMTP down'));

    await expect(handlers[TICKET_EMAIL_JOB]!({ bookingId: booking.id })).rejects.toThrow();
    await database.pool.query(`update bookings set confirmed_at = now() - interval '10 minutes'`);
    await handlers[HOLD_SWEEP_JOB]!({});
    await handlers[HOLD_SWEEP_JOB]!({});

    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe('GET /me/bookings', () => {
  it('lists your own bookings, newest first, a page at a time', async () => {
    const first = await booked(seatIds.slice(0, 1));
    await verify(first);
    const second = await booked(seatIds.slice(1, 3));

    const page1 = myBookingListSchema.parse((await get('/me/bookings?limit=1').expect(200)).body);
    const page2 = myBookingListSchema.parse(
      (await get(`/me/bookings?limit=1&cursor=${page1.nextCursor!}`).expect(200)).body,
    );

    expect(page1.items.map((item) => item.id)).toEqual([second.id]);
    expect(page1.items[0]!.seats).toHaveLength(2);
    expect(page2.items.map((item) => [item.id, item.status])).toEqual([[first.id, 'confirmed']]);
    expect(page2.nextCursor).toBeNull();
    const other = await get('/me/bookings', await signedIn('ravi')).expect(200);
    expect(other.body).toEqual({ items: [], nextCursor: null });
    await get('/me/bookings?cursor=junk').expect(400);
  });
});
