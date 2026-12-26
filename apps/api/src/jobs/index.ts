import type { Logger } from 'pino';
import { createBullMqQueue } from '../common/queue/bullmq-queue';
import type { JobHandlers, JobQueue } from '../common/queue/job-queue';
import { createMemoryQueue } from '../common/queue/memory-queue';
import type { Env } from '../config/env';

/** Becomes the hold sweeper in Step 16; until then it proves the queue is being consumed. */
export const HEARTBEAT_JOB = 'system.heartbeat';
export const HEARTBEAT_EVERY_MS = 60_000;

export function createJobQueue(env: Pick<Env, 'REDIS_URL'>, logger: Logger): JobQueue {
  return env.REDIS_URL
    ? createBullMqQueue({ url: env.REDIS_URL, logger })
    : createMemoryQueue({ logger });
}

export function createJobHandlers(logger: Logger): JobHandlers {
  return {
    [HEARTBEAT_JOB]: () => {
      logger.info({ job: HEARTBEAT_JOB }, 'Job completed');
      return Promise.resolve();
    },
  };
}

export function startJobProcessing(queue: JobQueue, logger: Logger): void {
  queue.start(createJobHandlers(logger));
  // Not awaited: with Redis down this waits for a reconnect, and boot must not wait with it.
  queue.schedule(HEARTBEAT_JOB, HEARTBEAT_EVERY_MS).catch((err: unknown) => {
    logger.warn({ err }, 'Could not schedule jobs yet');
  });
}
