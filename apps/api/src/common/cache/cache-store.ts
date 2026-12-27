/**
 * A key-value cache. Every method may fail (the server can be down); callers must treat a failure
 * as a miss. Never used for locks or as the truth about anything (I6).
 */
export interface CacheStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlMs: number): Promise<void>;
  delete(key: string): Promise<void>;
  /** A counter without expiry, starting at 1. */
  increment(key: string): Promise<void>;
  close(): void;
}
