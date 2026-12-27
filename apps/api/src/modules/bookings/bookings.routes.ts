import { Router, type RequestHandler } from 'express';
import type { createBookingsController } from './bookings.controller';
import { createRequest, idRequest } from './bookings.schemas';

export function createBookingsRouter(
  controller: ReturnType<typeof createBookingsController>,
  {
    writeLimiter,
    customer,
    idempotent,
  }: { writeLimiter: RequestHandler; customer: RequestHandler[]; idempotent: RequestHandler },
): Router {
  const router = Router();
  router.post('/bookings', writeLimiter, ...customer, createRequest, idempotent, controller.create);
  router.get('/bookings/:id', ...customer, idRequest, controller.get);
  return router;
}
