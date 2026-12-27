import type { DbExecutor } from '../unit-of-work';

export interface KeyedRequest {
  userId: string;
  key: string;
  method: string;
  path: string;
  requestHash: string;
}

export interface StoredKey {
  requestHash: string;
  status: 'in_progress' | 'completed';
  responseStatus: number | null;
  responseBody: unknown;
}

/** idempotency_keys. All times come from the database clock. */
export function createIdempotencyRepository(db: DbExecutor) {
  return {
    /**
     * True if this request now owns the key. One statement, so two identical requests cannot both
     * win. A key past its expiry is free again, and so is one left 'in_progress' for a minute by a
     * process that died, for the same request only.
     */
    async claim({ userId, key, method, path, requestHash }: KeyedRequest): Promise<boolean> {
      const rows = await db.$queryRaw<unknown[]>`
        insert into idempotency_keys as k (user_id, key, method, path, request_hash, expires_at)
        values (${userId}::uuid, ${key}, ${method}, ${path}, ${requestHash},
                now() + interval '24 hours')
        on conflict (user_id, key) do update
          set method = excluded.method, path = excluded.path,
              request_hash = excluded.request_hash, status = 'in_progress',
              response_status = null, response_body = null,
              created_at = now(), expires_at = excluded.expires_at
          where k.expires_at < now()
             or (k.status = 'in_progress' and k.request_hash = excluded.request_hash
                 and k.created_at < now() - interval '60 seconds')
        returning 1 as claimed`;
      return rows.length === 1;
    },

    async find(userId: string, key: string): Promise<StoredKey | undefined> {
      const [row] = await db.$queryRaw<StoredKey[]>`
        select request_hash as "requestHash", status, response_status as "responseStatus",
               response_body as "responseBody"
        from idempotency_keys where user_id = ${userId}::uuid and key = ${key}`;
      return row;
    },

    async complete(userId: string, key: string, status: number, body: unknown): Promise<void> {
      await db.$executeRaw`
        update idempotency_keys
        set status = 'completed', response_status = ${status}::int,
            response_body = ${JSON.stringify(body)}::jsonb
        where user_id = ${userId}::uuid and key = ${key} and status = 'in_progress'`;
    },

    async forget(userId: string, key: string): Promise<void> {
      await db.$executeRaw`
        delete from idempotency_keys
        where user_id = ${userId}::uuid and key = ${key} and status = 'in_progress'`;
    },

    deleteExpired(): Promise<number> {
      return db.$executeRaw`delete from idempotency_keys where expires_at < now()`;
    },
  };
}
