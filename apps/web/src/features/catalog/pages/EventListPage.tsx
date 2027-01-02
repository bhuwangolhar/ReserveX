import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { ErrorState } from '@/components/ErrorState';
import { WakingNotice } from '@/components/WakingNotice';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useIsWaking } from '@/lib/useIsWaking';
import { EventCard } from '../components/EventCard';
import { EventFiltersForm } from '../components/EventFiltersForm';
import { parseFilters } from '../filters';
import { useEvents } from '../hooks';
import { usePageTitle } from '@/lib/usePageTitle';

const grid = 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3';

export function EventListPage() {
  usePageTitle('Upcoming events');
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => parseFilters(params), [params]);
  const events = useEvents(filters);
  const isWaking = useIsWaking({ active: events.isFetching, failureCount: events.failureCount });
  const items = events.data?.pages.flatMap((page) => page.items);
  const hasFilters = Object.keys(filters).length > 0;

  return (
    <section className="space-y-5">
      <h1 className="text-2xl font-semibold">Upcoming events</h1>
      <EventFiltersForm filters={filters} onApply={setParams} />
      {hasFilters && (
        <Button
          variant="link"
          className="h-11 px-0"
          onClick={() => {
            setParams({});
          }}
        >
          Clear filters
        </Button>
      )}

      {isWaking && <WakingNotice />}

      {events.isPending && (
        <div role="status" aria-label="Loading events" className={grid}>
          {[0, 1, 2].map((key) => (
            <div key={key} className="space-y-2 rounded-xl border p-3">
              <Skeleton className="aspect-video w-full" />
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          ))}
        </div>
      )}

      {events.isError && !items && (
        <ErrorState message={events.error.message} onRetry={() => void events.refetch()} />
      )}

      {items?.length === 0 && (
        <p className="rounded-lg border p-4">
          {hasFilters ? 'No events match these filters.' : 'No upcoming events yet.'}
        </p>
      )}

      {items && items.length > 0 && (
        <ul className={grid}>
          {items.map((event) => (
            <li key={event.id}>
              <EventCard event={event} />
            </li>
          ))}
        </ul>
      )}

      {events.isFetchNextPageError && (
        <p role="alert" className="text-destructive">
          Could not load more events.
        </p>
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
