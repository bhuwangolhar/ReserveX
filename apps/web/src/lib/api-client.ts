import { errorResponseSchema, PROJECT_SLUG } from '@reservex/shared';
import type { z } from 'zod';

export type ApiClient = ReturnType<typeof createApiClient>;

interface ApiErrorOptions {
  status: number;
  code: string;
  message: string;
  details?: Record<string, unknown>;
  requestId?: string | undefined;
  cause?: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown>;
  readonly requestId: string | undefined;

  constructor(options: ApiErrorOptions) {
    super(options.message, { cause: options.cause });
    this.name = 'ApiError';
    this.status = options.status;
    this.code = options.code;
    this.details = options.details ?? {};
    this.requestId = options.requestId;
  }
}

export interface AuthHooks {
  getAccessToken: () => string | null;
  /** Gets a new access token. Its own request must pass skipAuthRefresh. */
  refresh: () => Promise<boolean>;
}

export interface RequestOptions<T> {
  schema: z.ZodType<T>;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  skipAuthRefresh?: boolean;
  /** Lets the request finish after the page is closed. */
  keepalive?: boolean;
}

type SendOptions = Omit<RequestOptions<unknown>, 'schema'>;

async function toApiError(response: Response): Promise<ApiError> {
  const parsed = errorResponseSchema.safeParse(await response.json().catch(() => null));
  if (parsed.success) {
    return new ApiError({ status: response.status, ...parsed.data.error });
  }
  return new ApiError({
    status: response.status,
    code: 'HTTP_ERROR',
    message: `Request failed with status ${String(response.status)}`,
  });
}

export function createApiClient({
  baseUrl,
  fetchFn = (input, init) => fetch(input, init),
}: {
  baseUrl: string;
  fetchFn?: typeof fetch;
}) {
  let auth: AuthHooks | null = null;
  let refreshing: Promise<boolean> | null = null;

  // All requests that hit 401 together share one refresh (important with token rotation).
  function refreshOnce(hooks: AuthHooks): Promise<boolean> {
    refreshing ??= hooks
      .refresh()
      .catch(() => false)
      .finally(() => {
        refreshing = null;
      });
    return refreshing;
  }

  async function send(path: string, options: SendOptions, token: string | null) {
    const method = options.method ?? 'GET';
    const headers = new Headers({ ...options.headers, Accept: 'application/json' });
    if (options.body !== undefined) headers.set('Content-Type', 'application/json');
    if (method !== 'GET') headers.set('X-Requested-With', `${PROJECT_SLUG}-web`);
    if (token) headers.set('Authorization', `Bearer ${token}`);

    const init: RequestInit = { method, headers, credentials: 'include' };
    if (options.body !== undefined) init.body = JSON.stringify(options.body);
    if (options.signal) init.signal = options.signal;
    if (options.keepalive) init.keepalive = true;

    try {
      return await fetchFn(`${baseUrl}${path}`, init);
    } catch (cause) {
      if (options.signal?.aborted) throw cause;
      throw new ApiError({
        status: 0,
        code: 'NETWORK_ERROR',
        message: 'Cannot reach the server',
        cause,
      });
    }
  }

  async function request<T>(path: string, options: RequestOptions<T>): Promise<T> {
    const hooks = auth;
    const usedToken = hooks?.getAccessToken() ?? null;
    let response = await send(path, options, usedToken);

    if (response.status === 401 && hooks && !options.skipAuthRefresh) {
      // If the token already changed, another request refreshed it: just retry.
      const refreshed = hooks.getAccessToken() !== usedToken || (await refreshOnce(hooks));
      if (refreshed) response = await send(path, options, hooks.getAccessToken());
    }

    // A sleeping host can answer with an HTML "starting" page instead of JSON.
    if (response.ok && response.headers.get('content-type')?.includes('text/html')) {
      throw new ApiError({
        status: 503,
        code: 'SERVER_WAKING',
        message: 'The server is still starting',
      });
    }

    if (!response.ok) throw await toApiError(response);

    const data: unknown =
      response.status === 204 ? undefined : await response.json().catch(() => undefined);
    const result = options.schema.safeParse(data);
    if (!result.success) {
      throw new ApiError({
        status: response.status,
        code: 'INVALID_RESPONSE',
        message: 'The server sent an unexpected response',
        cause: result.error,
      });
    }
    return result.data;
  }

  return {
    request,
    setAuth(hooks: AuthHooks | null): void {
      auth = hooks;
    },
  };
}
