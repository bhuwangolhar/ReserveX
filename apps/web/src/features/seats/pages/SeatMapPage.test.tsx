import { act, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, renderApp } from '@/test/render';
import { SEAT_POLL_MS } from '../hooks';

const id = (n: number) => `0192f000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const SHOW = id(1);

const show = {
  id: SHOW,
  startsAt: '2027-01-10T13:30:00.000Z',
  endsAt: '2027-01-10T15:30:00.000Z',
  salesOpenAt: '2020-01-01T00:00:00.000Z',
  status: 'on_sale',
  event: { id: id(2), title: 'Night of Strings', category: 'music' },
  venue: { id: id(3), name: 'City Hall', city: 'Pune', address: '1 Road' },
  sections: [],
};

const seatMap = (second: 0 | 1) => ({
  showId: SHOW,
  sections: [{ id: id(4), name: 'Gold', position: 0, pricePaise: 150000 }],
  seats: [
    [id(5), 0, 'A', 1, 0, 0, 0],
    [id(6), 0, 'A', 2, 1, 0, second],
  ],
});

function api(seats: () => Response) {
  return (url: string) => {
    if (url.endsWith('/seats')) return seats();
    if (url.includes('/shows/')) return json(200, show);
    return apiError(401, 'UNAUTHORIZED');
  };
}

describe('SeatMapPage', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('draws the seats with a price legend, then picks up a change by polling', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let taken: 0 | 1 = 0;
    renderApp(
      `/shows/${SHOW}`,
      api(() => json(200, seatMap(taken))),
    );

    expect(screen.getByRole('status', { name: 'Loading seats' })).toBeTruthy();
    expect(
      await screen.findByRole('group', { name: 'Seat map: 2 of 2 seats available' }),
    ).toBeTruthy();
    expect(screen.getByText(/Gold · ₹1,500 · 2 available/)).toBeTruthy();

    taken = 1;
    await act(() => vi.advanceTimersByTimeAsync(SEAT_POLL_MS));

    expect(
      await screen.findByRole('group', { name: 'Seat map: 1 of 2 seats available' }),
    ).toBeTruthy();
    expect(screen.getByText('A2, Gold, ₹1,500, taken')).toBeTruthy();
  });

  it('says so when the show is not available, and stops asking', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { fetchMock } = renderApp(
      `/shows/${SHOW}`,
      api(() => apiError(404, 'NOT_FOUND')),
    );
    expect(await screen.findByRole('heading', { name: 'Show not found' })).toBeTruthy();

    const calls = fetchMock.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(SEAT_POLL_MS * 3));
    expect(fetchMock.mock.calls.length).toBe(calls);
  });
});
