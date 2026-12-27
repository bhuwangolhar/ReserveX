import { eventDetailSchema, eventListSchema } from '@reservex/shared';
import { api } from '@/lib/api';
import { toApiQuery, type EventFilters } from './filters';

export function fetchEvents(filters: EventFilters, cursor: string | null, signal: AbortSignal) {
  return api.request(`/v1/events${toApiQuery(filters, cursor)}`, {
    schema: eventListSchema,
    signal,
  });
}

export function fetchEvent(id: string, signal: AbortSignal) {
  return api.request(`/v1/events/${encodeURIComponent(id)}`, { schema: eventDetailSchema, signal });
}
