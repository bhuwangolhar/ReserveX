import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, demoSession, json, renderApp } from '@/test/render';

const signedOut = () => apiError(401, 'UNAUTHORIZED');

describe('LoginPage', () => {
  it('validates with the shared schema before calling the API', async () => {
    const { fetchMock } = renderApp('/login', signedOut);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Enter a valid email address')).toBeTruthy();
    expect(screen.getByText('Enter your password')).toBeTruthy();
    expect(screen.getByLabelText('Email').getAttribute('aria-invalid')).toBe('true');
    expect(fetchMock.mock.calls.some(([url]) => url.endsWith('/auth/login'))).toBe(false);
  });

  it('shows the server message for wrong credentials', async () => {
    renderApp('/login', (url) =>
      url.endsWith('/auth/login')
        ? apiError(401, 'INVALID_CREDENTIALS', 'Wrong email or password')
        : apiError(401, 'UNAUTHORIZED'),
    );
    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: 'a@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'not-the-one' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Wrong email or password');
  });

  it('signs in as the demo customer and leaves the page', async () => {
    const { router } = renderApp('/login', (url) => {
      if (url.endsWith('/auth/login')) return json(200, demoSession);
      if (url.includes('/events')) return json(200, { items: [], nextCursor: null });
      return apiError(401, 'UNAUTHORIZED');
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Continue as demo customer' }));

    expect(await screen.findByRole('link', { name: 'Account' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/');
  });
});
