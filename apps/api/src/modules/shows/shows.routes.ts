import { Router, type RequestHandler } from 'express';
import type { createShowsController } from './shows.controller';
import { createRequest, idRequest, updateRequest } from './shows.schemas';

export function createShowsRouter(
  controller: ReturnType<typeof createShowsController>,
  organizer: RequestHandler[],
): Router {
  const router = Router();
  router.post('/organizer/events/:id/shows', ...organizer, createRequest, controller.create);
  router.patch('/organizer/shows/:id', ...organizer, updateRequest, controller.update);
  router.delete('/organizer/shows/:id', ...organizer, idRequest, controller.remove);
  return router;
}
