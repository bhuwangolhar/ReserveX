import { pino, type DestinationStream, type Logger } from 'pino';
import type { Env } from '../config/env';
import { serializeError } from './errors/serialize-error';

export function createLogger(
  env: Pick<Env, 'LOG_LEVEL' | 'NODE_ENV'>,
  destination?: DestinationStream,
): Logger {
  return pino(
    {
      level: env.LOG_LEVEL,
      base: { service: 'reservex-api', env: env.NODE_ENV },
      timestamp: pino.stdTimeFunctions.isoTime,
      serializers: { err: serializeError },
      redact: {
        paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
        censor: '[Redacted]',
      },
    },
    destination,
  );
}
