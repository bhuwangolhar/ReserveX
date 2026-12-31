import { Link, useParams } from 'react-router';
import { ErrorState } from '@/components/ErrorState';
import { WakingNotice } from '@/components/WakingNotice';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api-client';
import { useIsWaking } from '@/lib/useIsWaking';
import { Poster } from '../components/Poster';
import { ShowList } from '../components/ShowList';
import { useEvent } from '../hooks';
import { usePageTitle } from '@/lib/usePageTitle';

// 400 is a malformed id in the address bar: for the visitor that is "not found" too.
const isMissing = (error: unknown) =>
  error instanceof ApiError && (error.status === 404 || error.status === 400);

export function EventDetailPage() {
  const { id = '' } = useParams();
  const event = useEvent(id);
  usePageTitle(event.data?.title ?? 'Event');
  const isWaking = useIsWaking({ active: event.isFetching, failureCount: event.failureCount });

  return (
    <article className="space-y-5">
      <Link to="/" className="inline-flex min-h-11 items-center text-sm underline">
        Back to events
      </Link>

      {isWaking && <WakingNotice />}

      {event.isPending && (
        <div role="status" aria-label="Loading event" className="space-y-3">
          <Skeleton className="aspect-video w-full max-w-2xl" />
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-24 w-full" />
        </div>
      )}

      {event.isError &&
        !event.data &&
        (isMissing(event.error) ? (
          <h1 className="text-2xl font-semibold">Event not found</h1>
        ) : (
          <ErrorState message={event.error.message} onRetry={() => void event.refetch()} />
        ))}

      {event.data && (
        <>
          <Poster url={event.data.posterUrl} className="max-w-2xl" />
          <header className="space-y-1">
            <h1 className="text-2xl font-semibold">{event.data.title}</h1>
            <p className="text-muted-foreground capitalize">
              {event.data.category} · {event.data.city}
            </p>
          </header>
          <p className="max-w-prose whitespace-pre-line">{event.data.description}</p>
          <section aria-labelledby="shows-heading" className="space-y-3">
            <h2 id="shows-heading" className="text-xl font-semibold">
              Shows
            </h2>
            <ShowList shows={event.data.shows} />
          </section>
        </>
      )}
    </article>
  );
}
