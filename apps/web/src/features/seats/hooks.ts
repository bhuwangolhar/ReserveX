import { useQuery } from '@tanstack/react-query';
import { ApiError } from '@/lib/api-client';
import { fetchSeatMap, fetchShow } from './api';

export const SEAT_POLL_MS = 5_000;

/** 400 is a malformed id in the address bar: for the visitor that is "not found" too. */
export const isMissing = (error: unknown) =>
  error instanceof ApiError && (error.status === 404 || error.status === 400);

export function useShow(showId: string) {
  return useQuery({
    queryKey: ['shows', showId, 'detail'],
    queryFn: ({ signal }) => fetchShow(showId, signal),
  });
}

/** Polls while the tab is visible. An unchanged map keeps its identity, so nothing re-renders. */
export function useSeatMap(showId: string) {
  return useQuery({
    queryKey: ['shows', showId, 'seats'],
    queryFn: ({ signal }) => fetchSeatMap(showId, signal),
    staleTime: 0,
    refetchInterval: (query) => (isMissing(query.state.error) ? false : SEAT_POLL_MS),
  });
}
