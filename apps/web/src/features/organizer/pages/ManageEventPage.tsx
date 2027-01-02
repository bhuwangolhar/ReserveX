import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { ErrorState } from '@/components/ErrorState';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { ApiError } from '@/lib/api-client';
import { formatPaise, formatShowTime } from '@/lib/format';
import { publishEvent } from '../api';
import { useOwnerKey, useOwnEvent, useVenues } from '../hooks';
import { usePageTitle } from '@/lib/usePageTitle';

const action = 'inline-flex min-h-11 items-center underline';

export function ManageEventPage() {
  const { id = '' } = useParams();
  const event = useOwnEvent(id);
  usePageTitle(event.data?.title ?? 'Event');
  const venues = useVenues();
  const queryClient = useQueryClient();
  const owner = useOwnerKey();
  const publish = useMutation({
    mutationFn: () => publishEvent(id),
    onSuccess: async () => {
      toast.add({ title: 'Event published', type: 'success' });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: owner }),
        queryClient.invalidateQueries({ queryKey: ['events'] }),
      ]);
    },
    onError: (error) => {
      toast.add({ title: error.message, type: 'error' });
    },
  });
  const data = event.data;
  const isMissing = event.error instanceof ApiError && [400, 404].includes(event.error.status);
  const venueName = (venueId: string) =>
    venues.data?.items.find((venue) => venue.id === venueId)?.name ?? 'Venue';

  return (
    <section className="space-y-4">
      <Link to="/organizer" className={`${action} text-sm`}>
        Your events
      </Link>
      {event.isPending && (
        <div role="status" aria-label="Loading event">
          <Skeleton className="h-40 w-full" />
        </div>
      )}
      {isMissing && <h1 className="text-2xl font-semibold">Event not found</h1>}
      {event.isError && !isMissing && !data && (
        <ErrorState message={event.error.message} onRetry={() => void event.refetch()} />
      )}

      {data && (
        <>
          <header className="space-y-1">
            <h1 className="text-2xl font-semibold">{data.title}</h1>
            <p className="text-muted-foreground">
              {data.city} · <span className="capitalize">{data.status}</span>
            </p>
          </header>
          {data.status === 'draft' && (
            <Button
              className="h-11"
              disabled={publish.isPending}
              onClick={() => {
                publish.mutate();
              }}
            >
              Publish
            </Button>
          )}

          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Shows</h2>
            {data.status !== 'cancelled' && (
              <Link to={`/organizer/events/${id}/shows/new`} className={action}>
                Add show
              </Link>
            )}
          </div>
          {data.shows.length === 0 && (
            <p className="rounded-lg border p-4">No shows yet. Add one before publishing.</p>
          )}
          <ul className="space-y-3">
            {data.shows.map((show) => (
              <li key={show.id} className="space-y-1 rounded-xl border p-4">
                <p className="font-medium">{formatShowTime(show.startsAt)}</p>
                <p className="text-sm text-muted-foreground">
                  {venueName(show.venueId)} · {show.seatCount} seats · from{' '}
                  {formatPaise(Math.min(...show.prices.map((price) => price.pricePaise)))}
                </p>
                <div className="flex gap-6">
                  <Link to={`/organizer/shows/${show.id}/sales`} className={action}>
                    Sales
                  </Link>
                  <Link to={`/organizer/shows/${show.id}/check-in`} className={action}>
                    Check in
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
