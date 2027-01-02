import { createDb, createPool } from '../db/client';
import { getTestDatabaseUrl } from './database-url';
import { buildSilentLogger } from './helpers';

export function createTestDatabase(connectionString = getTestDatabaseUrl()) {
  const pool = createPool({
    connectionString,
    max: 5,
    logger: buildSilentLogger(),
  });

  return {
    pool,
    db: createDb(pool),
    async reset(): Promise<void> {
      const { rows } = await pool.query<{ tablename: string }>(
        "select tablename from pg_tables where schemaname = 'public' and tablename <> '_prisma_migrations'",
      );
      if (rows.length === 0) return;
      const tables = rows.map((row) => `"${row.tablename}"`).join(', ');
      await pool.query(`truncate table ${tables} restart identity cascade`);
    },
    close: () => pool.end(),
  };
}
