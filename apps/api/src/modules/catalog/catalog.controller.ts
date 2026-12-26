import type { Request, Response } from 'express';
import { authUser } from '../auth';
import { idRequest, listRequest, pageRequest } from './catalog.schemas';
import type { createCatalogService } from './catalog.service';

export function createCatalogController(service: ReturnType<typeof createCatalogService>) {
  return {
    listEvents: async (req: Request, res: Response): Promise<void> => {
      res.json(await service.listEvents(listRequest.data(req).query));
    },
    getEvent: async (req: Request, res: Response): Promise<void> => {
      res.json(await service.getEvent(idRequest.data(req).params.id));
    },
    getShow: async (req: Request, res: Response): Promise<void> => {
      res.json(await service.getShow(idRequest.data(req).params.id));
    },
    listOrganizerEvents: async (req: Request, res: Response): Promise<void> => {
      const { userId } = authUser(req);
      res.json(await service.listOrganizerEvents(userId, pageRequest.data(req).query));
    },
    getOrganizerEvent: async (req: Request, res: Response): Promise<void> => {
      const { userId } = authUser(req);
      res.json(await service.getOrganizerEvent(userId, idRequest.data(req).params.id));
    },
    listVenues: async (_req: Request, res: Response): Promise<void> => {
      res.json(await service.listVenues());
    },
  };
}
