import { toLogSafeError } from '../common/errors/log-safe-error';
import { createLogger } from '../common/logger';
import { loadEnvOrExit } from '../config/load-env';
import { createDb, createPool } from './client';
import { seedDatabase } from './seeds/seed-database';

const env = loadEnvOrExit();
const logger = createLogger(env);
const adminPassword = env.SEED_ADMIN_PASSWORD;

if (!adminPassword) {
  logger.fatal('Seeding needs SEED_ADMIN_PASSWORD (at least 12 characters)');
  process.exit(1);
}

// Only for the demo: `npm run db:reset-demo` passes it.
const reset = process.argv.includes('--reset');
const pool = createPool({ connectionString: env.DATABASE_URL, max: 1, logger });

try {
  await seedDatabase(createDb(pool), { adminPassword, reset });
  logger.info(reset ? 'Demo data reset and seeded' : 'Database seeded');
} catch (err) {
  logger.fatal({ err: toLogSafeError(err) }, 'Seeding failed');
  process.exitCode = 1;
} finally {
  await pool.end();
}
