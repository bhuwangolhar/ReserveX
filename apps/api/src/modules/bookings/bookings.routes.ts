import { Router, type RequestHandler } from 'express';
import type { createBookingsController } from './bookings.controller';
import { createRequest, idRequest, listRequest, verifyRequest } from './bookings.schemas';

export function createBookingsRouter(
  controller: ReturnType<typeof createBookingsController>,
  {
    writeLimiter,
    customer,
    idempotent,
    canSimulate,
  }: {
    writeLimiter: RequestHandler;
    customer: RequestHandler[];
    idempotent: RequestHandler;
    canSimulate: boolean;
  },
): Router {
  const router = Router();
  router.post('/bookings', ...customer, writeLimiter, createRequest, idempotent, controller.create);
  router.post(
    '/bookings/:id/payment/verify',
    ...customer,
    writeLimiter,
    verifyRequest,
    controller.verifyPayment,
  );
  router.post('/bookings/:id/cancel', ...customer, writeLimiter, idRequest, controller.cancel);
  router.get('/bookings/:id', ...customer, idRequest, controller.get);
  router.get('/me/bookings', ...customer, listRequest, controller.listOwn);
  if (canSimulate) {
    router.post(
      '/bookings/:id/payment/simulate',
      ...customer,
      writeLimiter,
      idRequest,
      controller.simulateCheckout,
    );
  }
  return router;
}
