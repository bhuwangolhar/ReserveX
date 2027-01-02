import type { Pool } from 'pg';

/*
 * For concurrency tests that must play out the same way every time: take a lock from outside,
 * wait until the code under test is queued behind it, then let go. No sleeping and no luck.
 */

/** Resolves once `count` statements in this database are waiting for a lock. */
export async function waitForLockWaiters(pool: Pool, count = 1): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const { rows } = await pool.query<{ waiting: number }>(
      `select count(*)::int as waiting from pg_stat_activity
       where datname = current_database() and wait_event_type = 'Lock'`,
    );
    if (rows[0]!.waiting >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Fewer than ${String(count)} statements waited for a lock`);
}

/** Runs `sql` in a transaction that stays open until `release` is called. */
export async function holdLock(pool: Pool, sql: string, values: unknown[]) {
  const client = await pool.connect();
  await client.query('begin');
  await client.query(sql, values);
  let isHeld = true;
  return {
    /** Safe to call again, so that a test can also call it in `finally`. */
    async release(): Promise<void> {
      if (!isHeld) return;
      isHeld = false;
      await client.query('commit');
      client.release();
    },
  };
}
