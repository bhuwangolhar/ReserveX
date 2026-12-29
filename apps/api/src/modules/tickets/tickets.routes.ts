import { checkInSchema, idParamsSchema } from '@reservex/shared';
import { Router } from 'express';
import type { RateLimiterFactory } from '../../common/rate-limit/rate-limit';
import { validate } from '../../common/middleware/validate';
import type { Database } from '../../db/client';
import { authUser, type AuthGuards } from '../auth';
import { createTicketsService } from './tickets.service';

const idRequest = validate({ params: idParamsSchema });
const checkInRequest = validate({ body: checkInSchema });
/** A busy door scans several tickets a minute. */
const CHECK_INS_PER_WINDOW = 1_000;

export function createTicketsRouter(
  db: Database,
  guards: AuthGuards,
  qrSecret: string,
  limiter: RateLimiterFactory,
): Router {
  const service = createTicketsService(db, qrSecret);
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
  router.post(
    '/tickets/check-in',
    guards.requireAuth,
    guards.requireRole('organizer'),
    limiter('check-in', CHECK_INS_PER_WINDOW, (req) => authUser(req).userId),
    checkInRequest,
    async (req, res) => {
      res.json(await service.checkIn(authUser(req).userId, checkInRequest.data(req).body));
    },
  );
  return router;
}
