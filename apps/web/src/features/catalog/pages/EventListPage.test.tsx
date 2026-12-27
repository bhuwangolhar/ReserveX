import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, json, renderApp } from '@/test/render';

const event = (n: number) => ({
  id: `0192f000-0000-7000-8000-00000000000${String(n)}`,
  title: `Show number ${String(n)}`,
  category: 'music',
  city: 'Pune',
  posterUrl: null,
  nextShowAt: '2027-01-10T13:30:00.000Z',
  priceFromPaise: 49900,
});

function api(events: (url: string) => Response) {
  return (url: string) => (url.includes('/events') ? events(url) : apiError(401, 'UNAUTHORIZED'));
}

describe('EventListPage', () => {
  it('shows a skeleton, then events with venue time and price', async () => {
    renderApp(
      '/',
      api(() => json(200, { items: [event(1)], nextCursor: null })),
    );
    expect(screen.getByRole('status', { name: 'Loading events' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Show number 1' })).toBeTruthy();
    expect(screen.getByText('From ₹499')).toBeTruthy();
    expect(screen.getByText(/7:00.pm IST/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('appends the next page using the cursor', async () => {
    renderApp(
      '/',
      api((url) =>
        url.includes('cursor=next')
          ? json(200, { items: [event(2)], nextCursor: null })
          : json(200, { items: [event(1)], nextCursor: 'next' }),
      ),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByRole('heading', { name: 'Show number 2' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Show number 1' })).toBeTruthy();
  });

  it('puts the filters in the address bar and sends them to the API', async () => {
    const { router, fetchMock } = renderApp(
      '/?category=nonsense',
      api(() => json(200, { items: [], nextCursor: null })),
    );
    expect(await screen.findByText('No upcoming events yet.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('City'), { target: { value: 'Pune' } });
    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2027-01-05' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByText('No events match these filters.')).toBeTruthy();
    expect(router.state.location.search).toBe('?city=Pune&date=2027-01-05');
    const requestUrl = new URL(String(fetchMock.mock.calls.at(-1)?.[0]), window.location.origin);
    expect(`${requestUrl.pathname}${requestUrl.search}`).toBe(
      '/api/v1/events?city=Pune&from=2027-01-05T00%3A00%3A00%2B05%3A30',
    );
  });

  it('shows an error with a retry button', async () => {
    renderApp(
      '/',
      api(() => apiError(500, 'INTERNAL_ERROR', 'Internal server error')),
    );
    expect((await screen.findByRole('alert')).textContent).toContain('Internal server error');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('shows the waking state on a gateway error', async () => {
    renderApp(
      '/',
      api(() => json(503, {})),
    );
    expect(await screen.findByText(/waking up/)).toBeTruthy();
  });
});
