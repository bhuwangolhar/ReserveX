import type { Logger } from 'pino';
import { toLogSafeError } from '../errors/log-safe-error';
import { DEFAULT_RETRY, type JobHandlers, type JobQueue, type RetryPolicy } from './job-queue';

/**
 * Fallback without Redis. Jobs are lost on restart, which is safe only because Postgres is the
 * source of truth (lazy expiry and sweepers find the work again).
 */
export function createMemoryQueue({
  logger,
  retry = DEFAULT_RETRY,
}: {
  logger: Logger;
  retry?: RetryPolicy;
}): JobQueue {
  let handlers: JobHandlers = {};
  let closed = false;
  const timers = new Set<NodeJS.Timeout>();
  const waiting = new Set<string>();
  const schedules = new Map<string, NodeJS.Timeout>();
  const running = new Set<Promise<void>>();

  function later(delayMs: number, work: () => void): void {
    if (closed) return;
    const timer = setTimeout(() => {
      timers.delete(timer);
      work();
    }, delayMs);
    timers.add(timer);
  }

  async function execute(name: string, data: unknown, attempt: number): Promise<void> {
    try {
      const handler = handlers[name];
      if (!handler) throw new Error(`No handler for job ${name}`);
      await handler(data);
    } catch (err) {
      const context = { job: name, attempt, err: toLogSafeError(err) };
      if (attempt >= retry.attempts) {
        logger.error(context, 'Job failed permanently');
        return;
      }
      logger.warn(context, 'Job failed, will retry');
      later(retry.backoffMs * 2 ** (attempt - 1), () => {
        run(name, data, attempt + 1);
      });
    }
  }

  function run(name: string, data: unknown, attempt = 1): void {
    const task = execute(name, data, attempt).finally(() => running.delete(task));
    running.add(task);
  }

  return {
    enqueue(name, data, { delayMs = 0, jobId } = {}) {
      if (jobId !== undefined) {
        if (waiting.has(jobId)) return Promise.resolve();
        waiting.add(jobId);
      }
      later(delayMs, () => {
        if (jobId !== undefined) waiting.delete(jobId);
        run(name, data);
      });
      return Promise.resolve();
    },

    schedule(name, everyMs) {
      clearInterval(schedules.get(name));
      schedules.set(
        name,
        setInterval(() => {
          run(name, {});
        }, everyMs),
      );
      later(0, () => {
        run(name, {});
      });
      return Promise.resolve();
    },

    unschedule(name) {
      clearInterval(schedules.get(name));
      schedules.delete(name);
      return Promise.resolve();
    },

    start(next) {
      handlers = next;
    },

    async close() {
      closed = true;
      for (const timer of timers) clearTimeout(timer);
      for (const timer of schedules.values()) clearInterval(timer);
      await Promise.all(running);
    },
  };
}
