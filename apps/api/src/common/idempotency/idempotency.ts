import { createHash } from 'node:crypto';
import { ERROR_CODES, IDEMPOTENCY_KEY_HEADER } from '@reservex/shared';
import type { Request, RequestHandler } from 'express';
import type { Database } from '../../db/client';
import { AppError } from '../errors/app-error';
import { toLogSafeError } from '../errors/log-safe-error';
import { createIdempotencyRepository } from './idempotency.repository';

export const IDEMPOTENCY_CLEANUP_JOB = 'idempotency.cleanup';
export const IDEMPOTENCY_CLEANUP_EVERY_MS = 24 * 3_600_000;

const KEY_FORMAT = /^[A-Za-z0-9_-]{8,200}$/;

/** JSON with object keys in order, so that equal bodies hash equally. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, item]) => `${JSON.stringify(name)}:${canonical(item)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * Requires an Idempotency-Key and runs the handler once per key. A retry gets the stored response.
 * Put it after authentication and validation: a rejected request must not use up a key.
 */
export function createIdempotency(
  db: Database,
  getUserId: (req: Request) => string,
): RequestHandler {
  const keys = createIdempotencyRepository(db);

  return async (req, res, next) => {
    const key = req.get(IDEMPOTENCY_KEY_HEADER);
    if (!key || !KEY_FORMAT.test(key)) {
      throw new AppError({
        statusCode: 400,
        code: ERROR_CODES.IDEMPOTENCY_KEY_REQUIRED,
        message: `Send an ${IDEMPOTENCY_KEY_HEADER} header of 8 to 200 letters, digits, "-" or "_"`,
      });
    }
    const userId = getUserId(req);
    const path = req.baseUrl + req.path;
    const requestHash = createHash('sha256')
      .update(`${req.method}\n${path}\n${canonical(req.body)}`)
      .digest('hex');

    if (!(await keys.claim({ userId, key, method: req.method, path, requestHash }))) {
      const stored = await keys.find(userId, key);
      if (stored && stored.requestHash !== requestHash) {
        throw new AppError({
          statusCode: 422,
          code: ERROR_CODES.IDEMPOTENCY_KEY_REUSED,
          message: 'This Idempotency-Key was used for a different request',
        });
      }
      if (stored?.status !== 'completed') {
        throw new AppError({
          statusCode: 409,
          code: ERROR_CODES.REQUEST_IN_PROGRESS,
          message: 'This request is already being processed. Try again shortly.',
        });
      }
      res.set('Idempotent-Replayed', 'true');
      res.status(stored.responseStatus!).json(stored.responseBody);
      return;
    }

    // Store first, then answer, so that an immediate retry finds the response.
    const send = res.json.bind(res);
    res.json = (body: unknown) => {
      res.json = send;
      // A server error says nothing about the outcome, so the retry has to run.
      const stored =
        res.statusCode >= 500
          ? keys.forget(userId, key)
          : keys.complete(userId, key, res.statusCode, body);
      void stored
        .catch((err: unknown) => {
          req.log.error({ err: toLogSafeError(err) }, 'Could not store an idempotent response');
        })
        .then(() => send(body));
      return res;
    };
    next();
  };
}
