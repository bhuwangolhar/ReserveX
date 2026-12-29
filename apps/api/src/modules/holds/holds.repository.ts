import type { HoldStatus } from '@reservex/shared';
import type { DbExecutor } from '../../common/unit-of-work';

export interface HoldRow {
  id: string;
  showId: string;
  status: HoldStatus;
  expiresAt: Date;
  serverTime: Date;
}

/** seat_holds. All times come from the database clock. */
export function createHoldsRepository(db: DbExecutor) {
  return {
    /**
     * Until commit, other hold requests of this user wait here. Without it, parallel requests for
     * different shows would each count the others' uncommitted holds as absent and all pass.
     */
    async lockUser(userId: string): Promise<void> {
      await db.$executeRaw`select pg_advisory_xact_lock(hashtextextended(${userId}, 0))`;
    },

    /** Live holds across all shows. */
    async countActive(userId: string): Promise<number> {
      const [row] = await db.$queryRaw<{ count: number }[]>`
        select count(*)::int as count from seat_holds
        where user_id = ${userId}::uuid and status = 'active' and expires_at >= now()`;
      return row?.count ?? 0;
    },

    /** Marks a hold that ran out, so it no longer blocks a new one. */
    async expireStale(userId: string, showId: string): Promise<void> {
      await db.$executeRaw`
        update seat_holds set status = 'expired'
        where user_id = ${userId}::uuid and show_id = ${showId}::uuid
          and status = 'active' and expires_at < now()`;
    },

    /**
     * Undefined if this user already has an active hold for the show. A second request running at
     * the same time waits on the unique index and then gets undefined too.
     */
    async insertActive(
      userId: string,
      showId: string,
      ttlSeconds: number,
    ): Promise<HoldRow | undefined> {
      const [row] = await db.$queryRaw<HoldRow[]>`
        insert into seat_holds (user_id, show_id, expires_at)
        values (${userId}::uuid, ${showId}::uuid,
                now() + (${ttlSeconds}::int * interval '1 second'))
        on conflict (user_id, show_id) where status = 'active' do nothing
        returning id, show_id as "showId", status, expires_at as "expiresAt",
                  now() as "serverTime"`;
      return row;
    },

    async findActiveId(userId: string, showId: string): Promise<string | undefined> {
      const row = await db.seatHold.findFirst({
        where: { userId, showId, status: 'active' },
        select: { id: true },
      });
      return row?.id;
    },

    /** Another user's hold does not exist. An active hold past its time reads as expired. */
    async findOwned(userId: string, holdId: string): Promise<HoldRow | undefined> {
      const [row] = await db.$queryRaw<HoldRow[]>`
        select id, show_id as "showId",
               case when status = 'active' and expires_at < now() then 'expired'
                    else status end as status,
               expires_at as "expiresAt", now() as "serverTime"
        from seat_holds
        where id = ${holdId}::uuid and user_id = ${userId}::uuid`;
      return row;
    },

    /** Like findOwned, but locks the row until commit. */
    async lockOwned(userId: string, holdId: string): Promise<HoldRow | undefined> {
      const [row] = await db.$queryRaw<HoldRow[]>`
        select id, show_id as "showId", status, expires_at as "expiresAt", now() as "serverTime"
        from seat_holds
        where id = ${holdId}::uuid and user_id = ${userId}::uuid
        for update`;
      return row;
    },

    /** Marks one hold expired if the database clock says it is due. Safe to repeat. */
    async expireIfDue(holdId: string): Promise<void> {
      await db.$executeRaw`
        update seat_holds set status = 'expired'
        where id = ${holdId}::uuid and status = 'active' and expires_at < now()`;
    },

    /**
     * Marks up to `limit` due holds expired and returns how many. Rows another transaction is
     * working on are skipped, not waited for: the next run finds them.
     */
    expireDue(limit: number): Promise<number> {
      return db.$executeRaw`
        with due as (
          select id from seat_holds
          where status = 'active' and expires_at < now()
          order by expires_at
          limit ${limit}
          for update skip locked
        )
        update seat_holds h set status = 'expired' from due where h.id = due.id`;
    },

    /** Ends every live hold on these shows and returns their ids. */
    async releaseForShows(showIds: string[]): Promise<string[]> {
      const rows = await db.$queryRaw<{ id: string }[]>`
        update seat_holds set status = 'released'
        where show_id = any(${showIds}::uuid[]) and status = 'active'
        returning id`;
      return rows.map((row) => row.id);
    },

    async markConverted(holdId: string): Promise<void> {
      await db.$executeRaw`update seat_holds set status = 'converted' where id = ${holdId}::uuid`;
    },

    async markReleased(holdId: string): Promise<void> {
      await db.$executeRaw`update seat_holds set status = 'released' where id = ${holdId}::uuid`;
    },
  };
}
