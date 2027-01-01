import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, demoSession, json, renderApp } from '@/test/render';

const id = (n: number) => `0192f000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const EVENT = id(2);
const SHOW = id(3);
const VENUE = id(4);
const SECTION = id(5);

const venues = {
  items: [
    {
      id: VENUE,
      name: 'City Hall',
      city: 'Pune',
      address: '1 Road',
      sections: [{ id: SECTION, name: 'Gold', rows: 5, seatsPerRow: 10 }],
    },
  ],
};

const summary = {
  id: EVENT,
  title: 'Night of Strings',
  description: 'Music',
  category: 'music',
  city: 'Pune',
  posterUrl: null,
  status: 'draft',
  createdAt: '2027-01-01T00:00:00.000Z',
};

const counts = { seats: 50, sold: 2, held: 1, available: 47, revenuePaise: 300000 };

let role: 'organizer' | 'customer';
let bodies: Record<string, unknown>[];

function handler(url: string, init: RequestInit): Response {
  if (url.endsWith('/auth/refresh')) {
    return json(200, { ...demoSession, user: { ...demoSession.user, role } });
  }
  if (init.method === 'POST' || init.method === 'PATCH') {
    bodies.push(JSON.parse(init.body as string) as Record<string, unknown>);
  }
  if (url.endsWith('/organizer/venues')) return json(200, venues);
  if (url.endsWith(`/shows/${SHOW}/sales`)) {
    return json(200, {
      showId: SHOW,
      startsAt: '2027-01-10T13:30:00.000Z',
      event: { id: EVENT, title: summary.title },
      venueName: 'City Hall',
      bookings: 1,
      totals: counts,
      sections: [{ id: SECTION, name: 'Gold', pricePaise: 150000, ...counts }],
    });
  }
  if (url.endsWith('/shows') && init.method === 'POST') {
    return json(201, { id: SHOW, seatCount: 50 });
  }
  if (url.endsWith(`/organizer/events/${EVENT}`)) {
    if (init.method === 'PATCH')
      return apiError(422, 'UNPROCESSABLE', 'Add an upcoming show first');
    return json(200, { ...summary, shows: [] });
  }
  if (url.endsWith('/organizer/events')) {
    if (init.method === 'POST') return json(201, { id: EVENT });
    return json(200, { items: [summary], nextCursor: null });
  }
  return apiError(404, 'NOT_FOUND');
}

beforeEach(() => {
  role = 'organizer';
  bodies = [];
});

const type = (label: string | RegExp, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};

describe('organizer dashboard', () => {
  it('lists events and links the dashboard in the header', async () => {
    renderApp('/organizer', handler);

    expect(await screen.findByText('Night of Strings')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Dashboard' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'My bookings' })).toBeNull();
  });

  it('is not shown to customers', async () => {
    role = 'customer';
    renderApp('/organizer', handler);

    expect(await screen.findByText('This page is for organizer accounts.')).toBeTruthy();
  });

  it('creates an event in a city that has a venue', async () => {
    const { router } = renderApp('/organizer/events/new', handler);
    await screen.findByRole('option', { name: 'Pune' });

    type('Title', 'Night of Strings');
    type('Description', 'Music');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    await vi.waitFor(() =>
      expect(router.state.location.pathname).toBe(`/organizer/events/${EVENT}`),
    );
    expect(bodies[0]).toEqual({
      title: 'Night of Strings',
      description: 'Music',
      category: 'music',
      city: 'Pune',
    });
  });

  it('adds a show with IST times and prices in paise', async () => {
    renderApp(`/organizer/events/${EVENT}/shows/new`, handler);
    await screen.findByLabelText('Starts (IST)');

    fireEvent.click(screen.getByRole('button', { name: 'Add show' }));
    expect(await screen.findByText('Enter the start')).toBeTruthy();
    expect(screen.getByText('Enter ₹1 to ₹1,00,000')).toBeTruthy();
    expect(bodies).toEqual([]);

    type('Starts (IST)', '2027-01-10T19:00');
    type('Ends (IST)', '2027-01-10T21:00');
    type(/^Gold/, '1500.50');
    fireEvent.click(screen.getByRole('button', { name: 'Add show' }));

    await vi.waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      venueId: VENUE,
      startsAt: '2027-01-10T19:00:00+05:30',
      endsAt: '2027-01-10T21:00:00+05:30',
      prices: [{ sectionId: SECTION, pricePaise: 150050 }],
    });
  });

  it('says why an event cannot be published', async () => {
    renderApp(`/organizer/events/${EVENT}`, handler);

    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));

    expect(await screen.findAllByText('Add an upcoming show first')).not.toHaveLength(0);
  });

  it('shows the sales of a show', async () => {
    renderApp(`/organizer/shows/${SHOW}/sales`, handler);

    expect(await screen.findByText('2 of 50')).toBeTruthy();
    expect(screen.getAllByText('₹3,000')).toHaveLength(2);
    expect(screen.getByRole('cell', { name: 'Gold' })).toBeTruthy();
  });
});
