import { Router, type RequestHandler } from 'express';
import type { createHoldsController } from './holds.controller';
import { createRequest, idRequest } from './holds.schemas';

export function createHoldsRouter(
  controller: ReturnType<typeof createHoldsController>,
  { writeLimiter, customer }: { writeLimiter: RequestHandler; customer: RequestHandler[] },
): Router {
  const router = Router();
  router.post('/shows/:id/holds', writeLimiter, ...customer, createRequest, controller.create);
  router.get('/holds/:id', ...customer, idRequest, controller.get);
  router.delete('/holds/:id', writeLimiter, ...customer, idRequest, controller.release);
  return router;
}
