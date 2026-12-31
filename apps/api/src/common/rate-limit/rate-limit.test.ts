import { ERROR_CODES } from '@reservex/shared';
import express from 'express';
import { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildCapturingLogger, buildSilentLogger } from '../../test/helpers';
import { getTestRedisUrl } from '../../test/redis-url';
import { errorHandler } from '../middleware/error-handler';
import { createRateLimiterFactory, type RateLimiterFactory } from './rate-limit';
import { createRateLimitRedis } from './redis-client';
import {
  createMemorySlidingWindowStore,
  createRedisSlidingWindowStore,
} from './sliding-window-store';

const logger = buildSilentLogger();
const redis = new Redis(getTestRedisUrl());
beforeAll(async () => {
  await redis.ping();
});
afterAll(() => {
  redis.disconnect();
});

/** A new name per test, so no test sees another's counts. */
const prefix = () => `test:limit:${crypto.randomUUID()}:`;

function appWith(limiter: RateLimiterFactory, name: string, limit: number) {
  const app = express();
  app.get(
    '/',
    limiter(name, limit, (req) => req.get('x-user') ?? 'nobody'),
    (_req, res) => {
      res.sendStatus(204);
    },
  );
  app.use(errorHandler);
  return app;
}

describe('memory sliding window', () => {
  it('frees each hit one window after it was made, not all at once', async () => {
    let time = 0;
    const store = createMemorySlidingWindowStore({
      prefix: prefix(),
      limit: 2,
      windowMs: 1_000,
      now: () => time,
    });
    const hits = async () => (await store.increment('a')).totalHits;

    expect(await hits()).toBe(1);
    time = 600;
    expect(await hits()).toBe(2);
    time = 900;
    expect(await hits()).toBe(3); // refused, and not recorded
    time = 1_000; // the hit made at 0 has left, the one made at 600 has not
    expect(await hits()).toBe(2);
    expect(await hits()).toBe(3);
  });
});

describe('Redis sliding window', () => {
  const create = (name: string, limit: number, windowMs: number) =>
    createRedisSlidingWindowStore({ redis, logger, prefix: name, limit, windowMs });

  it('counts across instances and lets no parallel request slip past', async () => {
    const name = prefix();
    const stores = [create(name, 5, 60_000), create(name, 5, 60_000)];
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, n) => stores[n % 2]!.increment('a')),
    );
    expect(results.filter(({ totalHits }) => totalHits <= 5)).toHaveLength(5);
    expect(await redis.zcard(`${name}a`)).toBe(5);
    expect((await stores[0]!.increment('b')).totalHits).toBe(1);
  });

  it('allows again once the window has passed, and expires its key', async () => {
    const name = prefix();
    // Wide enough that the two hits below cannot fall into different windows on a slow machine.
    const store = create(name, 1, 1_000);
    expect((await store.increment('a')).totalHits).toBe(1);
    expect((await store.increment('a')).totalHits).toBe(2);
    expect(await redis.pttl(`${name}a`)).toBeGreaterThan(0);
    await vi.waitFor(
      async () => {
        expect(await redis.exists(`${name}a`)).toBe(0);
      },
      { timeout: 5_000, interval: 50 },
    );
    expect((await store.increment('a')).totalHits).toBe(1);
  });
});

describe('rate limiter', () => {
  it('refuses with 429, the standard error and Retry-After, per key', async () => {
    const limiter = createRateLimiterFactory({ logger, redis });
    const app = appWith(limiter, crypto.randomUUID(), 1);
    await request(app).get('/').set('x-user', 'asha').expect(204);
    const res = await request(app).get('/').set('x-user', 'asha').expect(429);
    expect((res.body as { error: { code: string } }).error.code).toBe(ERROR_CODES.RATE_LIMITED);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(890);
    await request(app).get('/').set('x-user', 'ravi').expect(204);
  });

  it('keeps limiting in memory while Redis cannot be reached', async () => {
    const { logger: capturing, lines } = buildCapturingLogger();
    // Nothing listens on port 1.
    const unreachable = createRateLimitRedis('redis://127.0.0.1:1', capturing);
    const limiter = createRateLimiterFactory({ logger: capturing, redis: unreachable });
    const app = appWith(limiter, 'outage', 2);
    try {
      await request(app).get('/').expect(204);
      await request(app).get('/').expect(204);
      await request(app).get('/').expect(429);
    } finally {
      unreachable.disconnect();
    }
    expect(lines.filter((line) => line.includes('rate limits in memory'))).toHaveLength(1);
  });
});
