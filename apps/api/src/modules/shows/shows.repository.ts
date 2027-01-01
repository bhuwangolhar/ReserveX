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

    /** Locks and cancels the shows that have not started. Repeating it returns the same ids. */
    async cancelUpcoming(eventId: string): Promise<string[]> {
      const rows = await db.$queryRaw<{ id: string }[]>`
        update shows set status = 'cancelled', updated_at = now()
        where event_id = ${eventId}::uuid and starts_at > now()
        returning id`;
      return rows.map((row) => row.id);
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

export interface SaleState {
  salesOpenAt: Date;
  isOpen: boolean;
}

/** Undefined unless the public can see the show. The database clock decides whether sales opened. */
export async function findSaleState(
  db: DbExecutor,
  showId: string,
): Promise<SaleState | undefined> {
  const [row] = await db.$queryRaw<SaleState[]>`
    select s.sales_open_at as "salesOpenAt", s.sales_open_at <= now() as "isOpen"
    from shows s
    join events e on e.id = s.event_id and e.status = 'published'
    where s.id = ${showId}::uuid
      and s.status in ('scheduled', 'on_sale', 'sold_out') and s.starts_at > now()`;
  return row;
}

/**
 * Keeps the show from being cancelled until commit, and says whether it already is. Take it before
 * any hold or booking lock: cancelling an event locks the show first.
 */
export async function lockShowForSale(db: DbExecutor, showId: string): Promise<boolean> {
  const [row] = await db.$queryRaw<{ status: ShowStatus }[]>`
    select status from shows where id = ${showId}::uuid for share`;
  return row!.status === 'cancelled';
}
