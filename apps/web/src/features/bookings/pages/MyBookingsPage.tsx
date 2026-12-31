import { Link } from 'react-router';
import { ErrorState } from '@/components/ErrorState';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatPaise, formatShowTime } from '@/lib/format';
import { CancelBooking } from '../components/CancelBooking';
import { useMyBookings } from '../hooks';
import { REFUND_LABELS, STATUS_LABELS } from '../status';
import { usePageTitle } from '@/lib/usePageTitle';

export function MyBookingsPage() {
  usePageTitle('My bookings');
  const bookings = useMyBookings();
  const items = bookings.data?.pages.flatMap((page) => page.items);

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">My bookings</h1>

      {bookings.isPending && (
        <div role="status" aria-label="Loading bookings" className="space-y-3">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      )}

      {bookings.isError && !items && (
        <ErrorState message={bookings.error.message} onRetry={() => void bookings.refetch()} />
      )}

      {items?.length === 0 && (
        <p className="rounded-lg border p-4">
          No bookings yet.{' '}
          <Link to="/" className="underline">
            Browse events
          </Link>
        </p>
      )}

      {items && items.length > 0 && (
        <ul className="space-y-3">
          {items.map((booking) => (
            <li key={booking.id} className="space-y-1 rounded-xl border p-4">
              <h2 className="font-semibold">{booking.show.eventTitle}</h2>
              <p className="text-sm text-muted-foreground">
                {formatShowTime(booking.show.startsAt)} · {booking.show.venueName},{' '}
                {booking.show.venueCity}
              </p>
              <p className="text-sm">
                Seats {booking.seats.join(', ')} · {formatPaise(booking.totalPaise)}
              </p>
              <p className="text-sm font-medium">{STATUS_LABELS[booking.status]}</p>
              {booking.refundStatus && (
                <p className="text-sm">{REFUND_LABELS[booking.refundStatus]}</p>
              )}
              {booking.status === 'pending_payment' && (
                <Link
                  to={`/bookings/${booking.id}`}
                  className="inline-flex min-h-11 items-center underline"
                >
                  Continue
                </Link>
              )}
              {booking.status === 'confirmed' && (
                <Link
                  to={`/bookings/${booking.id}/tickets`}
                  className="inline-flex min-h-11 items-center underline"
                >
                  View tickets
                </Link>
              )}
              {booking.canCancel && (
                <div>
                  <CancelBooking booking={booking} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {bookings.isFetchNextPageError && (
        <p role="alert" className="text-destructive">
          Could not load more bookings.
        </p>
      )}

      {bookings.hasNextPage && (
        <Button
          variant="outline"
          className="h-11 w-full sm:w-auto"
          disabled={bookings.isFetchingNextPage}
          onClick={() => void bookings.fetchNextPage()}
        >
          {bookings.isFetchingNextPage ? 'Loading...' : 'Load more'}
        </Button>
      )}
    </section>
  );
}
