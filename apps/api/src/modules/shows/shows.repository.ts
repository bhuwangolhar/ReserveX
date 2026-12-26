import type { ShowStatus } from '@reservex/shared';
import type { DbExecutor } from '../../common/unit-of-work';

export interface ShowTimes {
  startsAt: Date;
  endsAt: Date;
  salesOpenAt: Date;
}

export interface NewShow extends ShowTimes {
  id: string;
  eventId: string;
  venueId: string;
  status: ShowStatus;
}

export function createShowsRepository(db: DbExecutor) {
  return {
    /** The database clock, so that expiry and scheduling never depend on the Node host. */
    async currentTime(): Promise<Date> {
      const [row] = await db.$queryRaw<{ now: Date }[]>`select transaction_timestamp() as now`;
      return row!.now;
    },

    async findById(id: string) {
      const row = await db.show.findUnique({
        where: { id },
        select: {
          eventId: true,
          venueId: true,
          status: true,
          startsAt: true,
          endsAt: true,
          salesOpenAt: true,
        },
      });
      return row ?? undefined;
    },

    async countForEvent(eventId: string): Promise<{ total: number; upcoming: number }> {
      const [row] = await db.$queryRaw<{ total: number; upcoming: number }[]>`
        select count(*)::int as total,
               (count(*) filter (where starts_at > now() and status <> 'cancelled'))::int
                 as upcoming
        from shows where event_id = ${eventId}::uuid`;
      return row!;
    },

    async delete(id: string): Promise<void> {
      await db.priceTier.deleteMany({ where: { showId: id } });
      await db.show.delete({ where: { id }, select: { id: true } });
    },

    async create(show: NewShow): Promise<void> {
      await db.show.create({ data: show, select: { id: true } });
    },

    async reschedule(id: string, times: ShowTimes): Promise<void> {
      await db.show.update({ where: { id }, data: times, select: { id: true } });
    },

    async setPrice(showId: string, sectionId: string, pricePaise: number): Promise<void> {
      await db.priceTier.upsert({
        where: { showId_sectionId: { showId, sectionId } },
        create: { showId, sectionId, pricePaise },
        update: { pricePaise },
        select: { id: true },
      });
    },
  };
}
