import type { RequestHandler, Router } from 'express';
import type { Database } from '../../db/client';
import type { AuthGuards } from '../auth';
import { createEventsController } from './events.controller';
import { createEventsRouter } from './events.routes';
import { createEventsService, type CountShows } from './events.service';

export { createEventsRepository, type NewEvent } from './events.repository';
export { lockOwnedEvent } from './events.service';
export { registerEventPaths } from './events.openapi';

interface EventsModuleDependencies {
  db: Database;
  guards: AuthGuards;
  writeLimiter: RequestHandler;
  countShows: CountShows;
  /** Called after a change to an event is committed. */
  onEventChanged: () => Promise<void>;
}

export function createEventsModule({
  db,
  guards,
  writeLimiter,
  countShows,
  onEventChanged,
}: EventsModuleDependencies): Router {
  const service = createEventsService(db, countShows, onEventChanged);
  return createEventsRouter(createEventsController(service), [
    writeLimiter,
    guards.requireAuth,
    guards.requireRole('organizer'),
  ]);
}
