import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createLogger } from '../common/logger';
import { createUnitOfWork } from '../common/unit-of-work';
import { createDb, createPool } from '../db/client';
import { seedDatabase } from '../db/seeds/seed-database';
import { signAccessToken } from '../modules/auth';
import { createEventsRepository } from '../modules/events';
import { generateShowInventory } from '../modules/inventory';
import { createShowsRepository } from '../modules/shows';
import { createUsersRepository } from '../modules/users';
import { buildVenue } from '../modules/venues';

const USERS = 500;
/** The first is the hot show of scenario B; scenario C buys from all of them. */
const SALE_SHOWS = 10;
const BEST_SEATS = 200;

export interface LoadData {
  tokens: string[];
  eventIds: string[];
  showIds: string[];
  hot: { showId: string; seatIds: string[] };
  saleShows: { id: string; seatIds: string[] }[];
}

/**
 * Seeds an empty database and adds what the scenarios need. Writes the ids and one access token
 * per user for k6. Tokens last 15 minutes, so prepare just before a run.
 */
export async function prepareLoadData({
  connectionString,
  jwtSecret,
  outFile,
}: {
  connectionString: string;
  jwtSecret: string;
  outFile: string;
}): Promise<void> {
  const logger = createLogger({ LOG_LEVEL: 'error', NODE_ENV: 'production' });
  const pool = createPool({ connectionString, max: 5, logger });
  const db = createDb(pool);
  try {
    await seedDatabase(db, { adminPassword: crypto.randomUUID() });

    const users = createUsersRepository(db);
    const organizer = await users.upsertByEmail({
      email: 'load-organizer@example.com',
      passwordHash: 'not-a-real-hash',
      fullName: 'Load Organizer',
      role: 'organizer',
    });
    const tokens: string[] = [];
    for (let index = 0; index < USERS; index += 1) {
      const { id } = await users.upsertByEmail({
        email: `load-${String(index)}@example.com`,
        passwordHash: 'not-a-real-hash',
        fullName: `Load User ${String(index)}`,
        role: 'customer',
      });
      tokens.push(signAccessToken({ userId: id, role: 'customer' }, jwtSecret));
    }

    const showIds = await createUnitOfWork(db)(
      async (tx) => {
        // 1,000 seats: 5 rows of the best ones in front of 20 more.
        const venue = await buildVenue(
          tx,
          { id: crypto.randomUUID(), name: 'Load Arena', city: 'Pune', address: 'Load test' },
          {
            sections: [
              { name: 'Best', rows: 5, seatsPerRow: 40 },
              { name: 'Standard', rows: 20, seatsPerRow: 40 },
            ],
          },
        );
        const eventId = crypto.randomUUID();
        await createEventsRepository(tx).upsert({
          id: eventId,
          organizerId: organizer.id,
          title: 'Load Test Night',
          description: 'For load tests',
          category: 'music',
          city: 'Pune',
          status: 'published',
        });
        const shows = createShowsRepository(tx);
        const now = await shows.currentTime();
        const ids = [];
        for (let index = 0; index < SALE_SHOWS; index += 1) {
          const id = crypto.randomUUID();
          const startsAt = new Date(now.getTime() + (7 + index) * 86_400_000);
          await shows.create({
            id,
            eventId,
            venueId: venue.id,
            status: 'on_sale',
            salesOpenAt: now,
            startsAt,
            endsAt: new Date(startsAt.getTime() + 7_200_000),
          });
          for (const section of venue.sections) await shows.setPrice(id, section.id, 500_00);
          await generateShowInventory(tx, id);
          ids.push(id);
        }
        return ids;
      },
      { maxWait: 10_000, timeout: 120_000 },
    );

    const saleShows = [];
    for (const id of showIds) {
      const { rows } = await pool.query<{ seat_id: string }>(
        `select ss.seat_id from show_seats ss join seats se on se.id = ss.seat_id
         where ss.show_id = $1 order by se.y, se.x`,
        [id],
      );
      saleShows.push({ id, seatIds: rows.map((row) => row.seat_id) });
    }

    const published = await pool.query<{ event_id: string; show_id: string }>(
      `select e.id as event_id, s.id as show_id from events e join shows s on s.event_id = e.id
       where e.status = 'published' and s.starts_at > now() and s.status in ('scheduled', 'on_sale')`,
    );
    // Statistics for the planner, as autovacuum would have them on a database that has run a while.
    await pool.query('analyze');

    const data: LoadData = {
      tokens,
      eventIds: [...new Set(published.rows.map((row) => row.event_id))],
      showIds: published.rows.map((row) => row.show_id),
      hot: { showId: saleShows[0]!.id, seatIds: saleShows[0]!.seatIds.slice(0, BEST_SEATS) },
      saleShows,
    };
    await mkdir(path.dirname(outFile), { recursive: true });
    await writeFile(outFile, JSON.stringify(data));
  } finally {
    await pool.end();
  }
}
