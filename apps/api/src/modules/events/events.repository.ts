import type { EventStatus } from '@reservex/shared';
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
  };
}
