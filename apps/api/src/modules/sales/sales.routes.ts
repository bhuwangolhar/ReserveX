import { idParamsSchema } from '@reservex/shared';
import { Router } from 'express';
import { validate } from '../../common/middleware/validate';
import type { Database } from '../../db/client';
import { authUser, type AuthGuards } from '../auth';
import { createSalesService } from './sales.service';

const idRequest = validate({ params: idParamsSchema });

export function createSalesRouter(db: Database, guards: AuthGuards): Router {
  const service = createSalesService(db);
  const router = Router();
  router.get(
    '/organizer/shows/:id/sales',
    guards.requireAuth,
    guards.requireRole('organizer'),
    idRequest,
    async (req, res) => {
      res.json(await service.forShow(authUser(req).userId, idRequest.data(req).params.id));
    },
  );
  return router;
}
