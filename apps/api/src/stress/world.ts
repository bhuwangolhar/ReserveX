import type { Pool } from 'pg';
import type { UserRole } from '@reservex/shared';
import { createUnitOfWork } from '../common/unit-of-work';
import type { Database } from '../db/client';
import { createEventsRepository } from '../modules/events';
import { generateShowInventory } from '../modules/inventory';
import { createShowsRepository } from '../modules/shows';
import { createUsersRepository } from '../modules/users';
import { createShowFixture } from '../test/fixtures';

export interface Actor {
  id: string;
  role: UserRole;
}

export interface World {
  customers: Actor[];
  organizer: Actor;
  admin: Actor;
  showIds: string[];
  /** An admin cancels this event halfway through the run. */
  doomedEventId: string;
}

/** A few small shows, so that many users want the same seats. */
export async function createWorld(
  db: Database,
  pool: Pool,
  { users, shows }: { users: number; shows: number },
): Promise<World> {
  const doomedEventId = crypto.randomUUID();

  const showIds = await createUnitOfWork(db)(async (tx) => {
    const fixture = await createShowFixture(tx);
    const repository = createShowsRepository(tx);
    const eventId = crypto.randomUUID();
    const organizer = await createUsersRepository(tx).upsertByEmail({
      email: 'fixture-organizer@example.com',
      passwordHash: 'not-a-real-hash',
      fullName: 'Fixture Organizer',
      role: 'organizer',
    });
    for (const id of [eventId, doomedEventId]) {
      await createEventsRepository(tx).upsert({
        id,
        organizerId: organizer.id,
        title: 'Stress Night',
        description: 'For the stress run',
        category: 'music',
        city: 'Pune',
        status: 'published',
      });
    }

    const now = await repository.currentTime();
    const ids = [fixture.showId];
    for (let index = 1; index < shows; index += 1) {
      const id = crypto.randomUUID();
      // Far enough ahead that bookings can be cancelled.
      const startsAt = new Date(now.getTime() + (3 + index) * 86_400_000);
      await repository.create({
        id,
        // Every other extra show belongs to the event that gets cancelled.
        eventId: index % 2 === 1 ? doomedEventId : eventId,
        venueId: fixture.venueId,
        status: 'on_sale',
        salesOpenAt: now,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 3_600_000),
      });
      ids.push(id);
    }
    for (const id of ids) {
      for (const section of fixture.sections) await repository.setPrice(id, section.id, 500_00);
      await generateShowInventory(tx, id);
    }
    return ids;
  });

  await pool.query(
    `update shows set starts_at = now() + interval '72 hours', ends_at = now() + interval '73 hours'
     where id = $1`,
    [showIds[0]],
  );

  const actor = async (name: string, role: UserRole): Promise<Actor> => {
    const { id } = await createUsersRepository(db).upsertByEmail({
      email: `${name}@example.com`,
      passwordHash: 'not-a-real-hash',
      fullName: name,
      role,
    });
    return { id, role };
  };

  return {
    customers: await Promise.all(
      Array.from({ length: users }, (_, n) => actor(`stress-${String(n)}`, 'customer')),
    ),
    organizer: await actor('fixture-organizer', 'organizer'),
    admin: await actor('stress-admin', 'admin'),
    showIds,
    doomedEventId,
  };
}
