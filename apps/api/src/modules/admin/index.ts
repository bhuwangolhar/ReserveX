import type { RequestHandler, Router } from 'express';
import type { Database } from '../../db/client';
import type { AuthGuards } from '../auth';
import type { PaymentsService } from '../bookings';
import { createAdminRouter } from './admin.routes';
import { createAdminService } from './admin.service';

export { registerAdminPaths } from './admin.openapi';

export function createAdminModule({
  guards,
  writeLimiter,
  ...dependencies
}: {
  db: Database;
  payments: PaymentsService;
  guards: AuthGuards;
  writeLimiter: RequestHandler;
  onEventChanged: () => Promise<void>;
}): Router {
  return createAdminRouter(createAdminService(dependencies), [
    writeLimiter,
    guards.requireAuth,
    guards.requireRole('admin'),
  ]);
}
