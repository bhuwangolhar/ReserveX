import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { CacheStore } from './common/cache/cache-store';
import { createCors } from './common/middleware/cors';
import { errorHandler } from './common/middleware/error-handler';
import { createHttpLogger } from './common/middleware/http-logger';
import { notFoundHandler } from './common/middleware/not-found';
import { createDocsRouter } from './common/openapi/docs-router';
import { createFakePaymentGateway } from './common/payments/fake-payment-gateway';
import type { PaymentGateway } from './common/payments/payment-gateway';
import type { JobQueue } from './common/queue/job-queue';
import { createRateLimiterFactory } from './common/rate-limit/rate-limit';
import type { Env } from './config/env';
import type { Database } from './db/client';
import { createAdminModule } from './modules/admin';
import { createAuthGuards, createAuthModule } from './modules/auth';
import { cancelBookingOfHold, createBookingsModule, createPayments } from './modules/bookings';
import { createCatalogCache, createCatalogModule } from './modules/catalog';
import { createEventsModule } from './modules/events';
import { createHoldsModule } from './modules/holds';
import { createHealthModule, type ReadinessCheck } from './modules/health';
import { createSalesModule } from './modules/sales';
import { countShows, createShowsModule } from './modules/shows';
import { createSystemModule } from './modules/system';
import { createTicketsModule } from './modules/tickets';
import { createWebhooksModule } from './modules/webhooks';
import { buildOpenApiDocument } from './openapi';

const JSON_BODY_LIMIT = '100kb';
/** Organizer writes per client IP in 15 minutes. */
const WRITE_LIMIT = 200;

export interface AppDependencies {
  env: Env;
  logger: Logger;
  readinessChecks?: readonly ReadinessCheck[];
  db?: Database;
  /** Without one the catalog reads the database every time. */
  cache?: CacheStore;
  jobs?: JobQueue;
  /** Without one, rate limits are counted in this process. */
  rateLimitRedis?: Redis;
  /** PAYMENT_PROVIDER has one value until the Razorpay gateway exists. */
  gateway?: PaymentGateway;
}

export function createApp({
  env,
  logger,
  readinessChecks = [],
  db,
  cache,
  jobs,
  rateLimitRedis,
  gateway = createFakePaymentGateway(),
}: AppDependencies): Express {
  const app = express();

  app.set('trust proxy', env.TRUST_PROXY);

  app.use(createHttpLogger(logger));
  app.use(helmet());
  app.use(createCors(env.CORS_ORIGINS));
  const catalogCache = createCatalogCache(cache, logger);
  const onSeatsChanged = (showId: string) => catalogCache.seatsChanged(showId);
  const qrSecret = env.QR_SECRET;
  const payments = db && createPayments({ db, gateway, logger, jobs, onSeatsChanged, qrSecret });
  // Before express.json: a webhook signature covers the exact bytes received.
  if (db && payments) {
    app.use('/api/v1', createWebhooksModule({ db, gateway, logger, payments }));
  }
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
  if (db && payments) {
    const limiter = createRateLimiterFactory({ logger, redis: rateLimitRedis });
    app.use('/api/v1/auth', createAuthModule({ db, env, limiter }));
    app.use('/api/v1/system', createSystemModule(db));

    const guards = createAuthGuards(env.JWT_ACCESS_SECRET);
    const writeLimiter = limiter('organizer-writes', WRITE_LIMIT);
    const onChange = () => catalogCache.eventsChanged();
    app.use('/api/v1', createCatalogModule({ db, guards, cache: catalogCache }));
    app.use(
      '/api/v1',
      createHoldsModule({
        db,
        env,
        guards,
        logger,
        jobs,
        limiter,
        onSeatsChanged,
        onRelease: cancelBookingOfHold,
      }),
    );
    app.use(
      '/api/v1',
      createBookingsModule({
        db,
        env,
        guards,
        logger,
        gateway,
        payments,
        limiter,
        onSeatsChanged,
      }),
    );
    app.use('/api/v1', createTicketsModule(db, guards, qrSecret, limiter));
    app.use('/api/v1', createSalesModule(db, guards));
    app.use(
      '/api/v1',
      createAdminModule({ db, payments, guards, writeLimiter, onEventChanged: onChange }),
    );
    app.use(
      '/api/v1',
      createEventsModule({ db, guards, writeLimiter, countShows, onEventChanged: onChange }),
    );
    app.use(
      '/api/v1',
      createShowsModule({
        db,
        guards,
        writeLimiter,
        onShowChanged: async (showId) => {
          await Promise.all([catalogCache.seatsChanged(showId), onChange()]);
        },
      }),
    );
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
