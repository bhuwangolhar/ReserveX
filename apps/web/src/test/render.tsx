import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { vi } from 'vitest';
import { createQueryClient } from '@/app/query-client';
import { routes } from '@/app/router';
import { Toaster } from '@/components/ui/toast';
import { SessionProvider } from '@/features/auth/SessionProvider';

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });

export const apiError = (status: number, code: string, message = code) =>
  json(status, { error: { code, message } });

export const demoSession = {
  accessToken: 'test-token',
  expiresIn: 900,
  user: {
    id: '0192f000-0000-7000-8000-000000000001',
    email: 'customer@example.com',
    fullName: 'Demo Customer',
    phone: null,
    role: 'customer',
  },
};

type Handler = (url: string, init: RequestInit) => Response;

/** Renders the real app at `path` against a fake API. Signed out unless the handler says otherwise. */
export function renderApp(path: string, handler: Handler = () => apiError(404, 'NOT_FOUND')) {
  const fetchMock = vi.fn((url: string, init: RequestInit) => Promise.resolve(handler(url, init)));
  vi.stubGlobal('fetch', fetchMock);
  // jsdom does not implement scrolling.
  vi.stubGlobal('scrollTo', vi.fn());
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <SessionProvider>
        <RouterProvider router={router} />
      </SessionProvider>
      <Toaster />
    </QueryClientProvider>,
  );
  return { router, fetchMock };
}
