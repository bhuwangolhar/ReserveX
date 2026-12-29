import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, demoSession, json, renderApp } from '@/test/render';

const id = (n: number) => `0192f000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const SHOW = id(3);

const counts = { seats: 50, sold: 1, held: 0, available: 49, revenuePaise: 150000 };

function handler(bodies: unknown[]) {
  return (url: string, init: RequestInit): Response => {
    if (url.endsWith('/auth/refresh')) {
      return json(200, { ...demoSession, user: { ...demoSession.user, role: 'organizer' } });
    }
    if (url.endsWith(`/shows/${SHOW}/sales`)) {
      return json(200, {
        showId: SHOW,
        startsAt: '2027-01-10T13:30:00.000Z',
        event: { id: id(2), title: 'Night of Strings' },
        venueName: 'City Hall',
        bookings: 1,
        totals: counts,
        sections: [],
      });
    }
    if (url.endsWith('/tickets/check-in')) {
      bodies.push(JSON.parse(init.body as string));
      if (bodies.length > 1) {
        return apiError(409, 'TICKET_ALREADY_USED', 'This ticket has already been used');
      }
      return json(200, {
        ticketId: id(9),
        sectionName: 'Gold',
        rowLabel: 'A',
        seatNumber: 4,
        checkedInAt: '2027-01-10T13:00:00.000Z',
      });
    }
    return apiError(404, 'NOT_FOUND');
  };
}

async function enter(code: string) {
  fireEvent.change(await screen.findByLabelText('Or enter the ticket code'), {
    target: { value: code },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Check in' }));
}

describe('check-in page', () => {
  it('admits a typed code, then refuses it the second time', async () => {
    const bodies: unknown[] = [];
    renderApp(`/organizer/shows/${SHOW}/check-in`, handler(bodies));

    await enter('  abc.def  ');
    expect(await screen.findByText('Admit')).toBeTruthy();
    expect(screen.getByText(/Gold · Seat A4/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Scan next ticket' }));
    expect(screen.queryByText('Admit')).toBeNull();
    await enter('abc.def');

    expect(await screen.findByText('Do not admit')).toBeTruthy();
    expect(screen.getByText('This ticket has already been used')).toBeTruthy();
    expect(bodies[0]).toEqual({ showId: SHOW, qrToken: 'abc.def' });
  });
});
