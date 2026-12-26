import { ERROR_CODES } from '@reservex/shared';
import { rateLimit } from 'express-rate-limit';
import { AppError } from '../../common/errors/app-error';

/** In memory, which is right for one instance. Step 27 moves the counters to Redis. */
export function createAuthLimiter(limit: number) {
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
          message: 'Too many attempts. Try again in a few minutes.',
        }),
      );
    },
  });
}
