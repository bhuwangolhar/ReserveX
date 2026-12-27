import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, json, renderApp } from '@/test/render';

const id = '0192f000-0000-7000-8000-000000000009';

const detail = {
  id,
  title: 'Night of Strings',
  description: 'An evening of music.',
  category: 'music',
  city: 'Pune',
  posterUrl: null,
  shows: [
    {
      id: '0192f000-0000-7000-8000-000000000010',
      startsAt: '2027-01-10T13:30:00.000Z',
      endsAt: '2027-01-10T15:30:00.000Z',
      salesOpenAt: '2020-01-01T00:00:00.000Z',
      status: 'scheduled',
      venue: { id: '0192f000-0000-7000-8000-000000000011', name: 'City Hall', city: 'Pune' },
      priceFromPaise: 29900,
    },
  ],
};

describe('EventDetailPage', () => {
  it('shows the event and its shows', async () => {
    renderApp(`/events/${id}`, (url) =>
      url.includes('/events/') ? json(200, detail) : apiError(401, 'UNAUTHORIZED'),
    );
    expect(await screen.findByRole('heading', { name: 'Night of Strings' })).toBeTruthy();
    expect(screen.getByText('City Hall, Pune')).toBeTruthy();
    expect(screen.getByText('From ₹299')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'View seats' }).getAttribute('href')).toBe(
      '/shows/0192f000-0000-7000-8000-000000000010',
    );
  });

  it('says so when the event does not exist', async () => {
    renderApp(`/events/${id}`, (url) =>
      url.includes('/events/') ? apiError(404, 'NOT_FOUND') : apiError(401, 'UNAUTHORIZED'),
    );
    expect(await screen.findByRole('heading', { name: 'Event not found' })).toBeTruthy();
  });
});
