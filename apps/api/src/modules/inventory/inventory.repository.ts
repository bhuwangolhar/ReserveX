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

export interface HeldSeatRow {
  seat_id: string;
  section_name: string;
  row_label: string;
  seat_number: number;
  price_paise: number;
}

/** The seat transitions of a hold. Each is one conditional statement, never read-then-write (I1). */
export function createSeatHoldingRepository(db: DbExecutor) {
  return {
    /**
     * Claims every listed seat that is free or whose hold has run out (I5), and returns their ids.
     * Rows are locked in seat order. SKIP LOCKED passes over a seat another transaction is
     * claiming, so a contender fails at once: it never queues and cannot deadlock.
     */
    async claim(
      showId: string,
      seatIds: string[],
      holdId: string,
      ttlSeconds: number,
    ): Promise<string[]> {
      const rows = await db.$queryRaw<{ seat_id: string }[]>`
        with candidates as (
          select seat_id from show_seats
          where show_id = ${showId}::uuid and seat_id = any(${seatIds}::uuid[])
            and (status = 'available' or (status = 'held' and held_until < now()))
          order by seat_id
          for update skip locked
        )
        update show_seats s
        set status = 'held', hold_id = ${holdId}::uuid,
            held_until = now() + (${ttlSeconds}::int * interval '1 second'), updated_at = now()
        from candidates c
        where s.show_id = ${showId}::uuid and s.seat_id = c.seat_id
        returning s.seat_id`;
      return rows.map((row) => row.seat_id);
    },

    /**
     * Which of these seats cannot be claimed right now. A plain read that locks nothing, used only
     * to turn a request away early: claim() stays the one thing that takes a seat (I1).
     */
    async listTaken(showId: string, seatIds: string[]): Promise<string[]> {
      const rows = await db.$queryRaw<{ seat_id: string }[]>`
        select seat_id from show_seats
        where show_id = ${showId}::uuid and seat_id = any(${seatIds}::uuid[])
          and not (status = 'available' or (status = 'held' and held_until < now()))`;
      return rows.map((row) => row.seat_id);
    },

    /** How many of these ids are seats of this show at all. */
    async countInShow(showId: string, seatIds: string[]): Promise<number> {
      return db.showSeat.count({ where: { showId, seatId: { in: seatIds } } });
    },

    listHeld(showId: string, holdId: string) {
      return db.$queryRaw<HeldSeatRow[]>`
        select ss.seat_id, sc.name as section_name, se.row_label, se.seat_number, ss.price_paise
        from show_seats ss
        join seats se on se.id = ss.seat_id
        join sections sc on sc.id = se.section_id
        where ss.show_id = ${showId}::uuid and ss.hold_id = ${holdId}::uuid and ss.status = 'held'
        order by se.y, se.x`;
    },

    /** Frees the seats of one hold, if their time is up. Returns the shows that changed. */
    async releaseExpiredOfHold(holdId: string): Promise<string[]> {
      const rows = await db.$queryRaw<{ show_id: string }[]>`
        update show_seats
        set status = 'available', hold_id = null, held_until = null, updated_at = now()
        where hold_id = ${holdId}::uuid and status = 'held' and held_until < now()
        returning show_id`;
      return rows.map((row) => row.show_id);
    },

    /**
     * Frees up to `limit` seats whose time is up, whatever their hold row says. Returns one show id
     * per freed seat. Never waits for a lock, so it cannot deadlock with buyers.
     */
    async releaseExpired(limit: number): Promise<string[]> {
      const rows = await db.$queryRaw<{ show_id: string }[]>`
        with due as (
          select show_id, seat_id from show_seats
          where status = 'held' and held_until < now()
          order by held_until
          limit ${limit}
          for update skip locked
        )
        update show_seats s
        set status = 'available', hold_id = null, held_until = null, updated_at = now()
        from due
        where s.show_id = due.show_id and s.seat_id = due.seat_id
        returning s.show_id`;
      return rows.map((row) => row.show_id);
    },

    /**
     * Books all of a booking's seats or none of them, in one statement. A seat qualifies if this
     * hold still has it, or nobody does. Rows are locked in seat order, waiting if necessary: a
     * paid booking must not lose a seat just because another request is looking at it.
     */
    async book(booking: {
      id: string;
      showId: string;
      holdId: string;
      seatIds: string[];
    }): Promise<boolean> {
      const booked = await db.$executeRaw`
        with claimable as (
          select seat_id from show_seats
          where show_id = ${booking.showId}::uuid and seat_id = any(${booking.seatIds}::uuid[])
            and (hold_id = ${booking.holdId}::uuid or status = 'available'
                 or (status = 'held' and held_until < now()))
          order by seat_id
          for update
        )
        update show_seats s
        set status = 'booked', booking_id = ${booking.id}::uuid, hold_id = null,
            held_until = null, updated_at = now()
        from claimable c
        where s.show_id = ${booking.showId}::uuid and s.seat_id = c.seat_id
          and (select count(*) from claimable) = ${booking.seatIds.length}::int`;
      return booked === booking.seatIds.length;
    },

    /** Puts the seats of cancelled bookings back on sale. */
    releaseBooked(bookingIds: string[]): Promise<number> {
      return db.$executeRaw`
        update show_seats
        set status = 'available', booking_id = null, updated_at = now()
        where booking_id = any(${bookingIds}::uuid[]) and status = 'booked'`;
    },

    async releaseHeld(holdIds: string[]): Promise<void> {
      await db.$executeRaw`
        update show_seats
        set status = 'available', hold_id = null, held_until = null, updated_at = now()
        where hold_id = any(${holdIds}::uuid[]) and status = 'held'`;
    },

    /** Frees only what this hold still owns: a seat someone else has since claimed stays theirs. */
    release(showId: string, holdId: string): Promise<number> {
      return db.$executeRaw`
        update show_seats
        set status = 'available', hold_id = null, held_until = null, updated_at = now()
        where show_id = ${showId}::uuid and hold_id = ${holdId}::uuid and status = 'held'`;
    },
  };
}
