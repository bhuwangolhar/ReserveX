import { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { ReadinessCheck } from '../modules/health';

/** A connection of its own, so a busy or blocked queue connection cannot skew the answer. */
export function createRedisReadiness(
  url: string,
  logger: Logger,
): { check: ReadinessCheck; close: () => void } {
  const redis = new Redis(url, { maxRetriesPerRequest: 1 });
  redis.on('error', (err) => {
    logger.debug({ err }, 'Redis readiness connection error');
  });
  return {
    check: {
      name: 'redis',
      check: async () => {
        await redis.ping();
      },
    },
    close: () => {
      redis.disconnect();
    },
  };
}
