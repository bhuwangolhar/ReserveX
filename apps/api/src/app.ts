import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { createCors } from './common/middleware/cors';
import { errorHandler } from './common/middleware/error-handler';
import { createHttpLogger } from './common/middleware/http-logger';
import { notFoundHandler } from './common/middleware/not-found';
import { createDocsRouter } from './common/openapi/docs-router';
import type { Env } from './config/env';
import type { Database } from './db/client';
import { createAuthModule } from './modules/auth';
import { createHealthModule, type ReadinessCheck } from './modules/health';
import { createSystemModule } from './modules/system';
import { buildOpenApiDocument } from './openapi';

const JSON_BODY_LIMIT = '100kb';

export interface AppDependencies {
  env: Env;
  logger: Logger;
  readinessChecks?: readonly ReadinessCheck[];
  db?: Database;
}

export function createApp({ env, logger, readinessChecks = [], db }: AppDependencies): Express {
  const app = express();

  app.set('trust proxy', env.TRUST_PROXY);

  app.use(createHttpLogger(logger));
  app.use(helmet());
  app.use(createCors(env.CORS_ORIGINS));
  app.use(express.json({ limit: JSON_BODY_LIMIT }));
  app.use(cookieParser());

  app.get('/', (_req, res) => {
    const port = (env as { PORT?: number | string }).PORT ?? process.env.PORT ?? 3000;
    res.type('text/plain; charset=utf-8').send(`backend api running on port ${port} 🚀`);
  });

  const healthModule = createHealthModule({ readinessChecks, logger });
  app.use('/', healthModule);
  app.use('/api', healthModule);

  app.use('/api', createDocsRouter(buildOpenApiDocument()));
  if (db) {
    app.use('/api/v1/auth', createAuthModule({ db, env }));
    app.use('/api/v1/system', createSystemModule(db));
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
