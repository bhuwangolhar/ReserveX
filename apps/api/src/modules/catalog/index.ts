import type { Router } from 'express';
import type { DbExecutor } from '../../common/unit-of-work';
import type { AuthGuards } from '../auth';
import type { CatalogCache } from './catalog.cache';
import { createCatalogController } from './catalog.controller';
import { createCatalogRepository } from './catalog.repository';
import { createCatalogRouter } from './catalog.routes';
import { createCatalogService } from './catalog.service';

export { createCatalogCache, type CatalogCache } from './catalog.cache';
export { registerCatalogPaths } from './catalog.openapi';
export { createCatalogRepository } from './catalog.repository';

interface CatalogModuleDependencies {
  db: DbExecutor;
  guards: AuthGuards;
  cache: CatalogCache;
}

export function createCatalogModule({ db, guards, cache }: CatalogModuleDependencies): Router {
  const service = createCatalogService(createCatalogRepository(db), cache);
  return createCatalogRouter(createCatalogController(service), [
    guards.requireAuth,
    guards.requireRole('organizer'),
  ]);
}
