import { ERROR_CODES } from '@reservex/shared';
import type { Request, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { AppError } from '../errors/app-error';
import {
  createMemorySlidingWindowStore,
  createRedisSlidingWindowStore,
} from './sliding-window-store';

export const RATE_LIMIT_WINDOW_MS = 15 * 60_000;

/**
 * `name` separates the counters of one route group from another. Without `keyBy` the limit is per
 * client IP, which depends on TRUST_PROXY being right.
 */
export type RateLimiterFactory = (
  name: string,
  limit: number,
  keyBy?: (req: Request) => string,
) => RequestHandler;

export function createRateLimiterFactory({
  logger,
  redis,
  windowMs = RATE_LIMIT_WINDOW_MS,
}: {
  logger: Logger;
  /** Without one, each process counts on its own. */
  redis?: Redis | undefined;
  windowMs?: number;
}): RateLimiterFactory {
  return (name, limit, keyBy) => {
    const options = { prefix: `reservex:limit:${name}:`, limit, windowMs };
    return rateLimit({
      windowMs,
      limit,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      store: redis
        ? createRedisSlidingWindowStore({ ...options, redis, logger })
        : createMemorySlidingWindowStore(options),
      ...(keyBy && { keyGenerator: keyBy }),
      handler: (_req, _res, next) => {
        next(
          new AppError({
            statusCode: 429,
            code: ERROR_CODES.RATE_LIMITED,
            message: 'Too many requests. Try again in a few minutes.',
          }),
        );
      },
    });
  };
}
