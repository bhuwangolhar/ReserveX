/** Turns what a run collected into the Markdown file that gets committed. */

export interface Percentiles {
  'p(50)': number;
  'p(95)': number;
  'p(99)': number;
  max: number;
}

export interface K6Summary {
  metrics: Record<string, { values: Record<string, number> } | undefined>;
}

export interface PoolStats {
  acquires: number;
  totalWaitMs: number;
  maxWaitMs: number;
  maxWaiting: number;
}

export interface Statement {
  calls: number;
  totalMs: number;
  meanMs: number;
  share: number;
  query: string;
}

export interface ScenarioResult {
  name: string;
  title: string;
  requestNames: string[];
  summary: K6Summary;
  /** Highest value seen per container. */
  containers: Record<string, { cpuPercent: number; memoryMiB: number }>;
  pool: PoolStats;
  statements: Statement[];
  bookingsConfirmed: number;
  invariantsBroken: number;
  invariants: string;
}

const round = (value: number | undefined, digits = 1) =>
  value === undefined ? 'n/a' : value.toFixed(digits);

/** Sums the reports the API wrote while the scenario ran. */
export function sumPoolStats(logLines: string[]): PoolStats {
  const total: PoolStats = { acquires: 0, totalWaitMs: 0, maxWaitMs: 0, maxWaiting: 0 };
  for (const line of logLines) {
    if (!line.includes('Database pool stats')) continue;
    const report = JSON.parse(line.slice(line.indexOf('{'))) as PoolStats;
    total.acquires += report.acquires;
    total.totalWaitMs += report.totalWaitMs;
    total.maxWaitMs = Math.max(total.maxWaitMs, report.maxWaitMs);
    total.maxWaiting = Math.max(total.maxWaiting, report.maxWaiting);
  }
  return total;
}

/** One line of `docker stats --format '{{json .}}'`. */
export function readDockerStats(
  output: string,
  into: ScenarioResult['containers'],
  prefix: string,
): void {
  for (const line of output.split('\n')) {
    if (!line.startsWith('{')) continue;
    const row = JSON.parse(line) as { Name: string; CPUPerc: string; MemUsage: string };
    if (!row.Name.startsWith(prefix)) continue;
    const service = row.Name.slice(prefix.length).replace(/-\d+$/, '');
    const [, amount = '0', unit = 'MiB'] = /^([\d.]+)\s*([KMG]iB)/.exec(row.MemUsage) ?? [];
    const memoryMiB = Number(amount) * (unit === 'GiB' ? 1024 : unit === 'KiB' ? 1 / 1024 : 1);
    const seen = into[service] ?? { cpuPercent: 0, memoryMiB: 0 };
    into[service] = {
      cpuPercent: Math.max(seen.cpuPercent, Number.parseFloat(row.CPUPerc) || 0),
      memoryMiB: Math.max(seen.memoryMiB, memoryMiB),
    };
  }
}

function headline({ summary }: ScenarioResult) {
  const duration = summary.metrics.http_req_duration?.values;
  return {
    requests: summary.metrics.http_reqs?.values.count,
    perSecond: summary.metrics.http_reqs?.values.rate,
    p50: duration?.['p(50)'],
    p95: duration?.['p(95)'],
    p99: duration?.['p(99)'],
    errorRate: (summary.metrics.http_req_failed?.values.rate ?? 0) * 100,
    conflicts: summary.metrics.conflicts?.values.count ?? 0,
    checks: (summary.metrics.checks?.values.rate ?? 0) * 100,
    dropped: summary.metrics.dropped_iterations?.values.count ?? 0,
  };
}

/** Average wait for a pool connection above which the pool counts as a bottleneck. */
const POOL_WAIT_LIMIT_MS = 5;
/** `docker stats` counts one core as 100%; Node runs our code on one. */
const ONE_CORE_PERCENT = 90;

/** What this run's numbers point at, by fixed rules, so nothing is typed in by hand. */
function findings({ title, pool, containers, statements }: ScenarioResult): string {
  const notes: string[] = [];
  const averageWait = pool.totalWaitMs / Math.max(1, pool.acquires);
  notes.push(
    averageWait >= POOL_WAIT_LIMIT_MS
      ? `queries wait for a database connection (average ${round(averageWait)} ms, queue up to ${String(pool.maxWaiting)})`
      : `the connection pool keeps up (average wait ${round(averageWait, 2)} ms)`,
  );
  const api = containers.api?.cpuPercent ?? 0;
  if (api >= ONE_CORE_PERCENT) notes.push(`the API used a full core (peak ${round(api, 0)}%)`);
  const [top] = statements;
  if (top) {
    notes.push(
      `the costliest statement is ${round(top.share)}% of database time at ${round(top.meanMs, 2)} ms a call`,
    );
  }
  return `- **${title}:** ${notes.join('; ')}.`;
}

/** Tables each plan reads from end to end. */
function sequentialScans(plans: string): string {
  const tables = [...new Set([...plans.matchAll(/Seq Scan on (\w+)/g)].map((match) => match[1]))];
  return tables.length === 0
    ? 'No query plan below reads a whole table.'
    : `Read from end to end in the query plans below: ${tables.join(', ')}.`;
}

function section(result: ScenarioResult): string {
  const { pool, containers, statements } = result;
  const total = headline(result);
  const byName = result.requestNames.map((name) => {
    const values = result.summary.metrics[`http_req_duration{name:${name}}`]?.values;
    return `| ${name} | ${round(values?.['p(50)'])} | ${round(values?.['p(95)'])} | ${round(values?.['p(99)'])} |`;
  });
  return `## ${result.title}

${String(total.requests ?? 0)} requests, ${String(total.conflicts)} conflicts (409, expected), ${round(total.checks, 2)}% of checks passed, ${String(total.dropped)} iterations k6 could not start in time.

| Request | p50 ms | p95 ms | p99 ms |
| --- | --- | --- | --- |
${byName.join('\n')}

| Container | Peak CPU % | Peak memory MiB |
| --- | --- | --- |
${Object.entries(containers)
  .map(([name, peak]) => `| ${name} | ${round(peak.cpuPercent, 0)} | ${round(peak.memoryMiB, 0)} |`)
  .join('\n')}

Database pool: ${String(pool.acquires)} connections taken, average wait ${round(pool.totalWaitMs / Math.max(1, pool.acquires), 2)} ms, longest ${round(pool.maxWaitMs)} ms, longest queue ${String(pool.maxWaiting)}.

Statements by total time (pg_stat_statements):

| Share % | Calls | Mean ms | Statement |
| --- | --- | --- | --- |
${statements
  .map(
    (row) =>
      `| ${round(row.share)} | ${String(row.calls)} | ${round(row.meanMs, 3)} | \`${row.query.replace(/\s+/g, ' ').replace(/\|/g, '\\|').slice(0, 140)}\` |`,
  )
  .join('\n')}

Invariants after the run: ${String(result.invariantsBroken)} broken, ${String(result.bookingsConfirmed)} confirmed bookings.

\`\`\`text
${result.invariants}
\`\`\``;
}

export function formatReport({
  label,
  machine,
  results,
  plans,
}: {
  label: string;
  machine: Record<string, string>;
  results: ScenarioResult[];
  plans: string;
}): string {
  const rows = results.map((result) => {
    const total = headline(result);
    return `| ${result.title} | ${round(total.perSecond)} | ${round(total.p50)} | ${round(total.p95)} | ${round(total.p99)} | ${round(total.errorRate, 2)} | ${String(result.invariantsBroken)} |`;
  });
  return `# Load test results: ${label}

Written by \`npm run load\`. Do not edit by hand.

## Machine

${Object.entries(machine)
  .map(([name, value]) => `- ${name}: ${value}`)
  .join('\n')}

k6, the API, PostgreSQL and Redis share this machine, so they compete for its CPU.

## Summary

Errors are responses other than success or 409. Times are in milliseconds.

| Scenario | Requests/s | p50 | p95 | p99 | Errors % | Broken invariants |
| --- | --- | --- | --- | --- | --- | --- |
${rows.join('\n')}

## Findings

${results.map(findings).join('\n')}

${sequentialScans(plans)}

${results.map(section).join('\n\n')}

## Query plans

${plans}
`;
}
