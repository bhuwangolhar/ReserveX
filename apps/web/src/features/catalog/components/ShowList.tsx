import type { EventDetail } from '@reservex/shared';
import { formatPaise, formatShowTime } from '@/lib/format';

type Show = EventDetail['shows'][number];

function availability(show: Show): string {
  if (show.status === 'cancelled') return 'Cancelled';
  if (new Date(show.salesOpenAt) > new Date()) {
    return `Booking opens ${formatShowTime(show.salesOpenAt)}`;
  }
  return 'Seat selection is coming soon';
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
        </li>
      ))}
    </ul>
  );
}
