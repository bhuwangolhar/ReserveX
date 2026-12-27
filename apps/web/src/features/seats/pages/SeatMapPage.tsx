import { Link, useParams } from 'react-router';
import { ErrorState } from '@/components/ErrorState';
import { WakingNotice } from '@/components/WakingNotice';
import { Skeleton } from '@/components/ui/skeleton';
import { formatShowTime } from '@/lib/format';
import { useIsWaking } from '@/lib/useIsWaking';
import { SeatGrid } from '../components/SeatGrid';
import { SeatLegend } from '../components/SeatLegend';
import { isMissing, useSeatMap, useShow } from '../hooks';

export function SeatMapPage() {
  const { id = '' } = useParams();
  const show = useShow(id);
  const seats = useSeatMap(id);
  // A slow background poll is not worth a banner; a failing one is.
  const isWaking = useIsWaking({
    active: seats.isFetching && (!seats.data || seats.failureCount > 0),
    failureCount: seats.failureCount,
  });

  if (isMissing(seats.error)) {
    return (
      <section className="space-y-2">
        <h1 className="text-2xl font-semibold">Show not found</h1>
        <p>It may have started already, or the link is wrong.</p>
        <Link to="/" className="inline-flex min-h-11 items-center underline">
          Browse events
        </Link>
      </section>
    );
  }

  const data = seats.data;
  const opensLater = show.data && new Date(show.data.salesOpenAt) > new Date();

  return (
    <section className="space-y-4">
      {show.data && (
        <Link
          to={`/events/${show.data.event.id}`}
          className="inline-flex min-h-11 items-center text-sm underline"
        >
          Back to event
        </Link>
      )}
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">{show.data?.event.title ?? 'Seat map'}</h1>
        {show.data && (
          <p className="text-muted-foreground">
            {formatShowTime(show.data.startsAt)} · {show.data.venue.name}, {show.data.venue.city}
          </p>
        )}
      </header>
      <p className="text-sm">
        {opensLater
          ? `Booking opens ${formatShowTime(show.data.salesOpenAt)}.`
          : 'Availability updates every few seconds. Choosing seats is coming soon.'}
      </p>

      {isWaking && <WakingNotice />}

      {seats.isPending && (
        <div role="status" aria-label="Loading seats">
          <Skeleton className="h-96 w-full" />
        </div>
      )}

      {seats.isError && !data && (
        <ErrorState message={seats.error.message} onRetry={() => void seats.refetch()} />
      )}

      {seats.isError && data && (
        <p role="alert" className="text-sm text-destructive">
          Live updates are paused. The map may be out of date.
        </p>
      )}

      {data && data.seats.length === 0 && <p>This show has no seats on sale.</p>}

      {data && data.seats.length > 0 && (
        <>
          <SeatLegend map={data} />
          <SeatGrid map={data} />
        </>
      )}
    </section>
  );
}
