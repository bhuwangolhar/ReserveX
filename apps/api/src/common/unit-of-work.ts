import type { Database } from '../db/client';
import type { Prisma } from '../generated/prisma/client';

export type Transaction = Prisma.TransactionClient;
export type DbExecutor = Database | Transaction;

export interface TransactionOptions {
  isolationLevel?: Prisma.TransactionIsolationLevel;
  /** How long to wait for a connection, in ms (Prisma default 2000). */
  maxWait?: number;
  /** How long the transaction may run before Prisma rolls it back, in ms (default 5000). */
  timeout?: number;
}

export type UnitOfWork = <T>(
  work: (tx: Transaction) => Promise<T>,
  options?: TransactionOptions,
) => Promise<T>;

export function createUnitOfWork(db: Database): UnitOfWork {
  return (work, options) => db.$transaction(work, options);
}
