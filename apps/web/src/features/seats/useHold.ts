import type { Hold } from '@reservex/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '@/components/ui/toast';
import { ApiError } from '@/lib/api-client';
import { newIdempotencyKey } from '@/lib/idempotency-key';
import { createHold, fetchHold, releaseHold } from './api';

export interface ActiveHold {
  hold: Hold;
  /** When it ends, on this device's clock. */
  deadline: number;
}

/**
 * The server's two times give the time left, so a wrong device clock does not matter. Counting from
 * when the request was sent means the countdown never promises more than the server will give.
 */
const toActive = (hold: Hold, sentAt: number): ActiveHold => ({
  hold,
  deadline: sentAt + Date.parse(hold.expiresAt) - Date.parse(hold.serverTime),
});

/** A release that fails is not worth telling anyone about: the hold runs out by itself. */
const releaseQuietly = (holdId: string) => {
  releaseHold(holdId).catch(() => undefined);
};

/** No answer, a server error, or still running: the outcome is unknown. */
const isUnknownOutcome = (error: unknown) =>
  !(error instanceof ApiError) ||
  error.status === 0 ||
  error.status >= 500 ||
  error.code === 'REQUEST_IN_PROGRESS';

/** Remembers the hold taken to checkout, so that coming back shows it again. */
const checkoutKey = (showId: string) => `checkout-hold:${showId}`;

async function load(holdId: string): Promise<ActiveHold | null> {
  const sentAt = Date.now();
  const hold = await fetchHold(holdId);
  return hold.status === 'active' ? toActive(hold, sentAt) : null;
}

/**
 * The visitor's hold on one show, from creation until it is released, runs out or the page is
 * left. Use one instance per show.
 */
export function useHold(
  showId: string,
  { onUnavailable }: { onUnavailable: (seatIds: string[]) => void },
) {
  const queryClient = useQueryClient();
  const [active, setActive] = useState<ActiveHold | null>(null);
  const [expired, setExpired] = useState(false);
  // For callbacks that outlive a render: leaving the page, and the reply to a slow request.
  const holdId = useRef<string | null>(null);
  const isMounted = useRef(true);
  // Kept while the outcome of a request is unknown, so that pressing again cannot hold twice.
  const attempt = useRef<{ seats: string; key: string } | null>(null);

  const refreshSeats = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ['shows', showId, 'seats'] }),
    [queryClient, showId],
  );

  const keep = useCallback((next: ActiveHold | null) => {
    holdId.current = next?.hold.id ?? null;
    setActive(next);
  }, []);

  const expire = useCallback(() => {
    keep(null);
    setExpired(true);
    void refreshSeats();
  }, [keep, refreshSeats]);

  const create = useMutation({
    mutationFn: async (seatIds: string[]) => {
      const sentAt = Date.now();
      const seats = [...seatIds].sort().join();
      if (attempt.current?.seats !== seats) attempt.current = { seats, key: newIdempotencyKey() };
      try {
        const next = toActive(
          await createHold(showId, [...seatIds].sort(), attempt.current.key),
          sentAt,
        );
        attempt.current = null;
        // The visitor left while we were asking.
        if (!isMounted.current) releaseQuietly(next.hold.id);
        return { next, recovered: false };
      } catch (error) {
        if (!isUnknownOutcome(error)) attempt.current = null;
        // An earlier request worked but its reply was lost, or another tab holds seats.
        const existing = error instanceof ApiError ? error.details['holdId'] : undefined;
        if (typeof existing === 'string') {
          const next = await load(existing);
          if (next) return { next, recovered: true };
        }
        throw error;
      }
    },
    onSuccess: ({ next, recovered }) => {
      keep(next);
      if (recovered) toast.add({ title: 'You already hold seats for this show', type: 'info' });
      // Not awaited: the button must not wait for the map.
      void refreshSeats();
    },
    onError: (error) => {
      const taken = error instanceof ApiError ? error.details['seatIds'] : undefined;
      if (Array.isArray(taken)) onUnavailable(taken.map(String));
      toast.add({ title: error.message, type: 'error' });
      void refreshSeats();
    },
  });

  const release = useMutation({
    mutationFn: releaseHold,
    onSuccess: async () => {
      keep(null);
      toast.add({ title: 'Seats released', type: 'success' });
      await refreshSeats();
    },
    onError: (error) => {
      toast.add({ title: error.message, type: 'error' });
    },
  });

  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(expire, Math.max(0, active.deadline - Date.now()));
    // Timers stall while a phone sleeps, and another tab may have released the hold.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() >= active.deadline) {
        expire();
        return;
      }
      load(active.hold.id).then(
        (next) => {
          if (holdId.current !== active.hold.id) return;
          keep(next);
          if (!next) void refreshSeats();
        },
        () => undefined,
      );
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [active, expire, keep, refreshSeats]);

  // Back from checkout: show the hold again, and release on leave applies once more.
  useEffect(() => {
    const stored = sessionStorage.getItem(checkoutKey(showId));
    if (!stored) return;
    load(stored).then(
      (next) => {
        if (!isMounted.current) return;
        sessionStorage.removeItem(checkoutKey(showId));
        if (next) keep(next);
      },
      () => undefined,
    );
  }, [showId, keep]);

  // Release on leave: another page in the app, a reload, or a closed tab.
  useEffect(() => {
    isMounted.current = true;
    const releaseNow = () => {
      if (holdId.current) releaseQuietly(holdId.current);
    };
    const onPageHide = () => {
      releaseNow();
      // The browser may bring this page back from memory: it must not still show the hold.
      keep(null);
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      isMounted.current = false;
      window.removeEventListener('pagehide', onPageHide);
      releaseNow();
    };
  }, [keep]);

  return {
    active,
    expired,
    dismissExpired: () => {
      setExpired(false);
    },
    create: create.mutate,
    isCreating: create.isPending,
    release: () => {
      if (active) release.mutate(active.hold.id);
    },
    isReleasing: release.isPending,
    /** Hands the hold to checkout, which must not lose it when this page goes. */
    keepForCheckout: () => {
      if (!holdId.current) return;
      sessionStorage.setItem(checkoutKey(showId), holdId.current);
      holdId.current = null;
    },
  };
}
