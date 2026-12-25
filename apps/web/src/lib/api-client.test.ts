import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createApiClient } from './api-client';

const schema = z.object({ ok: z.boolean() });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const unauthorized = () => json(401, { error: { code: 'UNAUTHORIZED', message: 'Sign in' } });

function setup(handler: (url: string, init: RequestInit) => Response) {
  const calls: { url: string; init: RequestInit; headers: Headers }[] = [];
  const client = createApiClient({
    baseUrl: '/api',
    fetchFn: (input, init = {}) => {
      const url = input as string;
      calls.push({ url, init, headers: new Headers(init.headers) });
      return Promise.resolve(handler(url, init));
    },
  });
  return { client, calls };
}

function authHooks(refreshResult: boolean) {
  let token = 'old';
  const refresh = vi.fn(() => {
    if (refreshResult) token = 'new';
    return Promise.resolve(refreshResult);
  });
  return { getAccessToken: () => token, refresh };
}

const tokenAware = (_url: string, init: RequestInit) =>
  new Headers(init.headers).get('Authorization') === 'Bearer new'
    ? json(200, { ok: true })
    : unauthorized();

describe('api client', () => {
  it('returns validated data and sends credentials', async () => {
    const { client, calls } = setup(() => json(200, { ok: true }));
    await expect(client.request('/x', { schema })).resolves.toEqual({ ok: true });
    expect(calls[0]?.url).toBe('/api/x');
    expect(calls[0]?.init.credentials).toBe('include');
    expect(calls[0]?.headers.has('X-Requested-With')).toBe(false);
  });

  it('adds the CSRF header on writes', async () => {
    const { client, calls } = setup(() => json(200, { ok: true }));
    await client.request('/x', { schema, method: 'POST', body: { a: 1 } });
    expect(calls[0]?.headers.get('X-Requested-With')).toBe('reservex-web');
    expect(calls[0]?.init.body).toBe('{"a":1}');
  });

  it('maps the standard error body', async () => {
    const { client } = setup(() =>
      json(404, { error: { code: 'NOT_FOUND', message: 'Nope', requestId: 'r1' } }),
    );
    await expect(client.request('/x', { schema })).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
      requestId: 'r1',
    });
  });

  it('handles non-JSON errors, bad shapes and network failures', async () => {
    const gateway = setup(() => new Response('<html>', { status: 502 }));
    await expect(gateway.client.request('/x', { schema })).rejects.toMatchObject({
      code: 'HTTP_ERROR',
    });

    const wrongShape = setup(() => json(200, { nope: 1 }));
    await expect(wrongShape.client.request('/x', { schema })).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    const offline = createApiClient({
      baseUrl: '/api',
      fetchFn: () => Promise.reject(new TypeError('failed')),
    });
    await expect(offline.request('/x', { schema })).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
    });
  });

  it('refreshes once for concurrent 401s, then retries each request', async () => {
    const { client, calls } = setup(tokenAware);
    const hooks = authHooks(true);
    client.setAuth(hooks);

    await Promise.all([client.request('/a', { schema }), client.request('/b', { schema })]);

    expect(hooks.refresh).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(4);
  });

  it('gives up without looping when refresh fails', async () => {
    const { client, calls } = setup(unauthorized);
    const hooks = authHooks(false);
    client.setAuth(hooks);

    await expect(client.request('/a', { schema })).rejects.toMatchObject({ status: 401 });
    expect(hooks.refresh).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(1);
  });

  it('retries only once even if the new token is rejected', async () => {
    const { client, calls } = setup(unauthorized);
    const hooks = authHooks(true);
    client.setAuth(hooks);

    await expect(client.request('/a', { schema })).rejects.toMatchObject({ status: 401 });
    expect(hooks.refresh).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(2);
  });

  it('treats an HTML page on an API call as a waking server', async () => {
    const { client } = setup(
      () => new Response('<html>', { status: 200, headers: { 'Content-Type': 'text/html' } }),
    );
    await expect(client.request('/x', { schema })).rejects.toMatchObject({
      status: 503,
      code: 'SERVER_WAKING',
    });
  });
});
