import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, demoSession, json, renderApp } from '@/test/render';

const id = (n: number) => `0192f000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const BOOKING = id(5);

const show = {
  startsAt: '2027-01-10T13:30:00.000Z',
  eventTitle: 'Night of Strings',
  venueName: 'City Hall',
  venueCity: 'Pune',
};

const booking = (n: number, status: string) => ({
  id: id(n),
  status,
  totalPaise: 300000,
  createdAt: '2027-01-01T10:00:00.000Z',
  show,
  seats: ['A1', 'A2'],
  canCancel: status === 'confirmed',
  refundStatus: null as string | null,
});

const tickets = (status: string, count: number) => ({
  bookingId: BOOKING,
  status,
  show: { ...show, venueAddress: '1 Road' },
  tickets: Array.from({ length: count }, (_, index) => ({
    id: id(100 + index),
    sectionName: 'Gold',
    rowLabel: 'A',
    seatNumber: index + 1,
    status: 'valid',
    qrToken: `token-${String(index)}.signature`,
  })),
});

const signedIn = (answer: (url: string) => Response) => (url: string) =>
  url.endsWith('/auth/refresh') ? json(200, demoSession) : answer(url);

describe('my bookings', () => {
  it('lists bookings, links tickets for confirmed ones and loads more', async () => {
    renderApp(
      '/bookings',
      signedIn((url) =>
        url.includes('cursor=next')
          ? json(200, { items: [booking(6, 'expired')], nextCursor: null })
          : json(200, { items: [booking(5, 'confirmed')], nextCursor: 'next' }),
      ),
    );

    expect(await screen.findByText('Confirmed')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'View tickets' }).getAttribute('href')).toBe(
      `/bookings/${BOOKING}/tickets`,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

    expect(await screen.findByText('Expired')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'View tickets' })).toHaveLength(1);
  });

  it('cancels only after confirming, then shows the refund', async () => {
    let posts = 0;
    renderApp(
      '/bookings',
      signedIn((url) => {
        if (url.endsWith('/cancel')) {
          posts += 1;
          return json(200, {
            id: BOOKING,
            showId: id(20),
            holdId: id(21),
            status: 'cancelled',
            totalPaise: 300000,
            expiresAt: show.startsAt,
            serverTime: show.startsAt,
            seats: [],
            payment: null,
          });
        }
        const row = booking(5, 'confirmed');
        const item = posts
          ? { ...row, status: 'cancelled', canCancel: false, refundStatus: 'pending' }
          : row;
        return json(200, { items: [item], nextCursor: null });
      }),
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Cancel booking' }));
    expect(posts).toBe(0);
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, cancel and refund' }));

    expect(await screen.findByText('Refund in progress')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel booking' })).toBeNull();
  });

  it('says so when there are none', async () => {
    renderApp(
      '/bookings',
      signedIn(() => json(200, { items: [], nextCursor: null })),
    );

    expect(await screen.findByText('No bookings yet.', { exact: false })).toBeTruthy();
  });

  it('asks a signed-out visitor to sign in', async () => {
    renderApp('/bookings', () => apiError(401, 'UNAUTHORIZED'));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
  });
});

describe('ticket page', () => {
  it('draws one QR code per seat', async () => {
    renderApp(
      `/bookings/${BOOKING}/tickets`,
      signedIn(() => json(200, tickets('confirmed', 2))),
    );

    const code = await screen.findByRole('img', { name: 'QR code for seat A1' });
    expect(code.getAttribute('src')).toMatch(/^data:image\/svg\+xml/);
    expect(await screen.findByRole('img', { name: 'QR code for seat A2' })).toBeTruthy();
    expect(screen.getByText('token-0.signature')).toBeTruthy();
  });

  it('explains why there is no ticket', async () => {
    renderApp(
      `/bookings/${BOOKING}/tickets`,
      signedIn(() => json(200, tickets('pending_payment', 0))),
    );

    expect(await screen.findByText(/Status: Awaiting payment/)).toBeTruthy();
  });

  it("does not reveal another person's booking", async () => {
    renderApp(
      `/bookings/${BOOKING}/tickets`,
      signedIn(() => apiError(404, 'NOT_FOUND')),
    );

    expect(await screen.findByRole('heading', { name: 'Booking not found' })).toBeTruthy();
  });
});
