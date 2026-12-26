import { ERROR_CODES } from '@reservex/shared';
import { rateLimit } from 'express-rate-limit';
import { AppError } from '../errors/app-error';

/** Per client IP over 15 minutes, in memory. Step 27 moves the counters to Redis. */
export function createRateLimiter(limit: number) {
  return rateLimit({
    windowMs: 15 * 60_000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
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
}
