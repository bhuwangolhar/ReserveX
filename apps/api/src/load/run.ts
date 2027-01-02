import { execFile, spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { createPool } from '../db/client';
import { createLogger } from '../common/logger';
import { checkInvariants, formatResults } from '../stress/invariants';
import { explainKeyQueries } from './explain';
import { prepareLoadData, type LoadData } from './prepare';
import {
  formatReport,
  readDockerStats,
  sumPoolStats,
  type K6Summary,
  type ScenarioResult,
  type Statement,
} from './report';

const PROJECT = 'reservex-load';
const root = path.resolve(import.meta.dirname, '../../../..');
const dataDir = path.join(root, 'load/.data');

/** Throwaway values for a local stack that is deleted after each scenario. */
const stack = {
  POSTGRES_USER: 'reservex',
  POSTGRES_PASSWORD: 'load-test-only',
  POSTGRES_DB: 'reservex',
  // Their own ports, so the development stack can keep running.
  POSTGRES_HOST_PORT: '5543',
  REDIS_HOST_PORT: '6479',
  API_HOST_PORT: '3100',
  WEB_HOST_PORT: '8180',
  SMTP_HOST_PORT: '1125',
  MAILPIT_UI_PORT: '8125',
  JWT_ACCESS_SECRET: 'load-test-jwt-secret-not-used-anywhere-else',
  QR_SECRET: 'load-test-qr-secret-not-used-anywhere-else',
  FAKE_GATEWAY_SECRET: 'load-test-gateway-secret',
  PAYMENT_PROVIDER: 'fake',
  LOG_LEVEL: 'info',
  // The limits are tested elsewhere. Here they would only hide how fast the API is.
  HOLD_RATE_LIMIT_MAX: '100000000',
  MAX_ACTIVE_HOLDS_PER_USER: '3',
  HOLD_TTL_SECONDS: '600',
  DB_POOL_MAX: process.env.DB_POOL_MAX ?? '5',
};
const databaseUrl = `postgresql://${stack.POSTGRES_USER}:${stack.POSTGRES_PASSWORD}@localhost:${stack.POSTGRES_HOST_PORT}/${stack.POSTGRES_DB}`;

interface Scenario {
  name: string;
  title: string;
  script: string;
  requestNames: string[];
  cache: boolean;
}

const SCENARIOS: Scenario[] = [
  {
    name: 'browse-cache-on',
    title: 'A. Browse, cache on',
    script: 'browse.js',
    requestNames: ['events', 'event', 'seats'],
    cache: true,
  },
  {
    name: 'browse-cache-off',
    title: 'A. Browse, cache off',
    script: 'browse.js',
    requestNames: ['events', 'event', 'seats'],
    cache: false,
  },
  {
    name: 'hot-show',
    title: 'B. Hot show',
    script: 'hot-show.js',
    requestNames: ['hold', 'release'],
    cache: true,
  },
  {
    name: 'full-flow',
    title: 'C. Full flow',
    script: 'full-flow.js',
    requestNames: ['hold', 'booking', 'webhook', 'status'],
    cache: true,
  },
];

const { values: args } = parseArgs({
  options: {
    label: { type: 'string', default: 'baseline' },
    only: { type: 'string' },
    duration: { type: 'string', default: '2m' },
    pool: { type: 'string' },
  },
});
if (args.pool) stack.DB_POOL_MAX = args.pool;
if (!/^[a-z0-9-]+$/.test(args.label)) throw new Error('--label takes a-z, 0-9 and dashes');
const chosen = SCENARIOS.filter((scenario) => !args.only || scenario.name === args.only);
if (chosen.length === 0) {
  throw new Error(`--only takes one of: ${SCENARIOS.map((s) => s.name).join(', ')}`);
}

const print = (line: string) => process.stdout.write(`${line}\n`);
const exec = promisify(execFile);
const output = async (command: string, commandArgs: string[]) =>
  (await exec(command, commandArgs, { cwd: root, maxBuffer: 1024 * 1024 * 1024 })).stdout.trim();

/** Runs with its output shown, and fails when the command does. */
function show(command: string, commandArgs: string[], env: Record<string, string> = {}) {
  return new Promise<void>((resolve, reject) => {
    spawn(command, commandArgs, {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, ...stack, ...env },
    })
      .on('error', reject)
      .on('exit', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`${command} exited with ${String(code)}`));
      });
  });
}

const compose = (commandArgs: string[], env?: Record<string, string>) =>
  show(
    'docker',
    [
      'compose',
      '-p',
      PROJECT,
      '-f',
      'docker-compose.yml',
      '-f',
      'load/docker-compose.load.yml',
      ...commandArgs,
    ],
    env,
  );

async function machine(): Promise<Record<string, string>> {
  const [docker, k6, commit] = await Promise.all([
    output('docker', [
      'info',
      '--format',
      '{{.NCPU}} CPUs, {{.MemTotal}} bytes, {{.ServerVersion}}',
    ]),
    output('k6', ['version']),
    output('git', ['rev-parse', '--short', 'HEAD']),
  ]);
  return {
    Date: new Date().toISOString().slice(0, 10),
    Commit: commit,
    CPU: `${os.cpus()[0]?.model.trim() ?? 'unknown'} (${String(os.cpus().length)} threads)`,
    Memory: `${(os.totalmem() / 1024 ** 3).toFixed(1)} GiB`,
    OS: `${os.type()} ${os.release()}`,
    Docker: docker,
    k6,
    'Database pool per process': stack.DB_POOL_MAX,
    'Scenario duration': args.duration,
  };
}

async function runScenario(scenario: Scenario): Promise<{ result: ScenarioResult; plans: string }> {
  print(`\n=== ${scenario.title} ===`);
  const env = { CACHE_ENABLED: String(scenario.cache) };
  // An empty database and an empty Redis every time.
  await compose(['down', '--volumes', '--remove-orphans'], env);
  await compose(['up', '-d', '--wait', 'postgres', 'redis', 'mailpit', 'api', 'worker'], env);

  const dataFile = path.join(dataDir, 'data.json');
  const summaryFile = path.join(dataDir, `${scenario.name}.summary.json`);
  print('Preparing data...');
  await prepareLoadData({
    connectionString: databaseUrl,
    jwtSecret: stack.JWT_ACCESS_SECRET,
    outFile: dataFile,
  });

  const logger = createLogger({ LOG_LEVEL: 'error', NODE_ENV: 'production' });
  const pool = createPool({ connectionString: databaseUrl, max: 2, logger });
  try {
    await pool.query('create extension if not exists pg_stat_statements');
    await pool.query('select pg_stat_statements_reset()');
    const startedAt = new Date().toISOString();

    const containers: ScenarioResult['containers'] = {};
    let isRunning = true;
    const sampling = (async () => {
      while (isRunning) {
        const stats = await output('docker', ['stats', '--no-stream', '--format', '{{json .}}']);
        readDockerStats(stats, containers, `${PROJECT}-`);
        await new Promise((resolve) => setTimeout(resolve, 3_000));
      }
    })();

    try {
      await show(
        'k6',
        ['run', '--quiet', '--no-usage-report', path.join('load/k6', scenario.script)],
        {
          BASE_URL: `http://127.0.0.1:${stack.API_HOST_PORT}`,
          // k6 resolves relative paths from the script's folder.
          DATA_FILE: dataFile.replaceAll('\\', '/'),
          SUMMARY_FILE: summaryFile.replaceAll('\\', '/'),
          DURATION: args.duration,
          GATEWAY_SECRET: stack.FAKE_GATEWAY_SECRET,
        },
      );
    } finally {
      isRunning = false;
      await sampling;
    }

    const { rows: statements } = await pool.query<Statement>(
      `select calls::int as calls, total_exec_time as "totalMs", mean_exec_time as "meanMs",
              100 * total_exec_time / sum(total_exec_time) over () as share, query
       from pg_stat_statements
       where dbid = (select oid from pg_database where datname = current_database())
         and query not ilike '%pg_stat_statements%'
       order by total_exec_time desc limit 8`,
    );
    const invariants = await checkInvariants(pool);
    const { rows } = await pool.query<{ count: number }>(
      `select count(*)::int as count from bookings where status = 'confirmed'`,
    );
    const data = JSON.parse(await readFile(dataFile, 'utf8')) as LoadData;
    const plans = await explainKeyQueries(pool, data);

    // Lets the last pool report be written.
    await new Promise((resolve) => setTimeout(resolve, 6_000));
    const logs = await output('docker', [
      'compose',
      '-p',
      PROJECT,
      'logs',
      '--no-log-prefix',
      '--since',
      startedAt,
      'api',
    ]);

    return {
      plans,
      result: {
        name: scenario.name,
        title: scenario.title,
        requestNames: scenario.requestNames,
        summary: JSON.parse(await readFile(summaryFile, 'utf8')) as K6Summary,
        containers,
        pool: sumPoolStats(logs.split('\n')),
        statements,
        bookingsConfirmed: rows[0]!.count,
        invariantsBroken: invariants.filter((item) => item.violations > 0).length,
        invariants: formatResults(invariants),
      },
    };
  } finally {
    await pool.end();
  }
}

await mkdir(dataDir, { recursive: true });
const about = await machine();
// The worker has its own image; without this a later run would reuse the old one.
await compose(['build', 'api', 'worker']);

const results: ScenarioResult[] = [];
let plans = '';
try {
  for (const scenario of chosen) {
    const run = await runScenario(scenario);
    results.push(run.result);
    // Scenario C leaves the most realistic data behind.
    plans = run.plans;
  }
} finally {
  await compose(['down', '--volumes', '--remove-orphans']);
}

const name = args.only ? `${args.label}-${args.only}` : args.label;
const file = path.join(root, 'docs/load-tests', `${name}.md`);
await mkdir(path.dirname(file), { recursive: true });
await writeFile(file, formatReport({ label: name, machine: about, results, plans }));
print(`\nWrote ${path.relative(root, file)}`);

const broken = results.reduce((sum, result) => sum + result.invariantsBroken, 0);
if (broken > 0) {
  print(`FAILED: ${String(broken)} invariant(s) broken. See the report.`);
  process.exitCode = 1;
}
