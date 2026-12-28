import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, demoSession, json, renderApp } from '@/test/render';
import { FAST_POLL_MS } from './BookingStatusPage';

const id = (n: number) => `0192f000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const SHOW = id(1);
const HOLD = id(900);
const BOOKING = id(5);
const SEAT = id(100);

const hold = (status = 'active') => ({
  id: HOLD,
  showId: SHOW,
  status,
  serverTime: '2001-01-01T00:00:00.000Z',
  expiresAt: '2001-01-01T00:10:00.000Z',
  seats: [{ seatId: SEAT, sectionName: 'Gold', rowLabel: 'A', seatNumber: 1, pricePaise: 150000 }],
  totalPaise: 150000,
});

const booking = (status: string, provider: 'fake' | 'razorpay' = 'fake') => ({
  id: BOOKING,
  showId: SHOW,
  holdId: HOLD,
  status,
  totalPaise: 150000,
  expiresAt: '2001-01-01T00:10:00.000Z',
  serverTime: '2001-01-01T00:00:00.000Z',
  seats: hold().seats,
  payment: {
    provider,
    orderId: 'order_1',
    amountPaise: 150000,
    currency: 'INR',
    keyId: provider === 'razorpay' ? 'rzp_test_abc' : null,
  },
});

const answer = {
  razorpay_order_id: 'order_1',
  razorpay_payment_id: 'pay_1',
  razorpay_signature: 'signature',
};

interface Server {
  provider: 'fake' | 'razorpay';
  statuses: string[];
  holdStatus: string;
  sent: string[];
}
let server: Server;

function handler(url: string, init: RequestInit): Response {
  const call = `${init.method ?? 'GET'} ${url.replace(/^.*\/v1/, '')}`;
  server.sent.push(call);
  if (url.endsWith('/auth/refresh')) return json(200, demoSession);
  if (url.endsWith(`/holds/${HOLD}`)) {
    return init.method === 'DELETE'
      ? new Response(null, { status: 204 })
      : json(200, hold(server.holdStatus));
  }
  if (url.endsWith('/simulate')) return json(200, answer);
  if (url.endsWith('/verify')) return json(200, booking('confirmed', server.provider));
  if (url.endsWith('/bookings')) return json(201, booking('pending_payment', server.provider));
  if (url.endsWith(`/bookings/${BOOKING}`)) {
    const status = server.statuses.length > 1 ? server.statuses.shift()! : server.statuses[0]!;
    return json(200, booking(status, server.provider));
  }
  return apiError(404, 'NOT_FOUND');
}

beforeEach(() => {
  server = { provider: 'fake', statuses: ['confirmed'], holdStatus: 'active', sent: [] };
});
afterEach(() => {
  vi.useRealTimers();
  delete window.Razorpay;
});

async function openCheckout() {
  const app = renderApp(`/checkout/${HOLD}`, handler);
  fireEvent.click(await screen.findByRole('button', { name: 'Pay ₹1,500' }));
  return app;
}

/** Stands in for checkout.js: `act` plays the customer. */
function stubRazorpay(play: (options: Record<string, unknown>) => void) {
  const seen: Record<string, unknown>[] = [];
  window.Razorpay = class {
    constructor(private options: Record<string, unknown>) {
      seen.push(options);
    }
    on() {}
    open() {
      play(this.options);
    }
  } as unknown as NonNullable<Window['Razorpay']>;
  return seen;
}

describe('checkout', () => {
  it('shows the seats, the total and the time left', async () => {
    renderApp(`/checkout/${HOLD}`, handler);

    expect(await screen.findByText('Gold · A1')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pay ₹1,500' })).toBeTruthy();
    expect(screen.getByRole('timer').textContent).toMatch(/^(10:00|9:59)$/);
  });

  it('takes a demo payment to the confirmed page', async () => {
    const { router } = await openCheckout();

    fireEvent.click(await screen.findByRole('button', { name: 'Pay ₹1,500 (demo)' }));

    expect(await screen.findByRole('heading', { name: 'Booking confirmed' })).toBeTruthy();
    expect(router.state.location.pathname).toBe(`/bookings/${BOOKING}`);
    expect(server.sent).toContain(`POST /bookings/${BOOKING}/payment/verify`);
  });

  it('keeps the seats when the payment window is closed', async () => {
    await openCheckout();

    fireEvent.click(await screen.findByRole('button', { name: 'Close without paying' }));

    expect(await screen.findByText(/Payment not completed/)).toBeTruthy();
    expect(server.sent.join()).not.toMatch(/simulate|verify|DELETE/);
  });

  it('opens Razorpay with the server order and reports what it returns', async () => {
    server.provider = 'razorpay';
    const seen = stubRazorpay((options) => {
      (options['handler'] as (response: unknown) => void)(answer);
    });

    await openCheckout();

    expect(await screen.findByRole('heading', { name: 'Booking confirmed' })).toBeTruthy();
    expect(seen[0]).toMatchObject({
      key: 'rzp_test_abc',
      order_id: 'order_1',
      amount: 150000,
      currency: 'INR',
    });
    expect(seen[0]!['timeout']).toBeGreaterThan(590);
    expect(server.sent).toContain(`POST /bookings/${BOOKING}/payment/verify`);
  });

  it('handles Razorpay being dismissed', async () => {
    server.provider = 'razorpay';
    stubRazorpay((options) => {
      (options['modal'] as { ondismiss: () => void }).ondismiss();
    });

    await openCheckout();

    expect(await screen.findByText(/Payment not completed/)).toBeTruthy();
    expect(server.sent.join()).not.toMatch(/verify/);
  });

  it('releases on request and goes back to the seats', async () => {
    const { router } = renderApp(`/checkout/${HOLD}`, handler);

    fireEvent.click(await screen.findByRole('button', { name: 'Release seats and choose again' }));

    await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/shows/${SHOW}`));
    expect(server.sent).toContain(`DELETE /holds/${HOLD}`);
  });

  it('offers no payment for a hold that has ended', async () => {
    server.holdStatus = 'expired';
    renderApp(`/checkout/${HOLD}`, handler);

    expect(await screen.findByText(/Your hold has ended/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Pay/ })).toBeNull();
  });
});

describe('booking status', () => {
  it('polls until the booking is settled, then stops', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    server.statuses = ['pending_payment', 'confirmed'];
    renderApp(`/bookings/${BOOKING}`, handler);
    expect(await screen.findByRole('heading', { name: 'Awaiting payment' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Pay now' }).getAttribute('href')).toBe(
      `/checkout/${HOLD}`,
    );

    await act(() => vi.advanceTimersByTimeAsync(FAST_POLL_MS));
    expect(await screen.findByRole('heading', { name: 'Booking confirmed' })).toBeTruthy();

    const calls = server.sent.length;
    await act(() => vi.advanceTimersByTimeAsync(FAST_POLL_MS * 5));
    expect(server.sent.length).toBe(calls);
  });

  it('says a refund is coming when the seats were lost', async () => {
    server.statuses = ['failed'];
    renderApp(`/bookings/${BOOKING}`, handler);

    expect(await screen.findByText(/It is being refunded/)).toBeTruthy();
  });
});
