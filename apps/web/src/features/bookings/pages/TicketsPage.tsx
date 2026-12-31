import { Link, useParams } from 'react-router';
import { ErrorState } from '@/components/ErrorState';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api-client';
import { formatShowTime } from '@/lib/format';
import { QrCode } from '../components/QrCode';
import { useTickets } from '../hooks';
import { STATUS_LABELS } from '../status';
import { usePageTitle } from '@/lib/usePageTitle';

export function TicketsPage() {
  const { id = '' } = useParams();
  const booking = useTickets(id);
  const data = booking.data;
  usePageTitle(data ? `Tickets: ${data.show.eventTitle}` : 'Tickets');
  const isMissing = booking.error instanceof ApiError && [400, 404].includes(booking.error.status);

  return (
    <section className="space-y-4">
      <Link to="/bookings" className="inline-flex min-h-11 items-center text-sm underline">
        My bookings
      </Link>

      {booking.isPending && (
        <div role="status" aria-label="Loading tickets">
          <Skeleton className="h-80 w-full" />
        </div>
      )}

      {isMissing && <h1 className="text-2xl font-semibold">Booking not found</h1>}

      {booking.isError && !isMissing && !data && (
        <ErrorState message={booking.error.message} onRetry={() => void booking.refetch()} />
      )}

      {data && (
        <>
          <header className="space-y-1">
            <h1 className="text-2xl font-semibold">{data.show.eventTitle}</h1>
            <p className="text-muted-foreground">{formatShowTime(data.show.startsAt)}</p>
            <p className="text-muted-foreground">
              {data.show.venueName}, {data.show.venueAddress}
              {!data.show.venueAddress.includes(data.show.venueCity) && `, ${data.show.venueCity}`}
            </p>
          </header>

          {data.tickets.length === 0 ? (
            <p className="rounded-lg border p-4">
              No tickets for this booking. Status: {STATUS_LABELS[data.status]}.
            </p>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2">
              {data.tickets.map((ticket) => {
                const seat = `${ticket.rowLabel}${String(ticket.seatNumber)}`;
                return (
                  <li
                    key={ticket.id}
                    className="flex flex-col items-center gap-2 rounded-xl border p-4"
                  >
                    <h2 className="text-lg font-semibold">
                      {ticket.sectionName} · Seat {seat}
                    </h2>
                    {ticket.status === 'valid' ? (
                      <>
                        <QrCode value={ticket.qrToken} label={`QR code for seat ${seat}`} />
                        <details className="w-full text-center text-sm">
                          <summary className="min-h-11 cursor-pointer py-3">
                            Code for manual entry
                          </summary>
                          <code className="break-all">{ticket.qrToken}</code>
                        </details>
                      </>
                    ) : (
                      <p className="text-sm font-medium">
                        {ticket.status === 'used' ? 'Already used' : 'No longer valid'}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
