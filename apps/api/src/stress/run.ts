import type { AddressInfo } from 'node:net';
import { parseArgs } from 'node:util';
import { createApp } from '../app';
import { createLogger } from '../common/logger';
import { createFakePaymentGateway } from '../common/payments/fake-payment-gateway';
import { createDb, createPool } from '../db/client';
import { runMigrations } from '../db/run-migrations';
import { createJobHandlers } from '../jobs';
import { RECONCILE_JOB, REFUND_JOB } from '../modules/bookings';
import { HOLD_SWEEP_JOB } from '../modules/holds';
import { createTestDatabase } from '../test/database';
import { getTestDatabaseUrl, withDatabaseName } from '../test/database-url';
import { ensureDatabase } from '../test/ensure-database';
import { buildTestEnv } from '../test/helpers';
import { createClient } from './client';
import { checkInvariants, formatResults, type InvariantResult } from './invariants';
import { createRandom } from './random';
import { createVirtualUser, type Shared } from './virtual-user';
import { createWorld } from './world';

const print = (line = '') => process.stdout.write(`${line}\n`);

function options() {
  const { values } = parseArgs({
    options: {
      users: { type: 'string', default: '30' },
      operations: { type: 'string', default: '2000' },
      shows: { type: 'string', default: '6' },
      seed: { type: 'string', default: String(Math.floor(Math.random() * 1_000_000)) },
    },
  });
  const number = (name: keyof typeof values, min: number) => {
    const value = Number(values[name]);
    if (!Number.isInteger(value) || value < min) {
      throw new Error(`--${name} must be a whole number of at least ${String(min)}`);
    }
    return value;
  };
  return {
    users: number('users', 1),
    operations: number('operations', 1),
    shows: number('shows', 2),
    seed: number('seed', 0),
  };
}

const { users, operations, shows, seed } = options();
print(
  `Stress run: ${String(users)} users, ${String(operations)} operations, ${String(shows)} shows, seed ${String(seed)}`,
);

// A database of its own: it is emptied, and must not be the one the tests or development use.
const url = withDatabaseName(getTestDatabaseUrl(), 'reservex_stress_test');
await ensureDatabase(url);
await runMigrations(url);
const database = createTestDatabase(url);
await database.reset();

const errorLines: string[] = [];
const logger = createLogger(
  { LOG_LEVEL: 'error', NODE_ENV: 'test' },
  { write: (line: string) => errorLines.push(line) },
);
const pool = createPool({ connectionString: url, max: 20, logger });
const db = createDb(pool);
const env = buildTestEnv({ HOLD_RATE_LIMIT_MAX: 1_000_000 });
const gateway = createFakePaymentGateway();
const server = createApp({ env, logger, db, gateway }).listen(0);
const client = createClient({
  baseUrl: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`,
  jwtSecret: env.JWT_ACCESS_SECRET,
  gateway,
});
const jobs = createJobHandlers({ db, logger, gateway, qrSecret: env.QR_SECRET });
const world = await createWorld(db, database.pool, { users, shows });

const shared: Shared = {
  world,
  client,
  pool,
  gateway,
  seatsByShow: new Map(),
  admissions: new Map(),
  failures: [],
};
for (const showId of world.showIds) {
  const { rows } = await pool.query<{ seat_id: string }>(
    'select seat_id from show_seats where show_id = $1 order by seat_id',
    [showId],
  );
  shared.seatsByShow.set(
    showId,
    rows.map((row) => row.seat_id),
  );
}

/** What happens behind the users' backs: the sweeper, reconciliation and refunds. */
const random = createRandom(seed);
async function background(): Promise<void> {
  await jobs[HOLD_SWEEP_JOB]!({});
  // Reconciliation only looks at orders over a minute old.
  await pool.query(
    `update payments set created_at = now() - interval '2 minutes'
     where status in ('created', 'failed')`,
  );
  await jobs[RECONCILE_JOB]!({});

  const { rows } = await pool.query<{
    id: string;
    refundId: string | null;
    paymentId: string;
    status: string;
    bookingId: string;
  }>(
    `select r.id, r.provider_refund_id as "refundId", p.provider_payment_id as "paymentId",
            r.status, p.booking_id as "bookingId"
     from refunds r join payments p on p.id = r.payment_id
     where r.status <> 'processed' order by r.created_at limit 50`,
  );
  // One admin retry per pass: admin requests are rate limited per address.
  const rejected = rows.find((refund) => refund.status === 'failed');
  if (rejected) {
    await client.call(world.admin, 'POST', `/admin/bookings/${rejected.bookingId}/refund`);
  }
  for (const refund of rows) {
    if (refund.status === 'failed') continue;
    if (!refund.refundId) {
      await jobs[REFUND_JOB]!({ refundId: refund.id });
    } else {
      const event = random.chance(0.9) ? 'refund.processed' : 'refund.failed';
      await client.webhook(`evt_${crypto.randomUUID()}`, event, {
        refund: { entity: { id: refund.refundId, payment_id: refund.paymentId } },
      });
    }
  }
}

const broken = new Map<string, InvariantResult>();
let checks = 0;
async function check(): Promise<InvariantResult[]> {
  const results = await checkInvariants(database.pool);
  checks += 1;
  for (const result of results) {
    if (result.violations > 0 && !broken.has(result.name)) broken.set(result.name, result);
  }
  return results;
}

let started = 0;
let isCancelled = false;
let isDone = false;
const startedAt = Date.now();

async function userLoop(index: number): Promise<void> {
  const user = createVirtualUser(shared, world.customers[index]!, createRandom(seed + index + 1));
  while (started < operations) {
    started += 1;
    if (!isCancelled && started > operations / 2) {
      isCancelled = true;
      const reply = await client.call(
        world.admin,
        'POST',
        `/admin/events/${world.doomedEventId}/cancel`,
      );
      if (reply.status !== 200) {
        shared.failures.push(`Cancelling the event answered ${String(reply.status)}`);
      }
    }
    await user.step().catch((error: unknown) => {
      shared.failures.push(`A user action threw: ${String(error)}`);
    });
  }
}

async function backgroundLoop(): Promise<void> {
  while (!isDone) {
    await background().catch((error: unknown) => {
      shared.failures.push(`A background job threw: ${String(error)}`);
    });
    await check();
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

try {
  const running = backgroundLoop();
  await Promise.all(world.customers.map((_, index) => userLoop(index)));
  isDone = true;
  await running;
  // Once more with nothing else going on, after the last refunds have been dealt with.
  await background();
  await background();
  const results = await check();

  const { rows } = await database.pool.query<{ what: string; count: number }>(
    `select 'bookings ' || status as what, count(*)::int as count from bookings group by status
     union all
     select 'refunds: ' || reason, count(*)::int from refunds group by reason
     union all
     select 'tickets ' || status, count(*)::int from tickets group by status
     order by 1`,
  );
  const requests = [...client.statuses.values()].reduce((sum, count) => sum + count, 0);
  print(`\n${String(requests)} requests in ${((Date.now() - startedAt) / 1000).toFixed(1)} s`);
  for (const [key, count] of [...client.statuses].sort())
    print(`  ${String(count).padStart(6)}  ${key}`);
  print('\nWhat the run produced');
  for (const { what, count } of rows) print(`  ${String(count).padStart(6)}  ${what}`);

  const admittedTwice = [...shared.admissions.values()].filter((count) => count > 1).length;
  if (admittedTwice > 0) shared.failures.push(`${String(admittedTwice)} ticket(s) admitted twice`);
  if (client.serverErrors.length > 0) {
    shared.failures.push(
      `${String(client.serverErrors.length)} request(s) answered 5xx, first: ${client.serverErrors[0]!}`,
    );
  }
  if (errorLines.length > 0) {
    shared.failures.push(`${String(errorLines.length)} error log(s), first: ${errorLines[0]!}`);
  }
  // A run that sold nothing proves nothing.
  if (!rows.some((row) => row.what === 'bookings confirmed' || row.what === 'bookings refunded')) {
    shared.failures.push('No booking was ever paid for: run more operations');
  }

  // Violations seen during the run count, even if they had gone by the end.
  print(`\nInvariants, checked ${String(checks)} times`);
  print(formatResults(results.map((result) => broken.get(result.name) ?? result)));
  for (const failure of shared.failures) print(`  FAIL  ${failure}`);

  const failed = broken.size + shared.failures.length;
  print(
    failed === 0
      ? '\nPASSED: 0 violations'
      : `\nFAILED. Run again with --seed ${String(seed)} (same choices, though timing can differ)`,
  );
  if (failed > 0) process.exitCode = 1;
} finally {
  isDone = true;
  server.close();
  server.closeAllConnections();
  await pool.end();
  await database.close();
}
