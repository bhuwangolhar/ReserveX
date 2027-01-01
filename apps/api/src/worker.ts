import { createRedisCacheStore } from './common/cache/redis-cache-store';
import { createEmailSender } from './common/email/create-email-sender';
import { createPaymentGateway } from './common/payments/create-payment-gateway';
import { toLogSafeError } from './common/errors/log-safe-error';
import { createLogger } from './common/logger';
import { createShutdownHandler } from './common/shutdown';
import { loadEnvOrExit } from './config/load-env';
import { createDb, createPool } from './db/client';
import { createJobQueue, startJobProcessing } from './jobs';

const env = loadEnvOrExit();
const logger = createLogger(env);

if (!env.REDIS_URL) {
  logger.fatal('The worker needs REDIS_URL. Without Redis, jobs run inside the API process.');
  process.exit(1);
}

const pool = createPool({ connectionString: env.DATABASE_URL, max: env.DB_POOL_MAX, logger });
// Only to drop entries the API cached: both processes use the same Redis.
const cache = env.CACHE_ENABLED ? createRedisCacheStore(env.REDIS_URL, logger) : undefined;
const jobs = createJobQueue(env, logger);
const gateway = createPaymentGateway(env);
startJobProcessing(jobs, {
  db: createDb(pool),
  logger,
  cache,
  gateway,
  email: createEmailSender(env, logger),
  qrSecret: env.QR_SECRET,
  webUrl: env.WEB_URL,
});
logger.info('Worker started');

const shutdown = createShutdownHandler({
  logger,
  // Jobs first: a running one still needs the pool.
  cleanups: [
    async () => {
      await jobs.close();
      cache?.close();
    },
    () => pool.end(),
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
