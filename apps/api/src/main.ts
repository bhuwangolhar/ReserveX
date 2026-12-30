import { createApp } from './app';
import { createMemoryCacheStore } from './common/cache/memory-cache-store';
import { createRedisCacheStore } from './common/cache/redis-cache-store';
import { createEmailSender } from './common/email/create-email-sender';
import { createPaymentGateway } from './common/payments/create-payment-gateway';
import { toLogSafeError } from './common/errors/log-safe-error';
import { createLogger } from './common/logger';
import { createRateLimitRedis } from './common/rate-limit/redis-client';
import { createRedisReadiness } from './common/redis-readiness';
import { createShutdownHandler } from './common/shutdown';
import { loadEnvOrExit } from './config/load-env';
import { createDb, createPool } from './db/client';
import { reportPoolStats } from './db/pool-stats';
import { createDatabaseReadinessCheck } from './db/readiness';
import { runMigrations } from './db/run-migrations';
import { createJobQueue, startJobProcessing } from './jobs';

const env = loadEnvOrExit();
const logger = createLogger(env);

if (env.RUN_MIGRATIONS_ON_BOOT) {
  try {
    await runMigrations(env.DATABASE_DIRECT_URL);
    logger.info('Migrations applied');
  } catch (err) {
    logger.fatal({ err }, 'Migration failed');
    process.exit(1);
  }
}

const pool = createPool({ connectionString: env.DATABASE_URL, max: env.DB_POOL_MAX, logger });
if (env.DB_POOL_STATS_INTERVAL_MS) reportPoolStats(pool, logger, env.DB_POOL_STATS_INTERVAL_MS);
const db = createDb(pool);
function createCache() {
  if (!env.CACHE_ENABLED) return undefined;
  return env.REDIS_URL ? createRedisCacheStore(env.REDIS_URL, logger) : createMemoryCacheStore();
}
const cache = createCache();
const jobs = createJobQueue(env, logger);
// One instance, so in-process jobs see what the routes did.
const gateway = createPaymentGateway(env);
// Without Redis there is no other process that could run them.
if (env.RUN_WORKER_IN_API || !env.REDIS_URL)
  startJobProcessing(jobs, {
    db,
    logger,
    cache,
    gateway,
    email: createEmailSender(env, logger),
    qrSecret: env.QR_SECRET,
    webUrl: env.WEB_URL,
  });
const redisReadiness = env.REDIS_URL ? createRedisReadiness(env.REDIS_URL, logger) : undefined;

const rateLimitRedis = env.REDIS_URL ? createRateLimitRedis(env.REDIS_URL, logger) : undefined;

const app = createApp({
  env,
  logger,
  db,
  jobs,
  gateway,
  ...(cache && { cache }),
  ...(rateLimitRedis && { rateLimitRedis }),
  readinessChecks: [
    createDatabaseReadinessCheck(pool),
    ...(redisReadiness ? [redisReadiness.check] : []),
  ],
});

const server = app.listen(env.PORT, (error?: Error) => {
  if (error) {
    logger.fatal({ err: error }, 'Failed to start server');
    process.exit(1);
  }
  logger.info({ port: env.PORT }, 'API listening');
});

const shutdown = createShutdownHandler({
  server,
  logger,
  cleanups: [
    async () => {
      redisReadiness?.close();
      rateLimitRedis?.disconnect();
      // Jobs before the cache: a running one still drops cache entries.
      await jobs.close();
      cache?.close();
    },
    async () => {
      await pool.end();
      logger.info('Database pool closed');
    },
  ],
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: toLogSafeError(reason) }, 'Unhandled promise rejection');
  process.exit(1);
});
process.on('uncaughtException', (err) => {
  logger.fatal({ err: toLogSafeError(err) }, 'Uncaught exception');
  process.exit(1);
});
