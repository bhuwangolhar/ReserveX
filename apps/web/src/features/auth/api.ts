import { authResponseSchema, type LoginInput, type RegisterInput } from '@reservex/shared';
import { z } from 'zod';
import type { ApiClient } from '@/lib/api-client';

// None of these may trigger the silent refresh: a 401 from them is the real answer.
export function registerRequest(client: ApiClient, body: RegisterInput) {
  return client.request('/v1/auth/register', {
    method: 'POST',
    body,
    schema: authResponseSchema,
    skipAuthRefresh: true,
  });
}

export function loginRequest(client: ApiClient, body: LoginInput) {
  return client.request('/v1/auth/login', {
    method: 'POST',
    body,
    schema: authResponseSchema,
    skipAuthRefresh: true,
  });
}

export function refreshRequest(client: ApiClient) {
  return client.request('/v1/auth/refresh', {
    method: 'POST',
    schema: authResponseSchema,
    skipAuthRefresh: true,
  });
}

export function logoutRequest(client: ApiClient) {
  return client.request('/v1/auth/logout', {
    method: 'POST',
    schema: z.undefined(),
    skipAuthRefresh: true,
  });
}
