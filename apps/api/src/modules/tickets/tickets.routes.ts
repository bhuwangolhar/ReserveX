import { idParamsSchema } from '@reservex/shared';
import { Router } from 'express';
import { validate } from '../../common/middleware/validate';
import type { Database } from '../../db/client';
import { authUser, type AuthGuards } from '../auth';
import { createTicketsService } from './tickets.service';

const idRequest = validate({ params: idParamsSchema });

export function createTicketsRouter(db: Database, guards: AuthGuards): Router {
  const service = createTicketsService(db);
  const router = Router();
  router.get(
    '/bookings/:id/tickets',
    guards.requireAuth,
    guards.requireRole('customer'),
    idRequest,
    async (req, res) => {
      // The QR token admits its holder: no cache keeps a copy.
      res.set('Cache-Control', 'no-store');
      res.json(await service.forBooking(authUser(req).userId, idRequest.data(req).params.id));
    },
  );
  return router;
}
