import { createPool } from '../db/client';
import { createLogger } from '../common/logger';
import { checkInvariants, formatResults } from './invariants';

// Reads DATABASE_URL: the database of the running app, e.g. after a load test.
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set (see .env.example)');

const logger = createLogger({ LOG_LEVEL: 'error', NODE_ENV: 'development' });
const pool = createPool({ connectionString: url, max: 1, logger });
try {
  const results = await checkInvariants(pool);
  const broken = results.filter((result) => result.violations > 0).length;
  process.stdout.write(`${formatResults(results)}\n\n${String(broken)} invariant(s) broken\n`);
  if (broken > 0) process.exitCode = 1;
} finally {
  await pool.end();
}
