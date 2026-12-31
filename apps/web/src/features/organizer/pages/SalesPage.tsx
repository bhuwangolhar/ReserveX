import { Link, useParams } from 'react-router';
import { ErrorState } from '@/components/ErrorState';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ApiError } from '@/lib/api-client';
import { formatPaise, formatShowTime } from '@/lib/format';
import { useSales } from '../hooks';
import { usePageTitle } from '@/lib/usePageTitle';

export function SalesPage() {
  const { id = '' } = useParams();
  const sales = useSales(id);
  const data = sales.data;
  usePageTitle(data ? `Sales: ${data.event.title}` : 'Sales');
  const isMissing = sales.error instanceof ApiError && [400, 404].includes(sales.error.status);

  return (
    <section className="space-y-4">
      {sales.isPending && (
        <div role="status" aria-label="Loading sales">
          <Skeleton className="h-64 w-full" />
        </div>
      )}
      {isMissing && <h1 className="text-2xl font-semibold">Show not found</h1>}
      {sales.isError && !isMissing && !data && (
        <ErrorState message={sales.error.message} onRetry={() => void sales.refetch()} />
      )}

      {data && (
        <>
          <Link
            to={`/organizer/events/${data.event.id}`}
            className="inline-flex min-h-11 items-center text-sm underline"
          >
            Back to event
          </Link>
          <header className="space-y-1">
            <h1 className="text-2xl font-semibold">Sales: {data.event.title}</h1>
            <p className="text-muted-foreground">
              {formatShowTime(data.startsAt)} · {data.venueName}
            </p>
          </header>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Revenue', formatPaise(data.totals.revenuePaise)],
              ['Sold', `${String(data.totals.sold)} of ${String(data.totals.seats)}`],
              ['Held now', String(data.totals.held)],
              ['Bookings', String(data.bookings)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border p-3">
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="text-xl font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Section</TableHead>
                <TableHead>Price</TableHead>
                <TableHead>Sold</TableHead>
                <TableHead>Free</TableHead>
                <TableHead>Revenue</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.sections.map((section) => (
                <TableRow key={section.id}>
                  <TableCell>{section.name}</TableCell>
                  <TableCell>{formatPaise(section.pricePaise)}</TableCell>
                  <TableCell>{section.sold}</TableCell>
                  <TableCell>{section.available}</TableCell>
                  <TableCell>{formatPaise(section.revenuePaise)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </section>
  );
}
