import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { toLogSafeError } from '../errors/log-safe-error';
import { withTimeout } from '../with-timeout';
import { DEFAULT_RETRY, type JobQueue, type RetryPolicy } from './job-queue';

export interface BullMqQueueOptions {
  url: string;
  logger: Logger;
  prefix?: string;
  retry?: RetryPolicy;
  /** How often schedules are written again, in case Redis was flushed. */
  reassertEveryMs?: number;
}

const QUEUE_NAME = 'jobs';
const ERROR_LOG_EVERY_MS = 30_000;
/** Below the 10 s shutdown limit, so the database pool still gets closed. */
const CLOSE_TIMEOUT_MS = 5_000;

export function createBullMqQueue({
  url,
  logger,
  prefix = 'reservex',
  retry = DEFAULT_RETRY,
  reassertEveryMs = 5 * 60_000,
}: BullMqQueueOptions): JobQueue {
  // ioredis emits an error on every reconnect attempt: one line per interval is enough.
  let lastLogged = -ERROR_LOG_EVERY_MS;
  const logError = (err: Error): void => {
    const now = performance.now();
    if (now - lastLogged < ERROR_LOG_EVERY_MS) return;
    lastLogged = now;
    logger.warn({ err }, 'Redis queue connection error');
  };

  // BullMQ needs `null` for the blocking worker connection; producers should give up sooner.
  const producerConnection = new Redis(url, { maxRetriesPerRequest: 1 });
  producerConnection.on('error', logError);
  const queue = new Queue(QUEUE_NAME, {
    connection: producerConnection,
    prefix,
    defaultJobOptions: {
      attempts: retry.attempts,
      backoff: { type: 'exponential', delay: retry.backoffMs },
      removeOnComplete: true,
      // The failed set is the dead-letter store.
      removeOnFail: { count: 1_000 },
    },
  });
  queue.on('error', logError);

  let worker: Worker | undefined;
  let workerConnection: Redis | undefined;
  const reassertTimers = new Map<string, NodeJS.Timeout>();

  async function upsert(name: string, everyMs: number): Promise<void> {
    await queue.upsertJobScheduler(name, { every: everyMs }, { name, data: {} });
  }

  return {
    async enqueue(name, data, { delayMs, jobId } = {}) {
      // With Redis down the command would wait for a reconnect; a request must not.
      await withTimeout(
        queue.add(name, data, {
          ...(delayMs !== undefined && { delay: delayMs }),
          ...(jobId !== undefined && { jobId }),
        }),
        5_000,
        'Enqueueing a job timed out',
      );
    },

    async schedule(name, everyMs) {
      clearInterval(reassertTimers.get(name));
      reassertTimers.set(
        name,
        setInterval(() => {
          upsert(name, everyMs).catch((err: unknown) => {
            logger.warn({ job: name, err }, 'Could not refresh job schedule');
          });
        }, reassertEveryMs),
      );
      await upsert(name, everyMs);
    },

    async unschedule(name) {
      clearInterval(reassertTimers.get(name));
      reassertTimers.delete(name);
      await queue.removeJobScheduler(name);
    },

    start(handlers) {
      workerConnection = new Redis(url, { maxRetriesPerRequest: null });
      workerConnection.on('error', logError);
      worker = new Worker(
        QUEUE_NAME,
        async (job) => {
          const handler = handlers[job.name];
          if (!handler) throw new Error(`No handler for job ${job.name}`);
          await handler(job.data);
        },
        { connection: workerConnection, prefix },
      );
      worker.on('error', logError);
      worker.on('failed', (job, err) => {
        const context = { job: job?.name, attempt: job?.attemptsMade, err: toLogSafeError(err) };
        if (job && job.attemptsMade >= retry.attempts) {
          logger.error(context, 'Job failed permanently');
        } else {
          logger.warn(context, 'Job failed, will retry');
        }
      });
    },

    async close() {
      for (const timer of reassertTimers.values()) clearInterval(timer);
      try {
        // Waits for running jobs. With Redis unreachable it would never settle.
        await withTimeout(
          Promise.all([worker?.close(), queue.close()]),
          CLOSE_TIMEOUT_MS,
          'Closing the queue timed out',
        );
      } catch (err) {
        // An interrupted job is picked up again later; handlers are idempotent.
        logger.warn({ err }, 'Queue did not close cleanly');
      } finally {
        workerConnection?.disconnect();
        producerConnection.disconnect();
      }
    },
  };
}
