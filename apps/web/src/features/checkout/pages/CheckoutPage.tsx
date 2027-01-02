import type { Booking, Hold, VerifyPaymentInput } from '@reservex/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ErrorState } from '@/components/ErrorState';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { useSession } from '@/features/auth/session';
import { fetchHold, releaseHold } from '@/features/seats/api';
import { Countdown } from '@/features/seats/components/Countdown';
import { ApiError } from '@/lib/api-client';
import { formatPaise } from '@/lib/format';
import { newIdempotencyKey } from '@/lib/idempotency-key';
import { createBooking, verifyPayment } from '../api';
import { FakeCheckoutDialog } from '../components/FakeCheckoutDialog';
import { payWithRazorpay } from '../razorpay';
import { useFakeCheckout } from '../useFakeCheckout';
import { usePageTitle } from '@/lib/usePageTitle';

const VERIFY_ATTEMPTS = 3;

/**
 * Tries a few times. Whatever happens, the status page is next: the webhook and the reconcile job
 * confirm a payment this browser could not report.
 */
async function report(bookingId: string, payment: VerifyPaymentInput): Promise<void> {
  for (let attempt = 1; attempt <= VERIFY_ATTEMPTS; attempt++) {
    try {
      await verifyPayment(bookingId, payment);
      return;
    } catch (error) {
      const isFinal = error instanceof ApiError && error.status >= 400 && error.status < 500;
      if (isFinal || attempt === VERIFY_ATTEMPTS) return;
      await new Promise((resolve) => setTimeout(resolve, attempt * 1_000));
    }
  }
}

/** The hold with its end on this device's clock, worked out from the server's two times. */
async function loadHold(holdId: string) {
  const sentAt = Date.now();
  const hold = await fetchHold(holdId);
  return { hold, deadline: sentAt + Date.parse(hold.expiresAt) - Date.parse(hold.serverTime) };
}

function Payment({ hold, deadline }: { hold: Hold; deadline: number }) {
  const { user } = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fake = useFakeCheckout();
  const [isOver, setIsOver] = useState(() => Date.now() >= deadline);
  const [notice, setNotice] = useState<string>();

  useEffect(() => {
    const timer = setTimeout(
      () => {
        setIsOver(true);
      },
      Math.max(0, deadline - Date.now()),
    );
    return () => {
      clearTimeout(timer);
    };
  }, [deadline]);

  const toStatus = (bookingId: string, paid: boolean) =>
    // Replaces this page: going back must not offer to pay again.
    navigate(`/bookings/${bookingId}`, { replace: true, state: { paid } });

  async function openCheckout(booking: Booking) {
    const payment = booking.payment!;
    if (payment.provider === 'fake') return fake.pay(booking.id);
    return payWithRazorpay({
      key: payment.keyId!,
      order_id: payment.orderId,
      amount: payment.amountPaise,
      currency: payment.currency,
      name: 'ReserveX',
      description: `${String(booking.seats.length)} seat(s)`,
      timeout: Math.max(1, Math.floor((deadline - Date.now()) / 1000)),
      prefill: { name: user?.fullName, email: user?.email },
    });
  }

  const pay = useMutation({
    mutationFn: async () => {
      setNotice(undefined);
      // The same booking and order come back for the same hold, so pressing again is safe.
      const booking = await createBooking(hold.id, newIdempotencyKey());
      if (booking.status !== 'pending_payment' || !booking.payment) {
        return { bookingId: booking.id, paid: false, result: undefined };
      }
      const result = await openCheckout(booking);
      if (result.kind === 'paid') await report(booking.id, result.payment);
      return { bookingId: booking.id, paid: result.kind === 'paid', result };
    },
    onSuccess: async ({ bookingId, paid, result }) => {
      if (result?.kind === 'dismissed') {
        const reason = result.failure ? `${result.failure} ` : '';
        setNotice(`${reason}Payment not completed. Your seats stay held until the timer ends.`);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ['bookings'] });
      await toStatus(bookingId, paid);
    },
    onError: (error) => {
      toast.add({ title: error.message, type: 'error' });
    },
  });

  const release = useMutation({
    mutationFn: () => releaseHold(hold.id),
    onSuccess: () => navigate(`/shows/${hold.showId}`, { replace: true }),
    onError: (error) => {
      toast.add({ title: error.message, type: 'error' });
    },
  });

  return (
    <>
      <ul className="divide-y rounded-xl border">
        {hold.seats.map((seat) => (
          <li key={seat.seatId} className="flex justify-between gap-3 px-4 py-3">
            <span>
              {seat.sectionName} · {seat.rowLabel}
              {seat.seatNumber}
            </span>
            <span>{formatPaise(seat.pricePaise)}</span>
          </li>
        ))}
        <li className="flex justify-between gap-3 px-4 py-3 font-semibold">
          <span>Total</span>
          <span>{formatPaise(hold.totalPaise)}</span>
        </li>
      </ul>

      {isOver ? (
        <p role="alert" className="rounded-lg border p-4">
          Your hold has ended.{' '}
          <Link to={`/shows/${hold.showId}`} className="underline">
            Choose seats again
          </Link>
        </p>
      ) : (
        <p>
          Held for you: <Countdown deadline={deadline} />
        </p>
      )}

      {notice && (
        <p role="alert" className="rounded-lg border p-4 text-sm">
          {notice}
        </p>
      )}

      <Button
        className="h-12 w-full text-base"
        disabled={isOver || pay.isPending || release.isPending}
        onClick={() => {
          pay.mutate();
        }}
      >
        {pay.isPending ? 'Processing...' : `Pay ${formatPaise(hold.totalPaise)}`}
      </Button>
      {!isOver && (
        <Button
          variant="outline"
          className="h-11 w-full"
          disabled={pay.isPending || release.isPending}
          onClick={() => {
            release.mutate();
          }}
        >
          Release seats and choose again
        </Button>
      )}
      <p className="text-sm text-muted-foreground">Test mode: no real money is charged.</p>

      <FakeCheckoutDialog open={fake.isOpen} amountPaise={hold.totalPaise} onAnswer={fake.answer} />
    </>
  );
}

export function CheckoutPage() {
  usePageTitle('Checkout');
  const { holdId = '' } = useParams();
  const { user } = useSession();
  const held = useQuery({
    queryKey: ['checkout', user?.id, holdId],
    queryFn: () => loadHold(holdId),
    // A countdown from a cached answer would be wrong.
    gcTime: 0,
    staleTime: Infinity,
  });
  const data = held.data;
  const isMissing = held.error instanceof ApiError && [400, 404].includes(held.error.status);

  return (
    <section className="mx-auto max-w-md space-y-4">
      <h1 className="text-2xl font-semibold">Checkout</h1>

      {held.isPending && (
        <div role="status" aria-label="Loading your seats">
          <Skeleton className="h-48 w-full" />
        </div>
      )}

      {isMissing && (
        <p>
          This hold was not found.{' '}
          <Link to="/" className="underline">
            Browse events
          </Link>
        </p>
      )}
      {held.isError && !isMissing && !data && (
        <ErrorState message={held.error.message} onRetry={() => void held.refetch()} />
      )}

      {data && data.hold.status === 'active' && <Payment {...data} />}

      {data?.hold.status === 'converted' && (
        <p className="rounded-lg border p-4">
          These seats are already paid for.{' '}
          <Link to="/bookings" className="underline">
            See my bookings
          </Link>
        </p>
      )}

      {data && (data.hold.status === 'released' || data.hold.status === 'expired') && (
        <p className="rounded-lg border p-4">
          Your hold has ended.{' '}
          <Link to={`/shows/${data.hold.showId}`} className="underline">
            Choose seats again
          </Link>
        </p>
      )}
    </section>
  );
}
