import type { CheckInResult } from '@reservex/shared';
import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ErrorState } from '@/components/ErrorState';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { TextField } from '@/features/auth/components/TextField';
import { ApiError } from '@/lib/api-client';
import { formatShowTime } from '@/lib/format';
import { checkInTicket } from '../api';
import { QrScanner } from '../components/QrScanner';
import { useSales } from '../hooks';
import { usePageTitle } from '@/lib/usePageTitle';

/** After "Scan next", the ticket just handled may still be in front of the camera. */
const SAME_CODE_PAUSE_MS = 3_000;

function refusal(error: Error): string {
  if (!(error instanceof ApiError)) return error.message;
  const { usedAt, startsAt } = error.details;
  if (typeof usedAt === 'string') return `${error.message} (${formatShowTime(usedAt)}).`;
  if (typeof startsAt === 'string') return `${error.message}: ${formatShowTime(startsAt)}.`;
  return error.message;
}

function Result({ data, error }: { data: CheckInResult | undefined; error: Error | null }) {
  return data ? (
    <div className="rounded-xl border-2 border-green-700 bg-green-50 p-4 text-green-900">
      <p className="text-2xl font-bold">Admit</p>
      <p>
        {data.sectionName} · Seat {data.rowLabel}
        {data.seatNumber}
      </p>
    </div>
  ) : (
    <div className="rounded-xl border-2 border-red-700 bg-red-50 p-4 text-red-900">
      <p className="text-2xl font-bold">Do not admit</p>
      <p>{error && refusal(error)}</p>
    </div>
  );
}

export function CheckInPage() {
  const { id = '' } = useParams();
  // The organizer's read of a show: it is a 404 for anyone else's.
  const show = useSales(id);
  usePageTitle(show.data ? `Check in: ${show.data.event.title}` : 'Check in');
  const checkIn = useMutation({
    mutationFn: (qrToken: string) => checkInTicket({ showId: id, qrToken }),
  });
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [code, setCode] = useState('');
  // Refs, not state: the camera reports faster than React renders.
  const isBusy = useRef(false);
  const last = useRef({ code: '', readyAt: 0 });

  function submit(qrToken: string) {
    if (isBusy.current) return;
    isBusy.current = true;
    last.current.code = qrToken;
    checkIn.mutate(qrToken);
  }

  function scanned(qrToken: string) {
    if (qrToken === last.current.code && Date.now() < last.current.readyAt) return;
    submit(qrToken);
  }

  function next() {
    isBusy.current = false;
    last.current.readyAt = Date.now() + SAME_CODE_PAUSE_MS;
    checkIn.reset();
    setCode('');
  }

  const data = show.data;
  if (show.isPending) {
    return (
      <div role="status" aria-label="Loading show">
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (!data) {
    const isMissing = show.error instanceof ApiError && [400, 404].includes(show.error.status);
    return isMissing ? (
      <h1 className="text-2xl font-semibold">Show not found</h1>
    ) : (
      <ErrorState message={show.error.message} onRetry={() => void show.refetch()} />
    );
  }

  return (
    <section className="mx-auto max-w-md space-y-4">
      <Link
        to={`/organizer/events/${data.event.id}`}
        className="inline-flex min-h-11 items-center text-sm underline"
      >
        Back to event
      </Link>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Check in: {data.event.title}</h1>
        <p className="text-muted-foreground">
          {formatShowTime(data.startsAt)} · {data.venueName}
        </p>
      </header>

      <div role="status" className="space-y-3">
        {checkIn.isPending && <p>Checking the ticket...</p>}
        {(checkIn.isSuccess || checkIn.isError) && (
          <>
            <Result data={checkIn.data} error={checkIn.error} />
            <Button className="h-11 w-full" onClick={next}>
              Scan next ticket
            </Button>
          </>
        )}
      </div>

      {isCameraOn && <QrScanner onScan={scanned} />}
      <Button
        variant="outline"
        className="h-11 w-full"
        onClick={() => {
          setIsCameraOn((on) => !on);
        }}
      >
        {isCameraOn ? 'Stop camera' : 'Start camera'}
      </Button>

      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!code.trim()) return;
          isBusy.current = false;
          submit(code.trim());
        }}
      >
        <TextField
          label="Or enter the ticket code"
          name="code"
          autoComplete="off"
          value={code}
          onChange={(event) => {
            setCode(event.target.value);
          }}
        />
        <Button type="submit" className="h-11 w-full" disabled={checkIn.isPending}>
          Check in
        </Button>
      </form>
    </section>
  );
}
