import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyPassword } from '../../common/password';
import { createTestDatabase } from '../../test/database';
import { insertTestBooking } from '../../test/fixtures';
import { DEMO_PASSWORD } from '@reservex/shared';
import { DEMO_USERS } from './seed-data';
import { seedDatabase } from './seed-database';

const database = createTestDatabase();
const ADMIN_PASSWORD = 'admin-password-for-tests';
const seed = () => seedDatabase(database.db, { adminPassword: ADMIN_PASSWORD });

async function counts() {
  const { rows } = await database.pool.query(
    `select (select count(*) from users)::int as users,
            (select count(*) from venues)::int as venues,
            (select count(*) from events where status = 'published')::int as events,
            (select count(*) from shows)::int as shows,
            (select count(*) from seats)::int as seats,
            (select count(*) from show_seats)::int as "showSeats"`,
  );
  return rows[0] as Record<string, number>;
}

// 1,000 + 240 + 100 seats; 8, 6 and 6 shows.
const EXPECTED = { users: 3, venues: 3, events: 10, shows: 20, seats: 1340, showSeats: 10_040 };

beforeAll(async () => {
  await database.reset();
  await seed();
});
afterAll(() => database.close());

describe('seedDatabase', () => {
  it('creates the demo catalogue with full inventory', async () => {
    await expect(counts()).resolves.toEqual(EXPECTED);
  });

  it('schedules every show in the future at 19:00 IST', async () => {
    const { rows } = await database.pool.query(
      `select count(*)::int as wrong from shows
       where starts_at <= now()
          or to_char(starts_at at time zone 'Asia/Kolkata', 'HH24:MI') <> '19:00'`,
    );
    expect(rows).toEqual([{ wrong: 0 }]);
  });

  it('stores argon2 hashes that match the demo and admin passwords', async () => {
    const { rows } = await database.pool.query<{ email: string; password_hash: string }>(
      'select email::text, password_hash from users',
    );
    const hashOf = (email: string) => rows.find((row) => row.email === email)!.password_hash;

    await expect(verifyPassword(hashOf(DEMO_USERS.customer.email), DEMO_PASSWORD)).resolves.toBe(
      true,
    );
    await expect(verifyPassword(hashOf(DEMO_USERS.admin.email), ADMIN_PASSWORD)).resolves.toBe(
      true,
    );
    await expect(verifyPassword(hashOf(DEMO_USERS.admin.email), DEMO_PASSWORD)).resolves.toBe(
      false,
    );
  });

  it('is idempotent, keeps booked state and moves past shows forward', async () => {
    const SHOW = '30000000-0000-4000-8000-000000000001';
    await database.pool.query(
      `update shows set starts_at = now() - interval '2 days', ends_at = now() - interval '1 day',
         sales_open_at = now() - interval '3 days' where id = $1`,
      [SHOW],
    );
    await database.pool.query(
      `update show_seats set status = 'booked', booking_id = $2
       where show_id = $1 and seat_id = (select seat_id from show_seats where show_id = $1 limit 1)`,
      [SHOW, await insertTestBooking(database.pool, SHOW)],
    );

    await seed();

    await expect(counts()).resolves.toEqual(EXPECTED);
    const { rows } = await database.pool.query(
      `select s.starts_at > now() as future,
         (select count(*) from show_seats x where x.show_id = s.id and x.status = 'booked')::int as booked
       from shows s where s.id = $1`,
      [SHOW],
    );
    expect(rows).toEqual([{ future: true, booked: 1 }]);
  });

  // Last, because it replaces the data the tests above look at.
  it('reset deletes what visitors wrote and keeps the migration history', async () => {
    const migrations = async () => {
      const { rows } = await database.pool.query<{ n: number }>(
        'select count(*)::int as n from _prisma_migrations',
      );
      return rows[0]!.n;
    };
    const before = await migrations();
    await database.pool.query(
      `insert into users (email, password_hash, full_name, role)
       values ('visitor@example.com', 'not-a-real-hash', 'A Visitor', 'customer')`,
    );

    await seedDatabase(database.db, { adminPassword: ADMIN_PASSWORD, reset: true });

    await expect(counts()).resolves.toEqual(EXPECTED);
    const { rows } = await database.pool.query(
      'select (select count(*) from bookings)::int as bookings',
    );
    expect(rows[0]).toEqual({ bookings: 0 });
    await expect(migrations()).resolves.toBe(before);
    expect(before).toBeGreaterThan(0);
  });
});
