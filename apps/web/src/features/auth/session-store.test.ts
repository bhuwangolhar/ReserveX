import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createApiClient } from '@/lib/api-client';
import { apiError, demoSession, json } from '@/test/render';
import { createSessionStore } from './session-store';

function storeWith(...responses: Response[]) {
  const fetchFn = vi.fn<typeof fetch>(() =>
    Promise.resolve(responses.shift() ?? apiError(500, 'INTERNAL_ERROR')),
  );
  const client = createApiClient({ baseUrl: '/api', fetchFn });
  return { store: createSessionStore(client), client, fetchFn };
}

describe('session store', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is anonymous when there is no refresh cookie', async () => {
    const { store } = storeWith(apiError(401, 'UNAUTHORIZED'));
    await store.restore();
    expect(store.getState()).toEqual({ status: 'anonymous', user: null });
  });

  it('keeps retrying while the server wakes up', async () => {
    vi.useFakeTimers();
    const { store, fetchFn } = storeWith(json(503, {}), json(503, {}), json(200, demoSession));
    const restored = store.restore();
    await vi.runAllTimersAsync();
    await restored;
    expect(store.getState().status).toBe('authenticated');
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it('runs one restore even when asked twice', async () => {
    const { store, fetchFn } = storeWith(json(200, demoSession));
    await Promise.all([store.restore(), store.restore()]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('refreshes once on a 401 and retries with the new token', async () => {
    const { store, client, fetchFn } = storeWith(
      json(200, demoSession),
      apiError(401, 'UNAUTHORIZED'),
      json(200, { ...demoSession, accessToken: 'second-token' }),
      json(200, { ok: true }),
    );
    await store.restore();
    await client.request('/v1/thing', { schema: z.object({ ok: z.boolean() }) });

    const retried = fetchFn.mock.calls[3];
    expect(new Headers(retried?.[1]?.headers).get('Authorization')).toBe('Bearer second-token');
    expect(fetchFn).toHaveBeenCalledTimes(4);
  });

  it('sends the token of the store that restored, when a second one was created', async () => {
    // What StrictMode does: the store is created twice and only the first is used.
    const { store, client, fetchFn } = storeWith(json(200, demoSession), json(200, { ok: true }));
    createSessionStore(client);

    await store.restore();
    await client.request('/v1/thing', { schema: z.object({ ok: z.boolean() }) });

    const sent = fetchFn.mock.calls[1]?.[1]?.headers;
    expect(new Headers(sent).get('Authorization')).toBe(`Bearer ${demoSession.accessToken}`);
  });
});
