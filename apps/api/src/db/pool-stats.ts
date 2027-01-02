import type { Pool, PoolClient } from 'pg';
import type { Logger } from 'pino';

type ConnectCallback = (
  err: Error | undefined,
  client: PoolClient | undefined,
  done: (release?: unknown) => void,
) => void;

/**
 * Reports how long callers waited for a connection, which is where a too small pool shows up.
 * `pool.query` goes through `pool.connect` as well, so wrapping it sees every query.
 */
export function reportPoolStats(pool: Pool, logger: Logger, intervalMs: number): () => void {
  // Its own level, so the report survives a quieter LOG_LEVEL.
  const log = logger.child({}, { level: 'info' });
  const empty = () => ({ acquires: 0, totalWaitMs: 0, maxWaitMs: 0, maxWaiting: 0 });
  let stats = empty();

  const connect = pool.connect.bind(pool) as {
    (): Promise<PoolClient>;
    (callback: ConnectCallback): void;
  };
  const record = (startedAt: number) => {
    const waited = performance.now() - startedAt;
    stats.acquires += 1;
    stats.totalWaitMs += waited;
    stats.maxWaitMs = Math.max(stats.maxWaitMs, waited);
  };

  pool.connect = ((callback?: ConnectCallback) => {
    const startedAt = performance.now();
    const queued = () => {
      stats.maxWaiting = Math.max(stats.maxWaiting, pool.waitingCount);
    };
    if (callback) {
      connect((err, client, done) => {
        record(startedAt);
        callback(err, client, done);
      });
      queued();
      return undefined;
    }
    const client = connect().finally(() => {
      record(startedAt);
    });
    queued();
    return client;
  }) as Pool['connect'];

  const timer = setInterval(() => {
    if (stats.acquires === 0) return;
    log.info(stats, 'Database pool stats');
    stats = empty();
  }, intervalMs);
  timer.unref();
  return () => {
    clearInterval(timer);
  };
}
