import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, demoSession, json, renderApp } from '@/test/render';

const noEvents = (url: string) =>
  url.includes('/events')
    ? json(200, { items: [], nextCursor: null })
    : apiError(401, 'UNAUTHORIZED');

describe('accessibility', () => {
  it('names the tab after the page', async () => {
    const { router } = renderApp('/', noEvents);
    await waitFor(() => expect(document.title).toBe('Upcoming events · ReserveX'));

    await router.navigate('/login');
    await waitFor(() => expect(document.title).toBe('Sign in · ReserveX'));
  });

  it('moves focus to the content on a new page, but not on first load or a filter change', async () => {
    const { router } = renderApp('/', noEvents);
    await screen.findByText('No upcoming events yet.');
    expect(document.activeElement).toBe(document.body);

    await router.navigate('/?city=Pune');
    await screen.findByText('No events match these filters.');
    expect(document.activeElement).toBe(document.body);

    fireEvent.click(screen.getByRole('link', { name: 'Sign in' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('main')));
  });

  it('gives a customer on an organizer page a heading and a way out', async () => {
    renderApp('/organizer', (url) =>
      url.endsWith('/auth/refresh') ? json(200, demoSession) : apiError(404, 'NOT_FOUND'),
    );

    expect(await screen.findByRole('heading', { name: 'Not available' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Browse events' })).toBeTruthy();
  });
});
