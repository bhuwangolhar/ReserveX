import { randomUUID } from 'node:crypto';
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import { serializeError } from '../errors/serialize-error';

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const HEALTH_PATH = '/api/health';

interface SerializedRequest {
  id: unknown;
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
}

/** No headers, IP addresses or query strings: those can carry tokens or personal data. */
function serializeRequest(req: SerializedRequest) {
  const forwarded = req.headers['x-forwarded-for'];
  return {
    id: req.id,
    method: req.method,
    path: req.url.split('?')[0],
    // Only the count, which is what TRUST_PROXY needs.
    forwardedHops: typeof forwarded === 'string' ? forwarded.split(',').length : 0,
  };
}

export function createHttpLogger(logger: Logger) {
  return pinoHttp({
    logger,
    genReqId: (req: IncomingMessage, res: ServerResponse) => {
      const incoming = req.headers['x-request-id'];
      const id =
        typeof incoming === 'string' && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID();
      res.setHeader('X-Request-Id', id);
      return id;
    },
    serializers: {
      req: serializeRequest,
      err: serializeError,
      res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
    },
    autoLogging: { ignore: (req) => req.url?.split('?')[0] === HEALTH_PATH },
    customLogLevel: (_req, res, err) => {
      if (err !== undefined || res.statusCode >= 500) return 'error';
      if (res.statusCode >= 400) return 'warn';
      return 'info';
    },
  });
}

export function getRequestId(req: IncomingMessage): string {
  return typeof req.id === 'string' ? req.id : 'unknown';
}
