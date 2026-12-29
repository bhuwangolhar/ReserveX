import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import type { ClientRateLimitInfo, Store } from 'express-rate-limit';
import type { Logger } from 'pino';

/**
 * Sliding window log: a hit stops counting exactly one window after it was made, so there is no
 * fixed window boundary where a client can spend two budgets at once. Refused requests are not
 * recorded, which bounds each key to `limit` entries and lets a blocked client recover.
 */
export interface SlidingWindowOptions {
  prefix: string;
  limit: number;
  windowMs: number;
}

interface SlidingWindowStore extends Store {
  increment: (key: string) => Promise<ClientRateLimitInfo>;
}

const info = (totalHits: number, msUntilReset: number): ClientRateLimitInfo => ({
  totalHits,
  resetTime: new Date(Date.now() + msUntilReset),
});

export function createMemorySlidingWindowStore({
  prefix,
  limit,
  windowMs,
  now = Date.now,
}: SlidingWindowOptions & { now?: () => number }): SlidingWindowStore {
  const hits = new Map<string, number[]>();
  let sweptAt = now();

  function live(key: string, at: number): number[] {
    return (hits.get(key) ?? []).filter((time) => time > at - windowMs);
  }

  /** Once a window, forgets clients that have gone quiet. */
  function sweep(at: number): void {
    if (at - sweptAt < windowMs) return;
    sweptAt = at;
    for (const key of hits.keys()) {
      if (live(key, at).length === 0) hits.delete(key);
    }
  }

  return {
    prefix,
    localKeys: true,
    increment(key) {
      const at = now();
      sweep(at);
      const times = live(key, at);
      const count = times.length;
      if (count < limit) times.push(at);
      hits.set(key, times);
      return Promise.resolve(info(count + 1, (times[0] ?? at) + windowMs - at));
    },
    decrement(key) {
      hits.get(key)?.pop();
    },
    resetKey(key) {
      hits.delete(key);
    },
  };
}

// One script, so that counting and recording cannot be split by another request. Time comes from
// Redis, so API instances with different clocks share one window.
const SLIDING_WINDOW_SCRIPT = `
local time = redis.call('TIME')
local now = time[1] * 1000 + math.floor(time[2] / 1000)
local window = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
local count = redis.call('ZCARD', KEYS[1])
if count < limit then
  redis.call('ZADD', KEYS[1], now, ARGV[3])
  redis.call('PEXPIRE', KEYS[1], window)
end
local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
return { count + 1, tonumber(oldest[2]) + window - now }
`;

/**
 * Counts in Redis. While Redis cannot answer, counts in this process instead: a limit that is
 * briefly per instance is better than no limit, or than refusing every request.
 */
export function createRedisSlidingWindowStore({
  redis,
  logger,
  ...options
}: SlidingWindowOptions & { redis: Redis; logger: Logger }): SlidingWindowStore {
  const { prefix, limit, windowMs } = options;
  const fallback = createMemorySlidingWindowStore(options);
  let isDegraded = false;

  return {
    prefix,
    async increment(key) {
      try {
        const [totalHits, msUntilReset] = (await redis.eval(
          SLIDING_WINDOW_SCRIPT,
          1,
          prefix + key,
          windowMs,
          limit,
          randomUUID(),
        )) as [number, number];
        if (isDegraded) logger.info({ prefix }, 'Rate limits are counted in Redis again');
        isDegraded = false;
        return info(totalHits, msUntilReset);
      } catch (err) {
        // Once per outage, not once per request.
        if (!isDegraded) logger.warn({ err, prefix }, 'Redis unavailable: rate limits in memory');
        isDegraded = true;
        return fallback.increment(key);
      }
    },
    async decrement(key) {
      await redis.zpopmax(prefix + key);
    },
    async resetKey(key) {
      await redis.del(prefix + key);
    },
  };
}
