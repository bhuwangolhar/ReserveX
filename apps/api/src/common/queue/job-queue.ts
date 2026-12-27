/** Port for background jobs: BullMQ when Redis is configured, in-process timers otherwise. */
export interface EnqueueOptions {
  delayMs?: number;
  /** While a job with this id is waiting, adding it again does nothing. No ':' allowed. */
  jobId?: string;
}

export interface RetryPolicy {
  attempts: number;
  /** First retry delay; it doubles on each further retry. */
  backoffMs: number;
}

export const DEFAULT_RETRY: RetryPolicy = { attempts: 5, backoffMs: 1_000 };

/** Handlers must be idempotent: a job can run more than once. */
export type JobHandlers = Readonly<Record<string, (data: unknown) => Promise<void>>>;

export interface JobQueue {
  enqueue(name: string, data: unknown, options?: EnqueueOptions): Promise<void>;
  /** Runs `name` now and then every `everyMs`. Calling it again replaces the schedule. */
  schedule(name: string, everyMs: number): Promise<void>;
  /** Removes a schedule. Unknown names are ignored. */
  unschedule(name: string): Promise<void>;
  /** Starts consuming. Producers never call this. */
  start(handlers: JobHandlers): void;
  close(): Promise<void>;
}
