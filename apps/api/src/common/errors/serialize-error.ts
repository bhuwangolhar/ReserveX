import { toLogSafeError } from './log-safe-error';

/** Everything else is dropped: Redis errors carry the command, mail errors the recipients. */
const KEPT = ['code', 'constraint', 'table', 'prismaCode'] as const;

const SECRETS: [RegExp, string][] = [
  [/[^\s<>"'(),:;/@]+@[^\s<>"'(),:;/@]+\.[a-z]{2,}/gi, '[email]'],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]'],
  [/:\/\/[^\s/@]+@/g, '://[credentials]@'],
];

const scrub = (text: string) =>
  SECRETS.reduce((result, [pattern, label]) => result.replace(pattern, label), text);

/**
 * The only way an error reaches a log line. Takes an Error, or the object pino-http has already
 * made of one.
 */
export function serializeError(err: unknown): unknown {
  if (typeof err === 'string') return scrub(err);
  if (typeof err !== 'object' || err === null) return err;

  const safe = toLogSafeError(err) as Record<string, unknown>;
  const result: Record<string, unknown> = {
    type: safe instanceof Error ? safe.name : safe.type,
  };
  for (const name of ['message', 'stack'] as const) {
    if (typeof safe[name] === 'string') result[name] = scrub(safe[name]);
  }
  for (const name of KEPT) {
    if (safe[name] !== undefined) result[name] = safe[name];
  }
  return result;
}
