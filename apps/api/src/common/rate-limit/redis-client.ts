import { Redis } from 'ioredis';
import type { Logger } from 'pino';

/** A request must not wait long to find out that it is allowed. */
const COMMAND_TIMEOUT_MS = 500;

export function createRateLimitRedis(url: string, logger: Logger): Redis {
  const redis = new Redis(url, {
    maxRetriesPerRequest: 1,
    // While disconnected, fail at once so the in-memory count takes over.
    enableOfflineQueue: false,
    commandTimeout: COMMAND_TIMEOUT_MS,
  });
  redis.on('error', (err) => {
    logger.debug({ err }, 'Redis rate limit connection error');
  });
  return redis;
}
