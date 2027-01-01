import { useCallback, useRef, useState } from 'react';
import type { CheckoutResult } from './razorpay';
import { simulateCheckout } from './api';

/** The fake provider's stand-in for the payment window, as a promise like the real one. */
export function useFakeCheckout() {
  const [bookingId, setBookingId] = useState<string | null>(null);
  const settle = useRef<(paid: boolean) => void>(undefined);

  const pay = useCallback(async (id: string): Promise<CheckoutResult> => {
    setBookingId(id);
    const paid = await new Promise<boolean>((resolve) => {
      settle.current = resolve;
    });
    setBookingId(null);
    if (!paid) return { kind: 'dismissed', failure: undefined };
    return { kind: 'paid', payment: await simulateCheckout(id) };
  }, []);

  const answer = useCallback((paid: boolean) => {
    settle.current?.(paid);
  }, []);

  return { isOpen: bookingId !== null, pay, answer };
}
