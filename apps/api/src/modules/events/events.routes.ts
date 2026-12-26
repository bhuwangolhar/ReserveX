import { Router, type RequestHandler } from 'express';
import type { createEventsController } from './events.controller';
import { createRequest, idRequest, updateRequest } from './events.schemas';

export function createEventsRouter(
  controller: ReturnType<typeof createEventsController>,
  organizer: RequestHandler[],
): Router {
  const router = Router();
  router.post('/organizer/events', ...organizer, createRequest, controller.create);
  router.patch('/organizer/events/:id', ...organizer, updateRequest, controller.update);
  router.delete('/organizer/events/:id', ...organizer, idRequest, controller.remove);
  return router;
}
