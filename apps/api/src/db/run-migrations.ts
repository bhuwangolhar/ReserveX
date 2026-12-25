import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { promisify } from 'node:util';
import { Client } from 'pg';

const run = promisify(execFile);
const MIGRATION_LOCK_KEY = 727_001;

/** The folder holding prisma.config.ts: two levels up from src/db, one up from dist. */
function findApiRoot(from: string): string {
  if (existsSync(path.join(from, 'prisma.config.ts'))) return from;
  const parent = path.dirname(from);
  if (parent === from) throw new Error('prisma.config.ts not found');
  return findApiRoot(parent);
}

/** Prisma 7 has no migrate function to call, so run its CLI. */
async function migrateDeploy(connectionString: string): Promise<void> {
  const apiRoot = findApiRoot(import.meta.dirname);
  const cli = createRequire(import.meta.url).resolve('prisma/build/index.js');
  try {
    await run(process.execPath, [cli, 'migrate', 'deploy'], {
      cwd: apiRoot,
      env: {
        ...process.env,
        DATABASE_DIRECT_URL: connectionString,
        CHECKPOINT_DISABLE: '1',
        PRISMA_HIDE_UPDATE_MESSAGE: '1',
      },
      timeout: 120_000,
    });
  } catch (error) {
    const { stdout = '', stderr = '' } = error as { stdout?: string; stderr?: string };
    const output = `${stdout}\n${stderr}`.replaceAll(connectionString, '[database url]').trim();
    // No `cause`: the original error carries the unredacted output.
    // eslint-disable-next-line preserve-caught-error
    throw new Error(`prisma migrate deploy failed:\n${output}`);
  }
}

/** Needs a direct (unpooled) connection: the advisory lock belongs to one database session. */
export async function runMigrations(connectionString: string): Promise<void> {
  const client = new Client({ connectionString, connectionTimeoutMillis: 30_000 });
  client.on('error', () => undefined); // The failing query below already rejects.
  await client.connect();
  try {
    await client.query("set lock_timeout = '30s'");
    await client.query('select pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    try {
      await migrateDeploy(connectionString);
    } finally {
      await client.query('select pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
    }
  } finally {
    await client.end();
  }
}
