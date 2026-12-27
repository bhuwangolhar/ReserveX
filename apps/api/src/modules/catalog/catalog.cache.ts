import type { Logger } from 'pino';
import type { CacheStore } from '../../common/cache/cache-store';
import { createReadThrough } from '../../common/cache/read-through';

const EVENTS_TTL_MS = 30_000;
const SEATS_TTL_MS = 2_000;
const EVENTS_VERSION = 'events:version';

const seatsKey = (showId: string) => `seats:${showId}`;

/** What the public catalog caches, and how writers say it changed. Call these after COMMIT. */
export interface CatalogCache {
  /** An event list or detail. `key` must identify every parameter of the query. */
  events(key: string, load: () => Promise<string>): Promise<string>;
  seats(showId: string, load: () => Promise<string>): Promise<string>;
  eventsChanged(): Promise<void>;
  seatsChanged(showId: string): Promise<void>;
}

/** Without a store every read goes to the database. */
export function createCatalogCache(store: CacheStore | undefined, logger: Logger): CatalogCache {
  if (!store) {
    return {
      events: (_key, load) => load(),
      seats: (_showId, load) => load(),
      eventsChanged: () => Promise.resolve(),
      seatsChanged: () => Promise.resolve(),
    };
  }
  const cache = createReadThrough(store, logger);

  return {
    async events(key, load) {
      let version: string;
      try {
        version = (await store.get(EVENTS_VERSION)) ?? '0';
      } catch {
        // Without the version an outdated entry could be served, so skip the cache.
        return load();
      }
      return cache.get(`events:${version}:${key}`, EVENTS_TTL_MS, load);
    },

    seats: (showId, load) => cache.get(seatsKey(showId), SEATS_TTL_MS, load),

    // Every list and detail key holds the version, so one increment retires them all.
    async eventsChanged() {
      await store.increment(EVENTS_VERSION).catch((err: unknown) => {
        logger.warn({ err }, 'Could not invalidate cached events');
      });
    },

    seatsChanged: (showId) => cache.invalidate(seatsKey(showId)),
  };
}
