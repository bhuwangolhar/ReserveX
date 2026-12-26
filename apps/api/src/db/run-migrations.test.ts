import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getTestDatabaseUrl, withDatabaseName } from '../test/database-url';
import { dropDatabase, ensureDatabase } from '../test/ensure-database';
import { runMigrations } from './run-migrations';

const url = withDatabaseName(getTestDatabaseUrl(), 'reservex_migrations_test');
const migrationsDir = path.join(import.meta.dirname, '../../prisma/migrations');

async function countApplied(): Promise<number | undefined> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query<{ count: number }>(
      'select count(*)::int as count from _prisma_migrations where finished_at is not null',
    );
    return rows[0]?.count;
  } finally {
    await client.end();
  }
}

async function countOnDisk(): Promise<number> {
  const entries = await readdir(migrationsDir, { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory()).length;
}

// Each run starts the Prisma CLI, which takes several seconds on Windows.
const SLOW = 60_000;

beforeAll(async () => {
  await dropDatabase(url);
  await ensureDatabase(url);
}, SLOW);
afterAll(() => dropDatabase(url));

describe('runMigrations', { timeout: SLOW }, () => {
  it('applies each migration once when two instances boot together', async () => {
    await Promise.all([runMigrations(url), runMigrations(url)]);
    expect(await countApplied()).toBe(await countOnDisk());
  });

  it('is a no-op when everything is already applied', async () => {
    await runMigrations(url);
    expect(await countApplied()).toBe(await countOnDisk());
  });
});
