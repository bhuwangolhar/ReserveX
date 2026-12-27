import { Router, type RequestHandler } from 'express';
import type { createHoldsController } from './holds.controller';
import { createRequest, idRequest } from './holds.schemas';

export function createHoldsRouter(
  controller: ReturnType<typeof createHoldsController>,
  {
    writeLimiter,
    customer,
    idempotent,
  }: { writeLimiter: RequestHandler; customer: RequestHandler[]; idempotent: RequestHandler },
): Router {
  const router = Router();
  router.post(
    '/shows/:id/holds',
    writeLimiter,
    ...customer,
    createRequest,
    idempotent,
    controller.create,
  );
  router.get('/holds/:id', ...customer, idRequest, controller.get);
  router.delete('/holds/:id', writeLimiter, ...customer, idRequest, controller.release);
  return router;
}
