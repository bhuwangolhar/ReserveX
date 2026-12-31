import type { Booking } from '@reservex/shared';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router';
import { ErrorState } from '@/components/ErrorState';
import { Skeleton } from '@/components/ui/skeleton';
import { useSession } from '@/features/auth/session';
import { ApiError } from '@/lib/api-client';
import { formatPaise } from '@/lib/format';
import { fetchBooking } from '../api';
import { usePageTitle } from '@/lib/usePageTitle';

const FAST_POLLS = 30;
export const FAST_POLL_MS = 2_000;
const SLOW_POLL_MS = 10_000;

const action = 'inline-flex min-h-11 items-center underline';

function describe(booking: Booking, hasPaid: boolean): { title: string; detail: string } {
  switch (booking.status) {
    case 'confirmed':
      return { title: 'Booking confirmed', detail: 'Your tickets are ready.' };
    case 'pending_payment':
      return hasPaid
        ? { title: 'Confirming your payment', detail: 'This page updates by itself.' }
        : { title: 'Awaiting payment', detail: 'No payment has reached us yet.' };
    case 'failed':
      return booking.payment
        ? {
            title: 'Booking failed',
            detail: 'We could not book the seats with this payment. It is being refunded.',
          }
        : { title: 'Booking failed', detail: 'The payment could not be started.' };
    case 'cancelled':
      return {
        title: 'Booking cancelled',
        detail: 'Any payment for it is refunded automatically.',
      };
    case 'expired':
      return {
        title: 'Booking expired',
        detail: 'If money left your account, it will be confirmed or refunded.',
      };
    case 'refunded':
      return { title: 'Payment refunded', detail: 'The money is on its way back to you.' };
  }
}

export function BookingStatusPage() {
  const { id = '' } = useParams();
  const { user } = useSession();
  const hasPaid = (useLocation().state as { paid?: boolean } | null)?.paid === true;
  const query = useQuery({
    queryKey: ['bookings', user?.id, 'one', id],
    queryFn: ({ signal }) => fetchBooking(id, signal),
    staleTime: 0,
    // The webhook may win or lose the race with the browser, so ask until it is settled.
    refetchInterval: ({ state }) => {
      if (state.data && state.data.status !== 'pending_payment') return false;
      if (state.error instanceof ApiError && state.error.status < 500 && !state.data) return false;
      return state.dataUpdateCount < FAST_POLLS ? FAST_POLL_MS : SLOW_POLL_MS;
    },
  });
  const booking = query.data;
  const isMissing = query.error instanceof ApiError && [400, 404].includes(query.error.status);
  const text = booking && describe(booking, hasPaid);
  usePageTitle(text?.title ?? 'Booking');
  const canPay =
    booking?.status === 'pending_payment' &&
    !hasPaid &&
    Date.parse(booking.expiresAt) > Date.parse(booking.serverTime);

  return (
    <section className="mx-auto max-w-md space-y-4">
      {query.isPending && (
        <div role="status" aria-label="Loading your booking">
          <Skeleton className="h-32 w-full" />
        </div>
      )}
      {isMissing && <h1 className="text-2xl font-semibold">Booking not found</h1>}
      {query.isError && !isMissing && !booking && (
        <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />
      )}

      {booking && text && (
        <div role="status" className="space-y-2 rounded-xl border p-4">
          <h1 className="text-2xl font-semibold">{text.title}</h1>
          <p>{text.detail}</p>
          <p className="text-sm text-muted-foreground">
            Seats{' '}
            {booking.seats.map((seat) => `${seat.rowLabel}${String(seat.seatNumber)}`).join(', ')} ·{' '}
            {formatPaise(booking.totalPaise)}
          </p>
        </div>
      )}

      <div className="flex flex-wrap gap-x-6">
        {booking?.status === 'confirmed' && (
          <Link to={`/bookings/${booking.id}/tickets`} className={action}>
            View tickets
          </Link>
        )}
        {canPay && (
          <Link to={`/checkout/${booking.holdId}`} className={action}>
            Pay now
          </Link>
        )}
        {booking && ['failed', 'expired', 'cancelled'].includes(booking.status) && (
          <Link to={`/shows/${booking.showId}`} className={action}>
            Choose seats again
          </Link>
        )}
        <Link to="/bookings" className={action}>
          My bookings
        </Link>
      </div>
    </section>
  );
}
