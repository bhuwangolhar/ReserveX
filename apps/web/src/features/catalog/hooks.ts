import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { fetchEvent, fetchEvents } from './api';
import type { EventFilters } from './filters';

export function useEvents(filters: EventFilters) {
  return useInfiniteQuery({
    queryKey: ['events', 'list', filters],
    queryFn: ({ pageParam, signal }) => fetchEvents(filters, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

export function useEvent(id: string) {
  return useQuery({
    queryKey: ['events', 'detail', id],
    queryFn: ({ signal }) => fetchEvent(id, signal),
  });
}
