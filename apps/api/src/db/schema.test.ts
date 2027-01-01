import {
  EVENT_CATEGORIES,
  EVENT_STATUSES,
  SEAT_STATUSES,
  BOOKING_STATUSES,
  PAYMENT_PROVIDERS,
  PAYMENT_STATUSES,
  REFUND_STATUSES,
  TICKET_STATUSES,
  HOLD_STATUSES,
  SHOW_STATUSES,
  USER_ROLES,
} from '@reservex/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createUnitOfWork } from '../common/unit-of-work';
import { generateShowInventory } from '../modules/inventory';
import { createShowsRepository } from '../modules/shows';
import { createTestDatabase } from '../test/database';
import { createShowFixture, FIXTURE_SHOW_ID, insertTestHold } from '../test/fixtures';

const database = createTestDatabase();
const run = (sql: string) => database.pool.query(sql);

beforeAll(async () => {
  await database.reset();
  await createUnitOfWork(database.db)(async (tx) => {
    const { showId, sections } = await createShowFixture(tx);
    const shows = createShowsRepository(tx);
    for (const section of sections) await shows.setPrice(showId, section.id, 500);
    await generateShowInventory(tx, showId);
  });
});
afterAll(() => database.close());

// A failed statement changes nothing, so the cases can share one fixture.
const ONE_SEAT = 'where seat_id = (select id from seats order by row_label, seat_number limit 1)';

describe('database constraints', () => {
  it.each([
    [
      'a held seat without a hold',
      `update show_seats set status = 'held', held_until = now() ${ONE_SEAT}`,
      'ck_show_seats_held_fields',
    ],
    [
      'a held seat without an expiry',
      `update show_seats set status = 'held', hold_id = gen_random_uuid() ${ONE_SEAT}`,
      'ck_show_seats_held_fields',
    ],
    [
      'a booked seat without a booking',
      `update show_seats set status = 'booked' ${ONE_SEAT}`,
      'ck_show_seats_booked_fields',
    ],
    [
      'an unknown seat status',
      `update show_seats set status = 'sold' ${ONE_SEAT}`,
      'ck_show_seats_status',
    ],
    [
      'a second inventory row for a seat',
      'insert into show_seats (show_id, seat_id, price_paise) select show_id, seat_id, 1 from show_seats limit 1',
      'pk_show_seats',
    ],
    [
      'a free price tier',
      'update price_tiers set price_paise = 0',
      'ck_price_tiers_price_paise_positive',
    ],
    [
      'a show ending before it starts',
      'update shows set ends_at = starts_at',
      'ck_shows_ends_after_start',
    ],
    [
      'sales opening after the show starts',
      `update shows set sales_open_at = starts_at + interval '1 minute'`,
      'ck_shows_sales_open_before_start',
    ],
    ['an unknown role', `update users set role = 'owner'`, 'ck_users_role'],
    [
      'an email that differs only in case',
      `insert into users (email, password_hash, full_name)
       values ('FIXTURE-Organizer@Example.com', 'x', 'Copy')`,
      'uq_users_email',
    ],
    [
      'a repeated seat label',
      `insert into seats (venue_id, section_id, row_label, seat_number, x, y)
       select venue_id, section_id, row_label, seat_number, 50, 50 from seats limit 1`,
      'uq_seats_venue_id_row_label_seat_number',
    ],
  ])('rejects %s', async (_name, sql, constraint) => {
    await expect(run(sql)).rejects.toMatchObject({ constraint });
  });

  it('rejects a seat that names a section of another venue', async () => {
    await run(`insert into venues (id, name, city, address, layout)
               values ('10000000-0000-4000-8000-0000000000aa', 'Other', 'Pune', 'x', '{}')`);
    await expect(
      run(`insert into seats (venue_id, section_id, row_label, seat_number, x, y)
           select '10000000-0000-4000-8000-0000000000aa', id, 'Z', 1, 0, 0 from sections limit 1`),
    ).rejects.toMatchObject({ constraint: 'fk_seats_section_id' });
  });

  it('allows a held seat with both fields and advances updated_at', async () => {
    const holdId = await insertTestHold(database.pool, FIXTURE_SHOW_ID);
    const { rows } = await run(
      `update show_seats set status = 'held', hold_id = '${holdId}',
         held_until = now() + interval '5 minutes'
       ${ONE_SEAT} returning updated_at > (select created_at from shows limit 1) as advanced`,
    );
    expect(rows).toEqual([{ advanced: true }]);
  });

  it('rejects a hold_id that is no hold', async () => {
    await expect(
      run(`update show_seats set hold_id = gen_random_uuid() ${ONE_SEAT}`),
    ).rejects.toMatchObject({ constraint: 'fk_show_seats_hold_id' });
  });

  it('allows one active hold per user per show, and any number of finished ones', async () => {
    const insert = (status: string) =>
      run(`insert into seat_holds (user_id, show_id, status, expires_at)
           select id, '${FIXTURE_SHOW_ID}', '${status}', now() + interval '1 minute'
           from users limit 1`);
    await insert('released');
    await insert('released');
    await insert('active');
    await expect(insert('active')).rejects.toMatchObject({
      constraint: 'uq_seat_holds_user_id_show_id_active',
    });
    await expect(insert('paid')).rejects.toMatchObject({ constraint: 'ck_seat_holds_status' });
  });

  it('rejects a booking_id that is no booking', async () => {
    await expect(
      run(`update show_seats set booking_id = gen_random_uuid() ${ONE_SEAT}`),
    ).rejects.toMatchObject({ constraint: 'fk_show_seats_booking_id' });
  });

  it('has the partial index on available seats', async () => {
    const { rows } = await run(
      `select indexdef from pg_indexes where indexname = 'idx_show_seats_show_id_available'`,
    );
    expect((rows[0] as { indexdef: string }).indexdef).toContain("WHERE (status = 'available'");
  });

  it.each([
    ['ck_users_role', USER_ROLES],
    ['ck_events_status', EVENT_STATUSES],
    ['ck_events_category', EVENT_CATEGORIES],
    ['ck_shows_status', SHOW_STATUSES],
    ['ck_show_seats_status', SEAT_STATUSES],
    ['ck_seat_holds_status', HOLD_STATUSES],
    ['ck_bookings_status', BOOKING_STATUSES],
    ['ck_payments_provider', PAYMENT_PROVIDERS],
    ['ck_payment_events_provider', PAYMENT_PROVIDERS],
    ['ck_payments_status', PAYMENT_STATUSES],
    ['ck_refunds_status', REFUND_STATUSES],
    ['ck_tickets_status', TICKET_STATUSES],
  ])('keeps %s equal to the shared list', async (constraint, expected) => {
    const { rows } = await database.pool.query<{ definition: string }>(
      'select pg_get_constraintdef(oid) as definition from pg_constraint where conname = $1',
      [constraint],
    );
    const values = [...rows[0]!.definition.matchAll(/'([a-z_]+)'::text/g)].map((match) => match[1]);
    expect(values.sort()).toEqual([...expected].sort());
  });
});
