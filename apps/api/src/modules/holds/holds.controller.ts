import type { Request, Response } from 'express';
import { authUser } from '../auth';
import { createRequest } from './holds.schemas';
import type { createHoldsService } from './holds.service';

export function createHoldsController(service: ReturnType<typeof createHoldsService>) {
  return {
    create: async (req: Request, res: Response): Promise<void> => {
      const { params, body } = createRequest.data(req);
      const hold = await service.create(authUser(req).userId, params.id, body.seatIds);
      res.status(201).json(hold);
    },
  };
}
