import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useSession } from '@/features/auth/session';
import { fetchOwnEvent, fetchOwnEvents, fetchSales, fetchVenues } from './api';

export const SALES_POLL_MS = 15_000;

/** Keys start with the user id, so one organizer never sees another's cached data. */
export function useOwnerKey() {
  return ['organizer', useSession().user?.id] as const;
}

export function useOwnEvents() {
  const owner = useOwnerKey();
  return useInfiniteQuery({
    queryKey: [...owner, 'events'],
    queryFn: ({ pageParam, signal }) => fetchOwnEvents(pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

export function useOwnEvent(id: string) {
  const owner = useOwnerKey();
  return useQuery({
    queryKey: [...owner, 'event', id],
    queryFn: ({ signal }) => fetchOwnEvent(id, signal),
  });
}

export function useVenues() {
  return useQuery({
    queryKey: ['venues'],
    queryFn: ({ signal }) => fetchVenues(signal),
    staleTime: 5 * 60_000,
  });
}

export function useSales(showId: string) {
  const owner = useOwnerKey();
  return useQuery({
    queryKey: [...owner, 'sales', showId],
    queryFn: ({ signal }) => fetchSales(showId, signal),
    staleTime: 0,
    refetchInterval: (query) => (query.state.error ? false : SALES_POLL_MS),
  });
}
