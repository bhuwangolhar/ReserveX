import { bookingSchema, holdSchema } from '@reservex/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { createFakePaymentGateway } from '../../common/payments/fake-payment-gateway';
import { createUnitOfWork } from '../../common/unit-of-work';
import { createTestDatabase } from '../../test/database';
import { createShowFixture } from '../../test/fixtures';
import { buildSilentLogger, buildTestEnv } from '../../test/helpers';
import { signAccessToken } from '../auth';
import type { PaymentsService } from '../bookings';
import { generateShowInventory } from '../inventory';
import { createShowsRepository } from '../shows';
import { createUsersRepository } from '../users';
import { createWebhooksService } from './webhooks.service';

const database = createTestDatabase();
const logger = buildSilentLogger();
const env = buildTestEnv({ HOLD_RATE_LIMIT_MAX: 1_000 });
const gateway = createFakePaymentGateway();
const app = createApp({ env, logger, db: database.db, gateway });

let showId: string;
let seatIds: string[];
let token: string;

beforeEach(async () => {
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
  const { id } = await createUsersRepository(database.db).upsertByEmail({
    email: 'asha@example.com',
    passwordHash: 'not-a-real-hash',
    fullName: 'Asha',
    role: 'customer',
  });
  token = `Bearer ${signAccessToken({ userId: id, role: 'customer' }, env.JWT_ACCESS_SECRET)}`;
});
afterAll(() => database.close());

const post = (path: string, body: object) =>
  request(app)
    .post(`/api/v1${path}`)
    .set('Authorization', token)
    .set('Idempotency-Key', crypto.randomUUID())
    .send(body);

async function booked() {
  const hold = await post(`/shows/${showId}/holds`, { seatIds: seatIds.slice(0, 2) }).expect(201);
  const res = await post('/bookings', { holdId: holdSchema.parse(hold.body).id }).expect(201);
  return bookingSchema.parse(res.body);
}

type Booked = Awaited<ReturnType<typeof booked>>;

function paymentEvent(booking: Booked, event: string, extra: object = {}) {
  return {
    event,
    payload: {
      payment: {
        entity: {
          id: 'pay_1',
          order_id: booking.payment!.orderId,
          amount: booking.totalPaise,
          email: 'asha@example.com',
          contact: '+910000000000',
          ...extra,
        },
      },
    },
  };
}

function refundEvent(event: string) {
  return { event, payload: { refund: { entity: { id: 'rfnd_1', payment_id: 'pay_1' } } } };
}

/** Signed over the exact bytes sent, as Razorpay does. */
function deliver(
  body: object,
  { id = crypto.randomUUID(), sign = gateway }: { id?: string; sign?: typeof gateway } = {},
) {
  const raw = JSON.stringify(body, null, 2);
  return request(app)
    .post('/api/v1/webhooks/razorpay')
    .set('Content-Type', 'application/json')
    .set('X-Razorpay-Signature', sign.signWebhook(Buffer.from(raw)))
    .set('X-Razorpay-Event-Id', id)
    .send(raw);
}

async function state() {
  const { rows } = await database.pool.query<{
    booking: string;
    payment: string;
    refunds: number;
    booked: number;
  }>(`
    select b.status as booking, p.status as payment,
      (select count(*)::int from refunds) as refunds,
      (select count(*)::int from show_seats where status = 'booked') as booked
    from bookings b join payments p on p.booking_id = b.id`);
  return rows[0]!;
}

const events = async () =>
  (await database.pool.query('select * from payment_events order by created_at')).rows as {
    processed_at: Date | null;
    payload: object;
  }[];

const CONFIRMED = { booking: 'confirmed', payment: 'captured', refunds: 0, booked: 2 };
const UNPAID = { booking: 'pending_payment', payment: 'created', refunds: 0, booked: 0 };

describe('POST /webhooks/razorpay', () => {
  it('confirms a captured payment and stores the event without personal data', async () => {
    const booking = await booked();

    await deliver(paymentEvent(booking, 'payment.captured')).expect(200);

    expect(await state()).toEqual(CONFIRMED);
    const [stored] = await events();
    expect(stored!.processed_at).not.toBeNull();
    expect(JSON.stringify(stored!.payload)).not.toMatch(/asha|\+91/);
  });

  it('confirms once for duplicates and for a second event about the same payment', async () => {
    const body = paymentEvent(await booked(), 'payment.captured');

    await Promise.all([1, 2, 3].map(() => deliver(body, { id: 'evt_same' }).expect(200)));
    await deliver(body, { id: 'evt_same' }).expect(200);
    await deliver({ ...body, event: 'order.paid' }).expect(200);

    expect(await state()).toEqual(CONFIRMED);
    expect(await events()).toHaveLength(2);
  });

  it('rejects forged, altered and unsigned deliveries, storing nothing', async () => {
    const booking = await booked();
    const body = paymentEvent(booking, 'payment.captured');

    const forged = await deliver(body, { sign: createFakePaymentGateway() }).expect(400);
    expect(forged.body).toMatchObject({ error: { code: 'INVALID_SIGNATURE' } });
    await deliver(body)
      .set('X-Razorpay-Signature', gateway.signWebhook(Buffer.from(JSON.stringify(body))))
      .expect(400);
    await request(app).post('/api/v1/webhooks/razorpay').send(body).expect(400);

    expect(await state()).toEqual(UNPAID);
    expect(await events()).toEqual([]);
  });

  it('changes nothing when a signed delivery is replayed under a new event id', async () => {
    const booking = await booked();
    const body = paymentEvent(booking, 'payment.captured');
    await deliver(body, { id: 'evt_original' }).expect(200);

    // The event id is a header, outside the signature: anyone replaying can change it.
    await deliver(body, { id: 'evt_made_up' }).expect(200);

    await expect(state()).resolves.toEqual(CONFIRMED);
  });

  it('refuses a correctly signed event that is older than any retry or replay', async () => {
    const booking = await booked();
    const at = (daysAgo: number) => ({
      ...paymentEvent(booking, 'payment.captured'),
      created_at: Math.floor(Date.now() / 1000) - daysAgo * 86_400,
    });

    await deliver(at(9)).expect(400);
    await expect(events()).resolves.toHaveLength(0);
    await expect(state()).resolves.toEqual(UNPAID);

    await deliver(at(7)).expect(200);
    await expect(state()).resolves.toEqual(CONFIRMED);
  });

  it('keeps the confirmation when an older failure arrives afterwards', async () => {
    const booking = await booked();

    await deliver(paymentEvent(booking, 'payment.captured')).expect(200);
    await deliver(paymentEvent(booking, 'payment.failed', { id: 'pay_0' })).expect(200);

    expect(await state()).toEqual(CONFIRMED);
  });

  it('records a failed attempt and still accepts a later success', async () => {
    const booking = await booked();

    await deliver(
      paymentEvent(booking, 'payment.failed', { id: 'pay_0', error_reason: 'payment_timeout' }),
    ).expect(200);
    expect(await state()).toEqual({ ...UNPAID, payment: 'failed' });

    await deliver(paymentEvent(booking, 'payment.captured')).expect(200);
    expect(await state()).toEqual(CONFIRMED);
  });

  it('confirms exactly once when the callback and the webhook race', async () => {
    const booking = await booked();
    const orderId = booking.payment!.orderId;

    await Promise.all([
      deliver(paymentEvent(booking, 'payment.captured')).expect(200),
      deliver(paymentEvent(booking, 'order.paid')).expect(200),
      post(`/bookings/${booking.id}/payment/verify`, {
        razorpay_order_id: orderId,
        razorpay_payment_id: 'pay_1',
        razorpay_signature: gateway.signPayment(orderId, 'pay_1'),
      }).expect(200),
    ]);

    expect(await state()).toEqual(CONFIRMED);
  });

  it('does not confirm a different amount, and ignores other events', async () => {
    const booking = await booked();

    await deliver(paymentEvent(booking, 'payment.captured', { amount: 100 })).expect(200);
    await deliver({ event: 'invoice.paid', payload: {} }).expect(200);

    expect(await state()).toEqual(UNPAID);
  });

  it('applies refund results, and processed is final', async () => {
    const booking = await booked();
    await database.pool.query(`update bookings set status = 'cancelled'`);
    await deliver(paymentEvent(booking, 'payment.captured')).expect(200);
    expect(await state()).toMatchObject({ booking: 'cancelled', refunds: 1, booked: 0 });

    await deliver(refundEvent('refund.processed')).expect(200);
    await deliver(refundEvent('refund.failed')).expect(200);

    expect(await state()).toMatchObject({ booking: 'refunded', payment: 'refunded' });
    const { rows } = await database.pool.query('select status from refunds');
    expect(rows).toEqual([{ status: 'processed' }]);
  });

  it('handles the event again when the first attempt failed', async () => {
    let calls = 0;
    const payments = {
      finalize: () => (++calls === 1 ? Promise.reject(new Error('db down')) : Promise.resolve()),
    } as unknown as PaymentsService;
    const service = createWebhooksService({ db: database.db, gateway, logger, payments });
    const rawBody = Buffer.from(
      JSON.stringify({
        event: 'payment.captured',
        payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', amount: 100 } } },
      }),
    );
    const delivery = { rawBody, signature: gateway.signWebhook(rawBody), eventId: 'evt_retry' };

    await expect(service.receive(delivery)).rejects.toThrow('db down');
    expect((await events())[0]!.processed_at).toBeNull();
    await service.receive(delivery);
    await service.receive(delivery);

    expect(calls).toBe(2);
    expect((await events())[0]!.processed_at).not.toBeNull();
  });
});
