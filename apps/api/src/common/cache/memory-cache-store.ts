import type { CacheStore } from './cache-store';

/** Used when there is no Redis. Per process, and bounded so it cannot grow without limit. */
export function createMemoryCacheStore({
  maxEntries = 500,
  now = Date.now,
}: { maxEntries?: number; now?: () => number } = {}): CacheStore {
  const entries = new Map<string, { value: string; expiresAt: number }>();

  function write(key: string, value: string, expiresAt: number) {
    entries.delete(key);
    entries.set(key, { value, expiresAt });
    // A Map iterates in insertion order: the first key is the oldest write.
    const oldest = entries.keys().next().value;
    if (entries.size > maxEntries && oldest !== undefined) entries.delete(oldest);
  }

  function read(key: string): string | null {
    const entry = entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= now()) {
      entries.delete(key);
      return null;
    }
    return entry.value;
  }

  return {
    get: (key) => Promise.resolve(read(key)),
    set: (key, value, ttlMs) => {
      write(key, value, now() + ttlMs);
      return Promise.resolve();
    },
    delete: (key) => {
      entries.delete(key);
      return Promise.resolve();
    },
    increment: (key) => {
      write(key, String(Number(read(key) ?? 0) + 1), Number.POSITIVE_INFINITY);
      return Promise.resolve();
    },
    close: () => {
      entries.clear();
    },
  };
}
