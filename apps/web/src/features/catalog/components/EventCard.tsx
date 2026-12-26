import type { EventSummary } from '@reservex/shared';
import { Link } from 'react-router';
import { formatPaise, formatShowTime } from '@/lib/format';
import { Poster } from './Poster';

export function EventCard({ event }: { event: EventSummary }) {
  return (
    <Link
      to={`/events/${event.id}`}
      className="block h-full space-y-2 rounded-xl border p-3 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Poster url={event.posterUrl} />
      <h2 className="font-semibold">{event.title}</h2>
      <p className="text-sm text-muted-foreground capitalize">
        {event.category} · {event.city}
      </p>
      <p className="text-sm">{formatShowTime(event.nextShowAt)}</p>
      <p className="text-sm font-medium">From {formatPaise(event.priceFromPaise)}</p>
    </Link>
  );
}
