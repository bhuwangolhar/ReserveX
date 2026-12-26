import { ERROR_CODES, type ErrorCode } from '@reservex/shared';

export interface AppErrorOptions {
  statusCode: number;
  code: ErrorCode;
  message: string;
  details?: Record<string, unknown>;
  cause?: unknown;
}

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: ErrorCode;
  readonly details: Record<string, unknown>;

  constructor(options: AppErrorOptions) {
    super(options.message, { cause: options.cause });
    this.name = 'AppError';
    this.statusCode = options.statusCode;
    this.code = options.code;
    this.details = options.details ?? {};
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found', details: Record<string, unknown> = {}) {
    super({ statusCode: 404, code: ERROR_CODES.NOT_FOUND, message, details });
    this.name = 'NotFoundError';
  }
}

export interface ValidationIssue {
  location: 'body' | 'query' | 'params';
  path: string;
  message: string;
}

export class ValidationError extends AppError {
  constructor(issues: ValidationIssue[]) {
    super({
      statusCode: 400,
      code: ERROR_CODES.VALIDATION_ERROR,
      message: 'Request validation failed',
      details: { issues },
    });
    this.name = 'ValidationError';
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Sign in to continue') {
    super({ statusCode: 401, code: ERROR_CODES.UNAUTHORIZED, message });
    this.name = 'UnauthorizedError';
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'You do not have access to this') {
    super({ statusCode: 403, code: ERROR_CODES.FORBIDDEN, message });
    this.name = 'ForbiddenError';
  }
}

/** The request is valid but the current state does not allow it. */
export class ConflictError extends AppError {
  constructor(message: string) {
    super({ statusCode: 409, code: ERROR_CODES.CONFLICT, message });
    this.name = 'ConflictError';
  }
}

/** Well formed, but it does not make sense. */
export class UnprocessableError extends AppError {
  constructor(message: string) {
    super({ statusCode: 422, code: ERROR_CODES.UNPROCESSABLE, message });
    this.name = 'UnprocessableError';
  }
}
