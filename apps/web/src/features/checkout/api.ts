import {
  bookingSchema,
  IDEMPOTENCY_KEY_HEADER,
  verifyPaymentSchema,
  type VerifyPaymentInput,
} from '@reservex/shared';
import { api } from '@/lib/api';

const path = (bookingId: string) => `/v1/bookings/${encodeURIComponent(bookingId)}`;

export function createBooking(holdId: string, idempotencyKey: string) {
  return api.request('/v1/bookings', {
    method: 'POST',
    body: { holdId },
    headers: { [IDEMPOTENCY_KEY_HEADER]: idempotencyKey },
    schema: bookingSchema,
  });
}

export function fetchBooking(bookingId: string, signal: AbortSignal) {
  return api.request(path(bookingId), { schema: bookingSchema, signal });
}

export function verifyPayment(bookingId: string, payment: VerifyPaymentInput) {
  return api.request(`${path(bookingId)}/payment/verify`, {
    method: 'POST',
    body: payment,
    schema: bookingSchema,
  });
}

/** Fake provider only. */
export function simulateCheckout(bookingId: string) {
  return api.request(`${path(bookingId)}/payment/simulate`, {
    method: 'POST',
    body: {},
    schema: verifyPaymentSchema,
  });
}
