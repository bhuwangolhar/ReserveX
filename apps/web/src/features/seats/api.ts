import { seatMapSchema, showDetailSchema } from '@reservex/shared';
import { api } from '@/lib/api';

export function fetchShow(showId: string, signal: AbortSignal) {
  return api.request(`/v1/shows/${encodeURIComponent(showId)}`, {
    schema: showDetailSchema,
    signal,
  });
}

/*
 * No ETag code here: the response says "no-cache", so the browser stores it, sends If-None-Match
 * by itself and hands us the stored body when the server answers 304.
 */
export function fetchSeatMap(showId: string, signal: AbortSignal) {
  return api.request(`/v1/shows/${encodeURIComponent(showId)}/seats`, {
    schema: seatMapSchema,
    signal,
  });
}
