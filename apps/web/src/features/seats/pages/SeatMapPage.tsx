import { MAX_SEATS_PER_HOLD, SEAT_AVAILABLE, type SeatMap } from '@reservex/shared';
import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ErrorState } from '@/components/ErrorState';
import { WakingNotice } from '@/components/WakingNotice';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { useSession } from '@/features/auth/session';
import { formatShowTime } from '@/lib/format';
import { useIsWaking } from '@/lib/useIsWaking';
import { HoldExpiredDialog } from '../components/HoldExpiredDialog';
import { HoldPanel } from '../components/HoldPanel';
import { SeatGrid } from '../components/SeatGrid';
import { SeatLegend } from '../components/SeatLegend';
import { SelectionBar } from '../components/SelectionBar';
import { isMissing, useSeatMap, useShow } from '../hooks';
import { useHold } from '../useHold';
import { usePageTitle } from '@/lib/usePageTitle';

const NONE: ReadonlySet<string> = new Set();

/** Seat choosing and the hold, for one show. */
function SeatPicker({ map, canBook }: { map: SeatMap; canBook: boolean }) {
  const { status, user } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [picked, setPicked] = useState(NONE);
  const unpick = useCallback((seatIds: string[]) => {
    setPicked((current) => new Set([...current].filter((id) => !seatIds.includes(id))));
  }, []);
  const hold = useHold(map.showId, { onUnavailable: unpick });
  const isStaff = status === 'authenticated' && user?.role !== 'customer';
  const isChoosing = canBook && !isStaff && !hold.active && !hold.isCreating;

  // Someone else may take a seat while it is only picked. Not while our own request is out.
  useEffect(() => {
    if (hold.active || hold.isCreating) return;
    const lost = map.seats
      .filter(([id, , , , , , state]) => picked.has(id) && state !== SEAT_AVAILABLE)
      .map(([id]) => id);
    if (lost.length === 0) return;
    unpick(lost);
    toast.add({ title: 'A seat you picked was just taken', type: 'error' });
  }, [map, picked, unpick, hold.active, hold.isCreating]);

  const toggle = useCallback(
    (seatId: string) => {
      if (picked.has(seatId)) {
        unpick([seatId]);
      } else if (picked.size >= MAX_SEATS_PER_HOLD) {
        toast.add({
          title: `Choose at most ${String(MAX_SEATS_PER_HOLD)} seats`,
          type: 'warning',
        });
      } else {
        setPicked(new Set([...picked, seatId]));
      }
    },
    [picked, unpick],
  );

  function onHold() {
    if (status !== 'authenticated') {
      void navigate('/login', { state: { from: location.pathname } });
      return;
    }
    hold.create([...picked], {
      onSuccess: () => {
        setPicked(NONE);
      },
    });
  }

  const chosen = hold.active ? new Set(hold.active.hold.seats.map((seat) => seat.seatId)) : picked;

  return (
    <>
      <SeatLegend map={map} />
      <SeatGrid map={map} chosen={chosen} onToggle={isChoosing ? toggle : undefined} />
      {canBook && (
        // Stays in reach on a phone while the page scrolls.
        <div data-bottom-bar className="sticky bottom-0 -mx-4 border-t bg-background px-4 py-3">
          {isStaff ? (
            <p className="text-sm">Sign in with a customer account to book seats.</p>
          ) : hold.active ? (
            <HoldPanel
              active={hold.active}
              onRelease={hold.release}
              onCheckout={() => {
                const { id } = hold.active!.hold;
                hold.keepForCheckout();
                void navigate(`/checkout/${id}`);
              }}
              isReleasing={hold.isReleasing}
            />
          ) : (
            <SelectionBar
              map={map}
              picked={picked}
              onHold={onHold}
              onClear={() => {
                setPicked(NONE);
              }}
              disabled={status === 'restoring'}
              isHolding={hold.isCreating}
            />
          )}
        </div>
      )}
      <HoldExpiredDialog open={hold.expired} onClose={hold.dismissExpired} />
    </>
  );
}

export function SeatMapPage() {
  const { id = '' } = useParams();
  const show = useShow(id);
  const seats = useSeatMap(id);
  usePageTitle(show.data ? `Seats: ${show.data.event.title}` : 'Seats');
  // A slow background poll is not worth a banner; a failing one is.
  const isWaking = useIsWaking({
    active: seats.isFetching && (!seats.data || seats.failureCount > 0),
    failureCount: seats.failureCount,
  });

  if (isMissing(seats.error)) {
    return (
      <section className="space-y-2">
        <h1 className="text-2xl font-semibold">Show not found</h1>
        <p>It may have started already, or the link is wrong.</p>
        <Link to="/" className="inline-flex min-h-11 items-center underline">
          Browse events
        </Link>
      </section>
    );
  }

  const data = seats.data;
  const opensLater = show.data && new Date(show.data.salesOpenAt) > new Date();

  return (
    <section className="space-y-4">
      {show.data && (
        <Link
          to={`/events/${show.data.event.id}`}
          className="inline-flex min-h-11 items-center text-sm underline"
        >
          Back to event
        </Link>
      )}
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">{show.data?.event.title ?? 'Seat map'}</h1>
        {show.data && (
          <p className="text-muted-foreground">
            {formatShowTime(show.data.startsAt)} · {show.data.venue.name}, {show.data.venue.city}
          </p>
        )}
      </header>
      <p className="text-sm">
        {opensLater
          ? `Booking opens ${formatShowTime(show.data.salesOpenAt)}.`
          : 'Availability updates every few seconds.'}
      </p>

      {isWaking && <WakingNotice />}

      {seats.isPending && (
        <div role="status" aria-label="Loading seats">
          <Skeleton className="h-96 w-full" />
        </div>
      )}

      {seats.isError && !data && (
        <ErrorState message={seats.error.message} onRetry={() => void seats.refetch()} />
      )}

      {seats.isError && data && (
        <p role="alert" className="text-sm text-destructive">
          Live updates are paused. The map may be out of date.
        </p>
      )}

      {data && data.seats.length === 0 && <p>This show has no seats on sale.</p>}

      {data && data.seats.length > 0 && (
        // A new show starts with nothing picked or held.
        <SeatPicker key={data.showId} map={data} canBook={!opensLater} />
      )}
    </section>
  );
}
