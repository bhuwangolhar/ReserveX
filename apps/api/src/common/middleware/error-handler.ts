import { ERROR_CODES, type ErrorCode } from '@reservex/shared';
import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error';
import { getRequestId } from './http-logger';
import { toLogSafeError } from '../errors/log-safe-error';
import type { ErrorResponse } from '@reservex/shared';

interface HttpErrorDescription {
  statusCode: number;
  code: ErrorCode;
  message: string;
  details: Record<string, unknown>;
}

interface BodyParserError {
  status: number;
  type: string;
}

function isBodyParserError(err: unknown): err is BodyParserError {
  return (
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    typeof err.status === 'number' &&
    'type' in err &&
    typeof err.type === 'string'
  );
}

function describeError(err: unknown): HttpErrorDescription {
  if (err instanceof AppError) {
    return {
      statusCode: err.statusCode,
      code: err.code,
      message: err.message,
      details: err.details,
    };
  }
  if (isBodyParserError(err)) {
    if (err.type === 'entity.too.large') {
      return {
        statusCode: 413,
        code: ERROR_CODES.PAYLOAD_TOO_LARGE,
        message: 'Request body is too large',
        details: {},
      };
    }
    if (err.type === 'entity.parse.failed') {
      return {
        statusCode: 400,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Request body is not valid JSON',
        details: {},
      };
    }
    if (err.status >= 400 && err.status < 500) {
      return {
        statusCode: err.status,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Bad request',
        details: {},
      };
    }
  }
  return {
    statusCode: 500,
    code: ERROR_CODES.INTERNAL_ERROR,
    message: 'Internal server error',
    details: {},
  };
}

export function errorHandler(err: unknown, req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) {
    next(err);
    return;
  }
  const { statusCode, code, message, details } = describeError(err);
  if (statusCode >= 500) {
    req.log.error({ err: toLogSafeError(err) }, 'Unhandled error');
  }
  const body: ErrorResponse = {
    error: { code, message, details, requestId: getRequestId(req) },
  };
  res.status(statusCode).json(body);
}
