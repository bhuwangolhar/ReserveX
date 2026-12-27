import { Redis } from 'ioredis';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildSilentLogger } from '../../test/helpers';
import { getTestRedisUrl } from '../../test/redis-url';
import { createRedisReadiness } from '../redis-readiness';
import { createBullMqQueue } from './bullmq-queue';
import type { JobQueue } from './job-queue';

const url = getTestRedisUrl();
const queues: JobQueue[] = [];
const wait = { timeout: 10_000, interval: 50 };

function createQueue(reassertEveryMs = 60_000): JobQueue {
  const queue = createBullMqQueue({
    url,
    logger: buildSilentLogger(),
    prefix: `test-${crypto.randomUUID()}`,
    retry: { attempts: 3, backoffMs: 20 },
    reassertEveryMs,
  });
  queues.push(queue);
  return queue;
}

async function flush(): Promise<void> {
  const redis = new Redis(url);
  await redis.flushdb();
  redis.disconnect();
}

afterEach(async () => {
  await Promise.all(queues.splice(0).map((queue) => queue.close()));
  await flush();
});

describe('BullMQ queue (real Redis)', () => {
  it('delivers a job and ignores a duplicate job id', async () => {
    const queue = createQueue();
    const handler = vi.fn(() => Promise.resolve());
    await queue.enqueue('work', { n: 1 }, { delayMs: 100, jobId: 'a' });
    await queue.enqueue('work', { n: 2 }, { delayMs: 100, jobId: 'a' });
    queue.start({ work: handler });

    await vi.waitFor(() => {
      expect(handler).toHaveBeenCalled();
    }, wait);
    expect(handler).toHaveBeenCalledExactlyOnceWith({ n: 1 });
  });

  it('retries a failing job', async () => {
    const queue = createQueue();
    const handler = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue();
    queue.start({ work: handler });
    await queue.enqueue('work', {});

    await vi.waitFor(() => {
      expect(handler).toHaveBeenCalledTimes(2);
    }, wait);
  });

  it('runs a schedule again after Redis is flushed', async () => {
    const queue = createQueue(200);
    const handler = vi.fn(() => Promise.resolve());
    queue.start({ tick: handler });
    await queue.schedule('tick', 100);
    await vi.waitFor(() => {
      expect(handler).toHaveBeenCalled();
    }, wait);

    await flush();
    const before = handler.mock.calls.length;
    await vi.waitFor(() => {
      expect(handler.mock.calls.length).toBeGreaterThan(before + 2);
    }, wait);
  });
});

describe('BullMQ queue without a server', () => {
  it('still closes, so shutdown can finish', { timeout: 15_000 }, async () => {
    const queue = createBullMqQueue({ url: 'redis://127.0.0.1:1', logger: buildSilentLogger() });
    queue.start({});
    queue.schedule('tick', 1_000).catch(() => undefined);
    await expect(queue.close()).resolves.toBeUndefined();
  });
});

describe('Redis readiness', () => {
  it('passes against a live server and fails against a closed port', async () => {
    const live = createRedisReadiness(url, buildSilentLogger());
    const dead = createRedisReadiness('redis://127.0.0.1:1', buildSilentLogger());
    await expect(live.check.check()).resolves.toBeUndefined();
    await expect(dead.check.check()).rejects.toThrow();
    live.close();
    dead.close();
  });
});

describe('BullMQ queue unschedule (real Redis)', () => {
  it('removes a stored schedule', async () => {
    const prefix = `test-${crypto.randomUUID()}`;
    const queue = createBullMqQueue({ url, logger: buildSilentLogger(), prefix });
    queues.push(queue);
    const redis = new Redis(url);
    const schedulers = () => redis.zcard(`${prefix}:jobs:repeat`);
    await queue.schedule('tick', 60_000);
    await expect(schedulers()).resolves.toBe(1);

    await queue.unschedule('tick');

    await expect(schedulers()).resolves.toBe(0);
    redis.disconnect();
  });
});
