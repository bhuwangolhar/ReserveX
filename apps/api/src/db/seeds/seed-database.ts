import { DEMO_PASSWORD } from '@reservex/shared';
import type { UserRole } from '@reservex/shared';
import { hashPassword } from '../../common/password';
import { createUnitOfWork, type Transaction } from '../../common/unit-of-work';
import { createEventsRepository } from '../../modules/events';
import { generateShowInventory } from '../../modules/inventory';
import { createShowsRepository, type ShowTimes } from '../../modules/shows';
import { createSystemRepository } from '../../modules/system';
import { createUsersRepository } from '../../modules/users';
import { buildVenue, type BuiltVenue } from '../../modules/venues';
import type { Database } from '../client';
import { DEMO_USERS, SEED_EVENTS, SEED_SHOWS, SEED_VENUES } from './seed-data';

export interface SeedOptions {
  adminPassword: string;
  /** Deletes all data first, in the same transaction, so visitors never see an empty site. */
  reset?: boolean;
}

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const IST_OFFSET_MS = 5.5 * HOUR_MS;

/** A 19:00 IST show, 2.5 hours long, on the given day after `now`. */
function showTimes(now: Date, daysFromToday: number): ShowTimes {
  const todayIst = Math.floor((now.getTime() + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;
  const startsAt = todayIst + daysFromToday * DAY_MS + 19 * HOUR_MS;
  return {
    startsAt: new Date(startsAt),
    endsAt: new Date(startsAt + 2.5 * HOUR_MS),
    salesOpenAt: new Date(todayIst),
  };
}

async function seedUsers(tx: Transaction, hashes: Record<UserRole, string>) {
  const users = createUsersRepository(tx);
  const save = (role: UserRole) =>
    users.upsertByEmail({ ...DEMO_USERS[role], role, passwordHash: hashes[role] });

  await save('customer');
  await save('admin');
  return save('organizer');
}

async function seedShows(tx: Transaction, venues: Map<string, BuiltVenue>): Promise<void> {
  const shows = createShowsRepository(tx);
  const now = await shows.currentTime();

  for (const { id, event, daysFromToday } of SEED_SHOWS) {
    const times = showTimes(now, daysFromToday);
    const existing = await shows.findById(id);

    if (!existing) {
      await shows.create({
        id,
        eventId: event.id,
        venueId: event.venue.id,
        status: 'on_sale',
        ...times,
      });
    } else if (existing.startsAt <= now) {
      // Keeps the demo bookable however long ago it was first seeded.
      await shows.reschedule(id, times);
    }

    for (const [position, section] of venues.get(event.venue.id)!.sections.entries()) {
      await shows.setPrice(id, section.id, event.venue.prices[position]!);
    }
    await generateShowInventory(tx, id);
  }
}

/** Idempotent: safe to run any number of times. All or nothing. */
export async function seedDatabase(
  db: Database,
  { adminPassword, reset = false }: SeedOptions,
): Promise<void> {
  // Hashing is slow on purpose, so it happens before the transaction opens.
  const hashes: Record<UserRole, string> = {
    customer: await hashPassword(DEMO_PASSWORD),
    organizer: await hashPassword(DEMO_PASSWORD),
    admin: await hashPassword(adminPassword),
  };

  await createUnitOfWork(db)(
    async (tx) => {
      const system = createSystemRepository(tx);
      if (reset) await system.deleteAllData();

      const organizer = await seedUsers(tx, hashes);

      const venues = new Map<string, BuiltVenue>();
      for (const { layout, prices: _prices, ...venue } of SEED_VENUES) {
        venues.set(venue.id, await buildVenue(tx, venue, layout));
      }

      const events = createEventsRepository(tx);
      for (const { venue, ...event } of SEED_EVENTS) {
        await events.upsert({
          ...event,
          organizerId: organizer.id,
          city: venue.city,
          status: 'published',
        });
      }

      await seedShows(tx, venues);
      await system.upsert('seed.version', '1');
    },
    // Far above Prisma's 5 s default: seeding a remote database takes many round trips.
    { maxWait: 15_000, timeout: 180_000 },
  );
}
