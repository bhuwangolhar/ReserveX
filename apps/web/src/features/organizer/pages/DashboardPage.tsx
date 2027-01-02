import { Link } from 'react-router';
import { ErrorState } from '@/components/ErrorState';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useOwnEvents } from '../hooks';
import { usePageTitle } from '@/lib/usePageTitle';

export function DashboardPage() {
  usePageTitle('Your events');
  const events = useOwnEvents();
  const items = events.data?.pages.flatMap((page) => page.items);

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Your events</h1>
        <Link to="/organizer/events/new" className="inline-flex min-h-11 items-center underline">
          New event
        </Link>
      </div>

      {events.isPending && (
        <div role="status" aria-label="Loading events">
          <Skeleton className="h-28 w-full" />
        </div>
      )}
      {events.isError && !items && (
        <ErrorState message={events.error.message} onRetry={() => void events.refetch()} />
      )}
      {items?.length === 0 && <p className="rounded-lg border p-4">No events yet.</p>}

      {items && items.length > 0 && (
        <ul className="space-y-3">
          {items.map((event) => (
            <li key={event.id}>
              <Link to={`/organizer/events/${event.id}`} className="block rounded-xl border p-4">
                <span className="block font-semibold">{event.title}</span>
                <span className="block text-sm text-muted-foreground">
                  {event.city} · <span className="capitalize">{event.status}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {events.hasNextPage && (
        <Button
          variant="outline"
          className="h-11 w-full sm:w-auto"
          disabled={events.isFetchingNextPage}
          onClick={() => void events.fetchNextPage()}
        >
          {events.isFetchingNextPage ? 'Loading...' : 'Load more'}
        </Button>
      )}
    </section>
  );
}
