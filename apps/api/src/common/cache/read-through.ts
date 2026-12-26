import type { Logger } from 'pino';
import type { CacheStore } from './cache-store';

export interface ReadThrough {
  get(key: string, ttlMs: number, load: () => Promise<string>): Promise<string>;
  invalidate(key: string): Promise<void>;
}

/**
 * Cache-aside with stampede protection: while one caller loads a key, the others in this process
 * wait for the same promise, so an expired key costs one database query and not hundreds.
 */
export function createReadThrough(store: CacheStore, logger: Logger): ReadThrough {
  const inFlight = new Map<string, Promise<string>>();
  const ignore = (err: unknown) => {
    logger.debug({ err }, 'Cache unavailable');
    return null;
  };

  return {
    async get(key, ttlMs, load) {
      const cached = await store.get(key).catch(ignore);
      if (cached !== null) return cached;

      const running = inFlight.get(key);
      if (running) return running;

      const fill: Promise<string> = load()
        .then(async (value) => {
          // Invalidated while loading: the value may predate the change, so do not keep it.
          if (inFlight.get(key) === fill) await store.set(key, value, ttlMs).catch(ignore);
          return value;
        })
        .finally(() => {
          if (inFlight.get(key) === fill) inFlight.delete(key);
        });
      inFlight.set(key, fill);
      return fill;
    },

    async invalidate(key) {
      inFlight.delete(key);
      await store.delete(key).catch(ignore);
    },
  };
}
