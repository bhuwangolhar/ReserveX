import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import {
  bookingSchema,
  createBookingSchema,
  errorResponseSchema,
  idParamsSchema,
  myBookingListSchema,
  pageQuerySchema,
  verifyPaymentSchema,
} from '@reservex/shared';
import { z } from 'zod';
import { jsonContent } from '../../common/openapi/json-content';

const error = (description: string) => ({ description, ...jsonContent(errorResponseSchema) });
const common = { tags: ['Bookings'], security: [{ bearerAuth: [] }] };
const failures = {
  401: error('Not signed in'),
  403: error('Not a customer'),
  404: error('Not found'),
};
const booking = (description: string) => ({ description, ...jsonContent(bookingSchema) });

export function registerBookingPaths(registry: OpenAPIRegistry): void {
  registry.registerPath({
    ...common,
    method: 'post',
    path: '/api/v1/bookings',
    summary: 'Book the held seats and create a payment order',
    request: {
      headers: z.object({ 'Idempotency-Key': z.string().min(8).max(200) }),
      body: jsonContent(createBookingSchema),
    },
    responses: {
      200: booking('This hold already had a booking'),
      201: booking('Created'),
      400: error('Invalid request'),
      ...failures,
      409: error('HOLD_NOT_ACTIVE or REQUEST_IN_PROGRESS'),
      422: error('IDEMPOTENCY_KEY_REUSED'),
      429: error('Too many requests'),
      502: error('PAYMENT_PROVIDER_ERROR'),
    },
  });
  registry.registerPath({
    ...common,
    method: 'get',
    path: '/api/v1/bookings/{id}',
    summary: 'Your booking',
    request: { params: idParamsSchema },
    responses: { 200: booking('OK'), ...failures },
  });
  registry.registerPath({
    ...common,
    method: 'post',
    path: '/api/v1/bookings/{id}/cancel',
    summary: 'Cancel a confirmed booking and refund it (until 24 hours before the show)',
    request: { params: idParamsSchema },
    responses: {
      200: booking('Cancelled. Repeating the call changes nothing'),
      ...failures,
      409: error('BOOKING_NOT_CANCELLABLE'),
      429: error('Too many requests'),
    },
  });
  registry.registerPath({
    ...common,
    method: 'get',
    path: '/api/v1/me/bookings',
    summary: 'Your bookings, newest first',
    request: { query: pageQuerySchema },
    responses: {
      200: { description: 'OK', ...jsonContent(myBookingListSchema) },
      400: error('Invalid request'),
      401: error('Not signed in'),
      403: error('Not a customer'),
    },
  });
  registry.registerPath({
    ...common,
    method: 'post',
    path: '/api/v1/bookings/{id}/payment/simulate',
    summary: 'Demo checkout: exists only with PAYMENT_PROVIDER=fake',
    request: { params: idParamsSchema },
    responses: {
      200: { description: 'Values to verify', ...jsonContent(verifyPaymentSchema) },
      ...failures,
      409: error('BOOKING_NOT_PAYABLE'),
      429: error('Too many requests'),
    },
  });
  registry.registerPath({
    ...common,
    method: 'post',
    path: '/api/v1/bookings/{id}/payment/verify',
    summary: 'Confirm a payment with the values from checkout',
    request: { params: idParamsSchema, body: jsonContent(verifyPaymentSchema) },
    responses: {
      200: booking('The booking afterwards: confirmed, or failed and being refunded'),
      400: error('INVALID_SIGNATURE or invalid request'),
      ...failures,
      429: error('Too many requests'),
    },
  });
}
