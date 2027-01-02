import type { EventDetail } from '@reservex/shared';
import { Link } from 'react-router';
import { buttonVariants } from '@/components/ui/button';
import { formatPaise, formatShowTime } from '@/lib/format';
import { cn } from '@/lib/utils';

type Show = EventDetail['shows'][number];

function availability(show: Show): string {
  if (show.status === 'cancelled') return 'Cancelled';
  if (new Date(show.salesOpenAt) > new Date()) {
    return `Booking opens ${formatShowTime(show.salesOpenAt)}`;
  }
  return show.status === 'sold_out' ? 'Sold out' : 'On sale';
}

export function ShowList({ shows }: { shows: Show[] }) {
  if (shows.length === 0) return <p>No upcoming shows for this event.</p>;

  return (
    <ul className="space-y-3">
      {shows.map((show) => (
        <li key={show.id} className="space-y-1 rounded-xl border p-4">
          <p className="font-medium">{formatShowTime(show.startsAt)}</p>
          <p className="text-sm text-muted-foreground">
            {show.venue.name}, {show.venue.city}
          </p>
          <p className="text-sm">From {formatPaise(show.priceFromPaise)}</p>
          <p className="text-sm text-muted-foreground">{availability(show)}</p>
          {show.status !== 'cancelled' && (
            <Link
              to={`/shows/${show.id}`}
              // cn() lets the variant's border replace the base transparent one.
              className={cn(buttonVariants({ variant: 'outline' }), 'h-11')}
            >
              View seats
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}
