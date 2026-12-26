import type { Request, Response } from 'express';
import { authUser } from '../auth';
import { createRequest, idRequest, updateRequest } from './events.schemas';
import type { createEventsService } from './events.service';

export function createEventsController(service: ReturnType<typeof createEventsService>) {
  return {
    create: async (req: Request, res: Response): Promise<void> => {
      const { id } = await service.create(authUser(req).userId, createRequest.data(req).body);
      res.status(201).json({ id });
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
