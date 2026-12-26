import type { CreateEventInput, UpdateEventInput } from '@reservex/shared';
import { ConflictError, NotFoundError, UnprocessableError } from '../../common/errors/app-error';
import { createUnitOfWork, type Transaction } from '../../common/unit-of-work';
import type { Database } from '../../db/client';
import { createEventsRepository, type LockedEvent } from './events.repository';

/** Supplied by the shows module, which depends on this one and so cannot be imported here. */
export type CountShows = (
  tx: Transaction,
  eventId: string,
) => Promise<{ total: number; upcoming: number }>;

export async function lockOwnedEvent(
  tx: Transaction,
  organizerId: string,
  eventId: string,
): Promise<LockedEvent> {
  const event = await createEventsRepository(tx).lockOwned(organizerId, eventId);
  // 404, not 403: an organizer must not learn which ids belong to others.
  if (!event) throw new NotFoundError('Event not found');
  return event;
}

export function createEventsService(
  db: Database,
  countShows: CountShows,
  onEventChanged: () => Promise<void>,
) {
  const unitOfWork = createUnitOfWork(db);

  return {
    create(organizerId: string, input: CreateEventInput) {
      return createEventsRepository(db).insert(organizerId, input);
    },

    async update(organizerId: string, id: string, changes: UpdateEventInput): Promise<void> {
      await unitOfWork(async (tx) => {
        const event = await lockOwnedEvent(tx, organizerId, id);
        if (event.status === 'cancelled') throw new ConflictError('The event is cancelled');

        const cityChanges =
          changes.city !== undefined && changes.city.toLowerCase() !== event.city.toLowerCase();
        const publishing = changes.status === 'published' && event.status === 'draft';
        if (cityChanges || publishing) {
          const shows = await countShows(tx, id);
          // Its shows are at venues in the old city.
          if (cityChanges && shows.total > 0) {
            throw new ConflictError('The city cannot change once the event has shows');
          }
          if (publishing && shows.upcoming === 0) {
            throw new UnprocessableError('Add an upcoming show before publishing');
          }
        }
        await createEventsRepository(tx).update(id, changes);
      });
      await onEventChanged();
    },

    /** Only an unused draft disappears. Anything published is cancelled, never deleted. */
    async remove(organizerId: string, id: string): Promise<void> {
      await unitOfWork(async (tx) => {
        const event = await lockOwnedEvent(tx, organizerId, id);
        if (event.status !== 'draft') throw new ConflictError('Only a draft can be deleted');
        const { total } = await countShows(tx, id);
        if (total > 0) throw new ConflictError('Delete its shows first');
        await createEventsRepository(tx).delete(id);
      });
    },
  };
}
