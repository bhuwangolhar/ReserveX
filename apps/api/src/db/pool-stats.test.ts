import { afterEach, describe, expect, it, vi } from 'vitest';
import { getTestDatabaseUrl } from '../test/database-url';
import { buildCapturingLogger } from '../test/helpers';
import { createPool } from './client';
import { reportPoolStats } from './pool-stats';

afterEach(() => {
  vi.useRealTimers();
});

describe('pool stats', () => {
  it('counts every query and how long the queued ones waited', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { logger, lines } = buildCapturingLogger();
    const pool = createPool({ connectionString: getTestDatabaseUrl(), max: 1, logger });
    const stop = reportPoolStats(pool, logger, 1_000);
    try {
      // One connection: the second and third wait for the first to finish.
      await Promise.all([1, 2, 3].map(() => pool.query('select pg_sleep(0.05)')));
      const client = await pool.connect();
      client.release();
      vi.advanceTimersByTime(1_000);

      const report = lines.find((line) => line.includes('Database pool stats'))!;
      const stats = JSON.parse(report) as Record<string, number>;
      expect(stats.acquires).toBe(4);
      expect(stats.maxWaiting).toBeGreaterThanOrEqual(1);
      expect(stats.maxWaitMs).toBeGreaterThanOrEqual(90);
    } finally {
      stop();
      await pool.end();
    }
  });
});
