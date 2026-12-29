import {
  checkInResultSchema,
  createdEventSchema,
  createdShowSchema,
  organizerEventListSchema,
  organizerEventSchema,
  showSalesSchema,
  venueListSchema,
  type CheckInInput,
  type CreateEventInput,
  type CreateShowInput,
} from '@reservex/shared';
import { z } from 'zod';
import { api } from '@/lib/api';

const event = (id: string) => `/v1/organizer/events/${encodeURIComponent(id)}`;

export function fetchOwnEvents(cursor: string | null, signal: AbortSignal) {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  return api.request(`/v1/organizer/events${query}`, { schema: organizerEventListSchema, signal });
}

export function fetchOwnEvent(id: string, signal: AbortSignal) {
  return api.request(event(id), { schema: organizerEventSchema, signal });
}

export function fetchVenues(signal: AbortSignal) {
  return api.request('/v1/organizer/venues', { schema: venueListSchema, signal });
}

export function fetchSales(showId: string, signal: AbortSignal) {
  return api.request(`/v1/organizer/shows/${encodeURIComponent(showId)}/sales`, {
    schema: showSalesSchema,
    signal,
  });
}

export function createEvent(input: CreateEventInput) {
  return api.request('/v1/organizer/events', {
    method: 'POST',
    body: input,
    schema: createdEventSchema,
  });
}

export function publishEvent(id: string) {
  return api.request(event(id), {
    method: 'PATCH',
    body: { status: 'published' },
    schema: z.undefined(),
  });
}

export function createShow(eventId: string, input: CreateShowInput) {
  return api.request(`${event(eventId)}/shows`, {
    method: 'POST',
    body: input,
    schema: createdShowSchema,
  });
}

export function checkInTicket(input: CheckInInput) {
  return api.request('/v1/tickets/check-in', {
    method: 'POST',
    body: input,
    schema: checkInResultSchema,
  });
}
