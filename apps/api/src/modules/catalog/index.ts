import type { Router } from 'express';
import type { DbExecutor } from '../../common/unit-of-work';
import type { AuthGuards } from '../auth';
import { createCatalogController } from './catalog.controller';
import { createCatalogRepository } from './catalog.repository';
import { createCatalogRouter } from './catalog.routes';
import { createCatalogService } from './catalog.service';

export { registerCatalogPaths } from './catalog.openapi';

interface CatalogModuleDependencies {
  db: DbExecutor;
  guards: AuthGuards;
}

export function createCatalogModule({ db, guards }: CatalogModuleDependencies): Router {
  const service = createCatalogService(createCatalogRepository(db));
  return createCatalogRouter(createCatalogController(service), [
    guards.requireAuth,
    guards.requireRole('organizer'),
  ]);
}
