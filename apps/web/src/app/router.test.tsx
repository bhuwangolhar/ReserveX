import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, demoSession, json, renderApp } from '@/test/render';

describe('routing', () => {
  it('redirects a signed-out visitor from /account to /login', async () => {
    const { router } = renderApp('/account', () => apiError(401, 'UNAUTHORIZED'));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('restores the session from the refresh cookie and shows the account', async () => {
    renderApp('/account', () => json(200, demoSession));
    expect(await screen.findByRole('heading', { name: 'Your account' })).toBeTruthy();
    expect(screen.getByText('customer@example.com')).toBeTruthy();
  });

  it('shows a not-found page for unknown paths', async () => {
    renderApp('/nope', () => apiError(401, 'UNAUTHORIZED'));
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeTruthy();
  });
});
