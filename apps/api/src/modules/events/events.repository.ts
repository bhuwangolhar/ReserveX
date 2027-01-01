import type { CreateEventInput, EventStatus, UpdateEventInput } from '@reservex/shared';
import type { DbExecutor } from '../../common/unit-of-work';

export interface NewEvent {
  id: string;
  organizerId: string;
  title: string;
  description: string;
  category: string;
  city: string;
  status: EventStatus;
}

export interface LockedEvent {
  id: string;
  status: EventStatus;
  city: string;
}

export function createEventsRepository(db: DbExecutor) {
  return {
    upsert(event: NewEvent): Promise<{ id: string }> {
      const { id, ...rest } = event;
      return db.event.upsert({
        where: { id },
        create: event,
        update: rest,
        select: { id: true },
      });
    },

    insert(organizerId: string, input: CreateEventInput): Promise<{ id: string }> {
      return db.event.create({ data: { ...input, organizerId }, select: { id: true } });
    },

    /**
     * Every change to an event or its shows takes this row lock first, so publish, delete and
     * "add a show" cannot interleave. Another organizer's event returns nothing.
     */
    async lockOwned(organizerId: string, id: string): Promise<LockedEvent | undefined> {
      const [row] = await db.$queryRaw<LockedEvent[]>`
        select id, status, city from events
        where id = ${id}::uuid and organizer_id = ${organizerId}::uuid
        for update`;
      return row;
    },

    async update(id: string, changes: UpdateEventInput): Promise<void> {
      await db.event.update({
        where: { id },
        data: changes,
        select: { id: true },
      });
    },

    /** By an admin, whoever owns it. False if there is no such event. */
    async cancel(id: string): Promise<boolean> {
      const changed = await db.$executeRaw`
        update events set status = 'cancelled', updated_at = now() where id = ${id}::uuid`;
      return changed === 1;
    },

    async delete(id: string): Promise<void> {
      await db.event.delete({ where: { id }, select: { id: true } });
    },
  };
}
