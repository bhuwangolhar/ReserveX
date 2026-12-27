import type { Request, Response } from 'express';
import { authUser } from '../auth';
import { createRequest, idRequest } from './holds.schemas';
import type { createHoldsService } from './holds.service';

export function createHoldsController(service: ReturnType<typeof createHoldsService>) {
  return {
    create: async (req: Request, res: Response): Promise<void> => {
      const { params, body } = createRequest.data(req);
      const hold = await service.create(authUser(req).userId, params.id, body.seatIds);
      res.status(201).json(hold);
    },
    get: async (req: Request, res: Response): Promise<void> => {
      res.json(await service.get(authUser(req).userId, idRequest.data(req).params.id));
    },
    release: async (req: Request, res: Response): Promise<void> => {
      await service.release(authUser(req).userId, idRequest.data(req).params.id);
      res.status(204).end();
    },
  };
}
