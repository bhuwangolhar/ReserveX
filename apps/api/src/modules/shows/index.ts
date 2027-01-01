import type { RequestHandler, Router } from 'express';
import type { Transaction } from '../../common/unit-of-work';
import type { Database } from '../../db/client';
import type { AuthGuards } from '../auth';
import { createShowsController } from './shows.controller';
import { createShowsRepository } from './shows.repository';
import { createShowsRouter } from './shows.routes';
import { createShowsService } from './shows.service';

export { createShowsRepository, type NewShow, type ShowTimes } from './shows.repository';
export { findSaleState, lockShowForSale, type SaleState } from './shows.repository';
export { registerShowPaths } from './shows.openapi';

export const countShows = (tx: Transaction, eventId: string) =>
  createShowsRepository(tx).countForEvent(eventId);

export const cancelUpcomingShows = (tx: Transaction, eventId: string) =>
  createShowsRepository(tx).cancelUpcoming(eventId);

interface ShowsModuleDependencies {
  db: Database;
  guards: AuthGuards;
  writeLimiter: RequestHandler;
  /** Called after a change to a show or its seats is committed. */
  onShowChanged: (showId: string) => Promise<void>;
}

export function createShowsModule({
  db,
  guards,
  writeLimiter,
  onShowChanged,
}: ShowsModuleDependencies): Router {
  const service = createShowsService(db, onShowChanged);
  return createShowsRouter(createShowsController(service), [
    writeLimiter,
    guards.requireAuth,
    guards.requireRole('organizer'),
  ]);
}
