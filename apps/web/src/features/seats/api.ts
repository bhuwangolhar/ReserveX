import {
  holdSchema,
  IDEMPOTENCY_KEY_HEADER,
  seatMapSchema,
  showDetailSchema,
} from '@reservex/shared';
import { z } from 'zod';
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

export function createHold(showId: string, seatIds: string[], idempotencyKey: string) {
  return api.request(`/v1/shows/${encodeURIComponent(showId)}/holds`, {
    method: 'POST',
    body: { seatIds },
    headers: { [IDEMPOTENCY_KEY_HEADER]: idempotencyKey },
    schema: holdSchema,
  });
}

export function fetchHold(holdId: string) {
  return api.request(`/v1/holds/${encodeURIComponent(holdId)}`, { schema: holdSchema });
}

export function releaseHold(holdId: string) {
  return api.request(`/v1/holds/${encodeURIComponent(holdId)}`, {
    method: 'DELETE',
    schema: z.undefined(),
    keepalive: true,
  });
}
