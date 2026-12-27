import { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { CacheStore } from './cache-store';

/** A slow cache is worse than none. */
const COMMAND_TIMEOUT_MS = 500;

export function createRedisCacheStore(
  url: string,
  logger: Logger,
  prefix = 'reservex:cache:',
): CacheStore {
  const redis = new Redis(url, {
    keyPrefix: prefix,
    maxRetriesPerRequest: 1,
    // While disconnected, fail at once instead of queueing commands behind a request.
    enableOfflineQueue: false,
    commandTimeout: COMMAND_TIMEOUT_MS,
  });
  redis.on('error', (err) => {
    logger.debug({ err }, 'Redis cache connection error');
  });

  return {
    get: (key) => redis.get(key),
    set: async (key, value, ttlMs) => {
      await redis.set(key, value, 'PX', ttlMs);
    },
    delete: async (key) => {
      await redis.del(key);
    },
    increment: async (key) => {
      await redis.incr(key);
    },
    close: () => {
      redis.disconnect();
    },
  };
}
