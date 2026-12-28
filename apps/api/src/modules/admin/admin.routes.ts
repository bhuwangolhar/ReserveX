import { idParamsSchema } from '@reservex/shared';
import { Router, type RequestHandler } from 'express';
import { validate } from '../../common/middleware/validate';
import type { createAdminService } from './admin.service';

const idRequest = validate({ params: idParamsSchema });

export function createAdminRouter(
  service: ReturnType<typeof createAdminService>,
  admin: RequestHandler[],
): Router {
  const router = Router();
  router.post('/admin/bookings/:id/refund', ...admin, idRequest, async (req, res) => {
    res.json(await service.refundBooking(idRequest.data(req).params.id));
  });
  router.post('/admin/events/:id/cancel', ...admin, idRequest, async (req, res) => {
    res.json(await service.cancelEvent(idRequest.data(req).params.id));
  });
  return router;
}
