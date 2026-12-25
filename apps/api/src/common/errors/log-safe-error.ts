interface DriverCause {
  originalCode?: unknown;
  originalMessage?: unknown;
  table?: unknown;
}

interface PrismaErrorShape {
  code?: unknown;
  meta?: { driverAdapterError?: { cause?: DriverCause } };
}

interface PgErrorFields {
  code?: unknown;
  constraint?: unknown;
  table?: unknown;
}

function safeDatabaseError(fields: Record<string, unknown>): Error {
  const safe = new Error('Database query failed');
  safe.name = 'DatabaseError';
  return Object.assign(safe, fields);
}

/** Postgres quotes the constraint name in its message; nothing else from the message is kept. */
function constraintName(message: unknown): string | undefined {
  return typeof message === 'string' ? /constraint "([a-z0-9_]+)"/.exec(message)?.[1] : undefined;
}

/**
 * Prisma puts call arguments in the error message and Postgres row values in `meta`, and pg puts
 * them in `detail`. None may reach the logs, so keep only fields that cannot contain user data.
 */
export function toLogSafeError(err: unknown): unknown {
  if (!(err instanceof Error)) return err;

  if (err.name.startsWith('PrismaClient')) {
    const { code: prismaCode, meta } = err as PrismaErrorShape;
    const cause = meta?.driverAdapterError?.cause;
    return safeDatabaseError({
      prismaCode,
      code: cause?.originalCode,
      constraint: constraintName(cause?.originalMessage),
      table: cause?.table,
    });
  }

  if ('severity' in err && 'code' in err) {
    const { code, constraint, table } = err as PgErrorFields;
    return safeDatabaseError({ code, constraint, table });
  }

  return err;
}
