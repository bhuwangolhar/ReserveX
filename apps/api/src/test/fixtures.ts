import type { Pool } from 'pg';
import type { VenueLayoutInput } from '@reservex/shared';
import type { Transaction } from '../common/unit-of-work';
import { createEventsRepository } from '../modules/events';
import { createShowsRepository } from '../modules/shows';
import { createUsersRepository } from '../modules/users';
import { buildVenue } from '../modules/venues';

export const SMALL_LAYOUT: VenueLayoutInput = {
  sections: [
    { name: 'Front', rows: 1, seatsPerRow: 4 },
    { name: 'Back', rows: 2, seatsPerRow: 3 },
  ],
};

export const FIXTURE_SHOW_ID = '30000000-0000-4000-8000-0000000000ff';
const EVENT_ID = '20000000-0000-4000-8000-0000000000ff';
const VENUE_ID = '10000000-0000-4000-8000-0000000000ff';

/** An organizer, a 10-seat venue, an event and a show. No prices and no inventory yet. */
export async function createShowFixture(tx: Transaction) {
  const { id: organizerId } = await createUsersRepository(tx).upsertByEmail({
    email: 'fixture-organizer@example.com',
    passwordHash: 'not-a-real-hash',
    fullName: 'Fixture Organizer',
    role: 'organizer',
  });
  const venue = await buildVenue(
    tx,
    { id: VENUE_ID, name: 'Fixture Hall', city: 'Pune', address: '1 Test Road' },
    SMALL_LAYOUT,
  );
  await createEventsRepository(tx).upsert({
    id: EVENT_ID,
    organizerId,
    title: 'Fixture Night',
    description: 'For tests',
    category: 'music',
    city: 'Pune',
    status: 'published',
  });

  const shows = createShowsRepository(tx);
  const now = await shows.currentTime();
  const startsAt = new Date(now.getTime() + 86_400_000);
  await shows.create({
    id: FIXTURE_SHOW_ID,
    eventId: EVENT_ID,
    venueId: venue.id,
    status: 'on_sale',
    salesOpenAt: now,
    startsAt,
    endsAt: new Date(startsAt.getTime() + 3_600_000),
  });

  return { showId: FIXTURE_SHOW_ID, venueId: venue.id, sections: venue.sections };
}

/** A seat_holds row for tests that put a seat into 'held' by hand. Returns its id. */
export async function insertTestHold(pool: Pool, showId: string): Promise<string> {
  // 'released', so that one user can own any number of them.
  const { rows } = await pool.query<{ id: string }>(
    `insert into seat_holds (user_id, show_id, status, expires_at)
     select id, $1, 'released', now() + interval '5 minutes' from users limit 1
     returning id`,
    [showId],
  );
  return rows[0]!.id;
}

/** A confirmed booking for tests that mark a seat 'booked' by hand. Returns its id. */
export async function insertTestBooking(pool: Pool, showId: string): Promise<string> {
  const holdId = await insertTestHold(pool, showId);
  const { rows } = await pool.query<{ id: string }>(
    `insert into bookings (user_id, show_id, hold_id, status, total_paise, grace_until)
     select user_id, show_id, id, 'confirmed', 100, expires_at from seat_holds where id = $1
     returning id`,
    [holdId],
  );
  return rows[0]!.id;
}
