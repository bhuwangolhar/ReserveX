import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import type { Logger } from 'pino';
import { PrismaClient } from '../generated/prisma/client';

export interface PoolOptions {
  connectionString: string;
  max: number;
  logger: Logger;
}

export function createPool({ connectionString, max, logger }: PoolOptions): Pool {
  const pool = new Pool({
    connectionString,
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
  // Without this listener, a dropped idle connection (database restart) crashes the process.
  pool.on('error', (err) => {
    logger.error({ err }, 'Idle database connection error');
  });
  return pool;
}

/** Prisma borrows connections from our pool, so one limit covers ORM queries and readiness. */
export function createDb(pool: Pool): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg(pool) });
}

export type Database = PrismaClient;
