import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, demoSession, json, renderApp } from '@/test/render';

const id = (n: number) => `0192f000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const SHOW = id(1);
const HOLD = id(900);
const SEATS = Array.from({ length: 7 }, (_, index) => id(100 + index));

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

/** A server clock years away from the device clock: only the difference may matter. */
const hold = (status = 'active') => ({
  id: HOLD,
  showId: SHOW,
  status,
  serverTime: '2001-01-01T00:00:00.000Z',
  expiresAt: '2001-01-01T00:10:00.000Z',
  seats: [
    { seatId: SEATS[0], sectionName: 'Gold', rowLabel: 'A', seatNumber: 1, pricePaise: 150000 },
  ],
  totalPaise: 150000,
});

interface Server {
  signedIn: boolean;
  taken: Set<string>;
  create: () => Response;
  released: number;
}

let server: Server;

function handler(url: string, init: RequestInit): Response {
  if (url.endsWith('/auth/refresh')) {
    return server.signedIn ? json(200, demoSession) : apiError(401, 'UNAUTHORIZED');
  }
  if (url.endsWith('/seats')) {
    return json(200, {
      showId: SHOW,
      sections: [{ id: id(4), name: 'Gold', position: 0, pricePaise: 150000 }],
      seats: SEATS.map((seat, index) => [
        seat,
        0,
        'A',
        index + 1,
        index,
        0,
        server.taken.has(seat) ? 1 : 0,
      ]),
    });
  }
  if (url.endsWith('/holds')) return server.create();
  if (url.endsWith(`/holds/${HOLD}`)) {
    if (init.method !== 'DELETE') return json(200, hold());
    server.released += 1;
    server.taken.clear();
    return new Response(null, { status: 204 });
  }
  return json(200, show);
}

const seat = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name},`) });

async function open() {
  const app = renderApp(`/shows/${SHOW}`, handler);
  await screen.findByRole('group', { name: /^Seat map/ });
  // The session is restored before anything can be held.
  if (server.signedIn) await screen.findByRole('link', { name: 'Account' });
  else await screen.findByRole('link', { name: 'Sign in' });
  return app;
}

async function holdSeat() {
  fireEvent.click(seat('A1'));
  fireEvent.click(screen.getByRole('button', { name: 'Hold 1 seat' }));
  await screen.findByRole('region', { name: 'Your seats' });
}

beforeEach(() => {
  server = {
    signedIn: true,
    taken: new Set(),
    released: 0,
    create: () => {
      server.taken.add(SEATS[0]!);
      return json(201, hold());
    },
  };
});
afterEach(() => {
  vi.useRealTimers();
});

describe('choosing seats', () => {
  it('selects, deselects and stops at six', async () => {
    await open();

    fireEvent.click(seat('A1'));
    fireEvent.click(seat('A2'));
    expect(screen.getByRole('button', { name: 'Hold 2 seats' })).toBeTruthy();
    expect(screen.getByText('₹3,000')).toBeTruthy();
    fireEvent.click(seat('A2'));
    expect(seat('A2').getAttribute('aria-pressed')).toBe('false');

    for (const name of ['A2', 'A3', 'A4', 'A5', 'A6', 'A7']) fireEvent.click(seat(name));

    expect(screen.getByRole('button', { name: 'Hold 6 seats' })).toBeTruthy();
    expect(seat('A7').getAttribute('aria-pressed')).toBe('false');
    expect(await screen.findAllByText('Choose at most 6 seats')).not.toHaveLength(0);
  });

  it('works from the keyboard', async () => {
    await open();

    fireEvent.keyDown(seat('A1'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(seat('A2'));
    fireEvent.keyDown(seat('A2'), { key: ' ' });

    expect(seat('A2').getAttribute('aria-pressed')).toBe('true');
  });

  it('asks a signed-out visitor to sign in', async () => {
    server.signedIn = false;
    const { router } = await open();

    fireEvent.click(seat('A1'));
    fireEvent.click(screen.getByRole('button', { name: 'Hold 1 seat' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
    expect(router.state.location.state).toEqual({ from: `/shows/${SHOW}` });
  });
});

describe('holding seats', () => {
  it('sends the same key again only while the outcome is unknown', async () => {
    const answers = [
      () => apiError(500, 'INTERNAL_ERROR'),
      () => apiError(409, 'SALES_NOT_OPEN', 'Not open'),
      () => apiError(409, 'SALES_NOT_OPEN', 'Not open'),
    ];
    let calls = 0;
    server.create = () => answers[calls++]!();
    const { fetchMock } = await open();
    const sent = () =>
      fetchMock.mock.calls
        .filter(([url]) => url.endsWith('/holds'))
        .map(([, init]) => new Headers(init.headers).get('Idempotency-Key'));
    const press = async (times: number) => {
      fireEvent.click(await screen.findByRole('button', { name: 'Hold 1 seat' }));
      await vi.waitFor(() => expect(calls).toBe(times));
    };

    fireEvent.click(seat('A1'));
    await press(1);
    await press(2);
    await press(3);

    const [first, second, third] = sent();
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(second).toBe(first);
    expect(third).not.toBe(second);
  });

  it('counts down from the server time and releases on request', async () => {
    await open();
    await holdSeat();

    expect(screen.getByRole('timer').textContent).toMatch(/^(10:00|9:59)$/);
    expect(screen.getByText('Total ₹1,500')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Release seats' }));

    expect(await screen.findByText('Choose up to 6 seats.')).toBeTruthy();
    expect(server.released).toBe(1);
  });

  it('releases when the visitor goes to another page', async () => {
    const { router } = await open();
    await holdSeat();

    await act(() => router.navigate('/status'));

    expect(server.released).toBe(1);
  });

  it('keeps the hold on the way to checkout, and shows it again on return', async () => {
    const { router } = await open();
    await holdSeat();

    fireEvent.click(screen.getByRole('button', { name: 'Proceed to payment' }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/checkout/${HOLD}`));
    expect(server.released).toBe(0);

    await act(() => router.navigate(-1));
    expect(await screen.findByRole('region', { name: 'Your seats' })).toBeTruthy();
    await act(() => router.navigate('/status'));
    expect(server.released).toBe(1);
  });

  it('releases when the tab is closed, with a request that outlives the page', async () => {
    const { fetchMock } = await open();
    await holdSeat();

    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });

    expect(server.released).toBe(1);
    const sent = fetchMock.mock.calls.find(([, init]) => init.method === 'DELETE');
    expect(sent?.[1].keepalive).toBe(true);
  });

  it('shows a dialog when the time runs out', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await open();
    await holdSeat();

    server.taken.clear();
    await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));

    expect(await screen.findByRole('dialog', { name: 'Your hold expired' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Choose seats again' }));
    expect(await screen.findByText('Choose up to 6 seats.')).toBeTruthy();
  });

  it('on a conflict, says so, redraws the map and drops the lost seat', async () => {
    server.create = () => {
      server.taken.add(SEATS[0]!);
      return json(409, {
        error: {
          code: 'SEATS_UNAVAILABLE',
          message: 'Some of these seats were just taken. Choose again.',
          details: { seatIds: [SEATS[0]] },
        },
      });
    };
    await open();

    fireEvent.click(seat('A1'));
    fireEvent.click(seat('A2'));
    fireEvent.click(screen.getByRole('button', { name: 'Hold 2 seats' }));

    expect(await screen.findAllByText(/were just taken/)).not.toHaveLength(0);
    expect(await screen.findByRole('button', { name: /^A1,.*taken$/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Hold 1 seat' })).toBeTruthy();
  });

  it('picks up a hold that already exists', async () => {
    server.create = () =>
      json(409, {
        error: {
          code: 'HOLD_ALREADY_ACTIVE',
          message: 'You already hold seats for this show. Release them first.',
          details: { holdId: HOLD },
        },
      });
    await open();

    await holdSeat();

    expect(screen.getByRole('timer')).toBeTruthy();
  });
});
