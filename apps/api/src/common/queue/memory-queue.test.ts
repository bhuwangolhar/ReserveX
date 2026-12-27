import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSilentLogger } from '../../test/helpers';
import { createMemoryQueue } from './memory-queue';

const createQueue = () =>
  createMemoryQueue({ logger: buildSilentLogger(), retry: { attempts: 3, backoffMs: 100 } });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('memory queue', () => {
  it('runs a delayed job once per job id', async () => {
    const queue = createQueue();
    const handler = vi.fn(() => Promise.resolve());
    queue.start({ work: handler });
    await queue.enqueue('work', { n: 1 }, { delayMs: 500, jobId: 'a' });
    await queue.enqueue('work', { n: 2 }, { delayMs: 500, jobId: 'a' });

    await vi.advanceTimersByTimeAsync(499);
    expect(handler).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(handler).toHaveBeenCalledExactlyOnceWith({ n: 1 });
    await queue.close();
  });

  it('retries with growing delays, then gives up', async () => {
    const queue = createQueue();
    const handler = vi.fn(() => Promise.reject(new Error('boom')));
    queue.start({ work: handler });
    await queue.enqueue('work', {});

    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(handler).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(200);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(handler).toHaveBeenCalledTimes(3);
    await queue.close();
  });

  it('repeats a scheduled job until closed', async () => {
    const queue = createQueue();
    const handler = vi.fn(() => Promise.resolve());
    queue.start({ tick: handler });
    await queue.schedule('tick', 1_000);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(handler).toHaveBeenCalledTimes(3);

    await queue.close();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(handler).toHaveBeenCalledTimes(3);
  });
});

describe('memory queue unschedule', () => {
  it('stops a schedule, and ignores a name it does not know', async () => {
    vi.useFakeTimers();
    const queue = createMemoryQueue({ logger: buildSilentLogger() });
    const handler = vi.fn(() => Promise.resolve());
    queue.start({ tick: handler });
    await queue.schedule('tick', 1_000);
    await vi.advanceTimersByTimeAsync(1_000);
    const before = handler.mock.calls.length;

    await queue.unschedule('tick');
    await queue.unschedule('never-scheduled');
    await vi.advanceTimersByTimeAsync(5_000);

    expect(handler).toHaveBeenCalledTimes(before);
    await queue.close();
    vi.useRealTimers();
  });
});
