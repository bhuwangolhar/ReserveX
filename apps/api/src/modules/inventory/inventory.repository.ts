import type { DbExecutor } from '../../common/unit-of-work';

/** show_seats: one row per (show, seat). This module is its only owner. */
export function createInventoryRepository(db: DbExecutor) {
  return {
    /** One statement for the whole show. Existing rows keep their status and price. */
    insertForShow(showId: string): Promise<number> {
      return db.$executeRaw`
        insert into show_seats (show_id, seat_id, price_paise)
        select sh.id, se.id, pt.price_paise
        from shows sh
        join seats se on se.venue_id = sh.venue_id
        join price_tiers pt on pt.show_id = sh.id and pt.section_id = se.section_id
        where sh.id = ${showId}::uuid
        on conflict (show_id, seat_id) do nothing`;
    },

    /**
     * Rewrites the price of every seat nobody has claimed. The rows stay locked until commit, so
     * a hold arriving meanwhile skips them. An expired hold counts as unclaimed (I5).
     */
    repriceUnclaimed(showId: string): Promise<number> {
      return db.$executeRaw`
        update show_seats ss set price_paise = pt.price_paise, updated_at = now()
        from seats se, price_tiers pt
        where ss.show_id = ${showId}::uuid and se.id = ss.seat_id
          and pt.show_id = ss.show_id and pt.section_id = se.section_id
          and (ss.status = 'available' or (ss.status = 'held' and ss.held_until < now()))`;
    },

    deleteUnclaimed(showId: string): Promise<number> {
      return db.$executeRaw`
        delete from show_seats
        where show_id = ${showId}::uuid
          and (status = 'available' or (status = 'held' and held_until < now()))`;
    },

    countForShow(showId: string): Promise<number> {
      return db.showSeat.count({ where: { showId } });
    },

    async countSeatsWithoutInventory(showId: string): Promise<number> {
      const [row] = await db.$queryRaw<{ missing: bigint }[]>`
        select count(*) as missing
        from shows sh
        join seats se on se.venue_id = sh.venue_id
        left join show_seats ss on ss.show_id = sh.id and ss.seat_id = se.id
        where sh.id = ${showId}::uuid and ss.seat_id is null`;
      return Number(row!.missing);
    },
  };
}
