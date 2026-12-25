import { toLogSafeError } from './common/errors/log-safe-error';
import { createLogger } from './common/logger';
import { createShutdownHandler } from './common/shutdown';
import { loadEnvOrExit } from './config/load-env';
import { createJobQueue, startJobProcessing } from './jobs';

const env = loadEnvOrExit();
const logger = createLogger(env);

if (!env.REDIS_URL) {
  logger.fatal('The worker needs REDIS_URL. Without Redis, jobs run inside the API process.');
  process.exit(1);
}

const jobs = createJobQueue(env, logger);
startJobProcessing(jobs, logger);
logger.info('Worker started');

const shutdown = createShutdownHandler({ logger, cleanups: [() => jobs.close()] });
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
