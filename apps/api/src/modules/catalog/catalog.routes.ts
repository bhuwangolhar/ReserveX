import { Router, type RequestHandler } from 'express';
import type { createCatalogController } from './catalog.controller';
import { idRequest, listRequest, pageRequest } from './catalog.schemas';

export function createCatalogRouter(
  controller: ReturnType<typeof createCatalogController>,
  organizer: RequestHandler[],
): Router {
  const router = Router();
  router.get('/events', listRequest, controller.listEvents);
  router.get('/events/:id', idRequest, controller.getEvent);
  router.get('/shows/:id', idRequest, controller.getShow);
  router.get('/shows/:id/seats', idRequest, controller.getSeatMap);
  router.get('/organizer/events', ...organizer, pageRequest, controller.listOrganizerEvents);
  router.get('/organizer/events/:id', ...organizer, idRequest, controller.getOrganizerEvent);
  router.get('/organizer/venues', ...organizer, controller.listVenues);
  return router;
}
