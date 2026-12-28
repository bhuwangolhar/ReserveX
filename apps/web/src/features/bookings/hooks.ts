import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useSession } from '@/features/auth/session';
import { fetchMyBookings, fetchTickets } from './api';

// Keys carry the user id: after a sign-out the next account must not see cached bookings.

export function useMyBookings() {
  const { user } = useSession();
  return useInfiniteQuery({
    queryKey: ['bookings', user?.id, 'list'],
    queryFn: ({ pageParam, signal }) => fetchMyBookings(pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

export function useTickets(bookingId: string) {
  const { user } = useSession();
  return useQuery({
    queryKey: ['bookings', user?.id, 'tickets', bookingId],
    queryFn: ({ signal }) => fetchTickets(bookingId, signal),
  });
}
