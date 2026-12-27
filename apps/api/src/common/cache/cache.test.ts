import { Redis } from 'ioredis';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { buildSilentLogger } from '../../test/helpers';
import { getTestRedisUrl } from '../../test/redis-url';
import type { CacheStore } from './cache-store';
import { createMemoryCacheStore } from './memory-cache-store';
import { createReadThrough } from './read-through';
import { createRedisCacheStore } from './redis-cache-store';

const logger = buildSilentLogger();

function deferred() {
  let resolve!: (value: string) => void;
  const promise = new Promise<string>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('read-through cache', () => {
  it('loads once when many callers miss together', async () => {
    const cache = createReadThrough(createMemoryCacheStore(), logger);
    const load = vi.fn(() => Promise.resolve('value'));

    const results = await Promise.all(
      Array.from({ length: 50 }, () => cache.get('key', 1_000, load)),
    );
    await cache.get('key', 1_000, load);

    expect(new Set(results)).toEqual(new Set(['value']));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('does not keep a value that was invalidated while loading', async () => {
    const cache = createReadThrough(createMemoryCacheStore(), logger);
    const slow = deferred();
    const started = vi.fn(() => slow.promise);

    const first = cache.get('key', 60_000, started);
    await vi.waitFor(() => {
      expect(started).toHaveBeenCalled();
    });
    await cache.invalidate('key');
    slow.resolve('old');

    await expect(first).resolves.toBe('old');
    await expect(cache.get('key', 60_000, () => Promise.resolve('new'))).resolves.toBe('new');
  });

  it('does not cache a failed load', async () => {
    const cache = createReadThrough(createMemoryCacheStore(), logger);
    await expect(
      cache.get('key', 1_000, () => Promise.reject(new Error('database down'))),
    ).rejects.toThrow('database down');
    await expect(cache.get('key', 1_000, () => Promise.resolve('value'))).resolves.toBe('value');
  });

  it('still answers when the cache server is down', async () => {
    const down = () => Promise.reject(new Error('connection refused'));
    const store: CacheStore = {
      get: down,
      set: down,
      delete: down,
      increment: down,
      close: () => undefined,
    };
    const cache = createReadThrough(store, logger);

    await expect(cache.get('key', 1_000, () => Promise.resolve('value'))).resolves.toBe('value');
    await expect(cache.invalidate('key')).resolves.toBeUndefined();
  });
});

describe('memory cache store', () => {
  it('expires entries and drops the oldest when full', async () => {
    let time = 0;
    const store = createMemoryCacheStore({ maxEntries: 2, now: () => time });
    await store.set('a', '1', 100);
    await store.set('b', '2', 100);
    await store.set('c', '3', 100);

    await expect(store.get('a')).resolves.toBeNull();
    await expect(store.get('c')).resolves.toBe('3');
    time = 100;
    await expect(store.get('c')).resolves.toBeNull();
  });
});

describe('redis cache store', () => {
  const url = getTestRedisUrl();
  const store = createRedisCacheStore(url, logger, 'cache-test:');
  const raw = new Redis(url);

  afterAll(async () => {
    await raw.del('cache-test:key', 'cache-test:counter');
    raw.disconnect();
    store.close();
  });

  it('stores with a TTL, deletes and counts', async () => {
    await vi.waitFor(() => store.set('key', 'value', 60_000));
    await expect(store.get('key')).resolves.toBe('value');
    expect(await raw.pttl('cache-test:key')).toBeGreaterThan(0);

    await store.delete('key');
    await expect(store.get('key')).resolves.toBeNull();

    await raw.del('cache-test:counter');
    await store.increment('counter');
    await store.increment('counter');
    await expect(store.get('counter')).resolves.toBe('2');
  });
});
