import type { Request, Response } from 'express';
import { authUser } from '../auth';
import { createRequest, idRequest, updateRequest } from './shows.schemas';
import type { createShowsService } from './shows.service';

export function createShowsController(service: ReturnType<typeof createShowsService>) {
  return {
    create: async (req: Request, res: Response): Promise<void> => {
      const { params, body } = createRequest.data(req);
      res.status(201).json(await service.create(authUser(req).userId, params.id, body));
    },
    update: async (req: Request, res: Response): Promise<void> => {
      const { params, body } = updateRequest.data(req);
      await service.update(authUser(req).userId, params.id, body);
      res.status(204).end();
    },
    remove: async (req: Request, res: Response): Promise<void> => {
      await service.remove(authUser(req).userId, idRequest.data(req).params.id);
      res.status(204).end();
    },
  };
}
