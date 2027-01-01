import { bookingSchema, bookingTicketsSchema, myBookingListSchema } from '@reservex/shared';
import { api } from '@/lib/api';

export function fetchMyBookings(cursor: string | null, signal: AbortSignal) {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  return api.request(`/v1/me/bookings${query}`, { schema: myBookingListSchema, signal });
}

export function fetchTickets(bookingId: string, signal: AbortSignal) {
  return api.request(`/v1/bookings/${encodeURIComponent(bookingId)}/tickets`, {
    schema: bookingTicketsSchema,
    signal,
  });
}

export function cancelBooking(bookingId: string) {
  return api.request(`/v1/bookings/${encodeURIComponent(bookingId)}/cancel`, {
    method: 'POST',
    schema: bookingSchema,
  });
}
