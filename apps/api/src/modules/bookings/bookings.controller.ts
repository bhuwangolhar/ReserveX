import type { Request, Response } from 'express';
import { authUser } from '../auth';
import { createRequest, idRequest } from './bookings.schemas';
import type { createBookingsService } from './bookings.service';

export function createBookingsController(service: ReturnType<typeof createBookingsService>) {
  return {
    create: async (req: Request, res: Response): Promise<void> => {
      const { body } = createRequest.data(req);
      const { booking, created } = await service.create(authUser(req).userId, body.holdId);
      res.status(created ? 201 : 200).json(booking);
    },
    get: async (req: Request, res: Response): Promise<void> => {
      res.json(await service.get(authUser(req).userId, idRequest.data(req).params.id));
    },
  };
}
