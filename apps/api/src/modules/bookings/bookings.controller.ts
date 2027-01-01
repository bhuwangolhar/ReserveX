import type { Request, Response } from 'express';
import { authUser } from '../auth';
import { createRequest, idRequest, listRequest, verifyRequest } from './bookings.schemas';
import type { createBookingsService } from './bookings.service';

export function createBookingsController(service: ReturnType<typeof createBookingsService>) {
  return {
    create: async (req: Request, res: Response): Promise<void> => {
      const { body } = createRequest.data(req);
      const { booking, created } = await service.create(authUser(req).userId, body.holdId);
      res.status(created ? 201 : 200).json(booking);
    },
    verifyPayment: async (req: Request, res: Response): Promise<void> => {
      const { params, body } = verifyRequest.data(req);
      res.json(await service.verifyPayment(authUser(req).userId, params.id, body));
    },
    cancel: async (req: Request, res: Response): Promise<void> => {
      res.json(await service.cancel(authUser(req).userId, idRequest.data(req).params.id));
    },
    listOwn: async (req: Request, res: Response): Promise<void> => {
      const { limit, cursor } = listRequest.data(req).query;
      res.json(await service.listOwn(authUser(req).userId, limit, cursor));
    },
    simulateCheckout: async (req: Request, res: Response): Promise<void> => {
      res.json(await service.simulateCheckout(authUser(req).userId, idRequest.data(req).params.id));
    },
    get: async (req: Request, res: Response): Promise<void> => {
      res.json(await service.get(authUser(req).userId, idRequest.data(req).params.id));
    },
  };
}
