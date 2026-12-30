/** Reads the reports that report.ts writes and sets two of them side by side. */

export interface ScenarioFigures {
  perSecond: string;
  p50: string;
  p95: string;
  p99: string;
  errors: string;
  broken: string;
  poolWait: string;
}

export interface ParsedReport {
  machine: Record<string, string>;
  scenarios: Map<string, ScenarioFigures>;
}

const START = '<!-- prettier-ignore-start -->\n<!-- load-results -->';
const END = '<!-- /load-results -->\n<!-- prettier-ignore-end -->';

/** The text under one `## ` heading. */
function sectionOf(markdown: string, title: string): string {
  const start = markdown.indexOf(`\n## ${title}\n`);
  if (start === -1) return '';
  const end = markdown.indexOf('\n## ', start + 1);
  return markdown.slice(start, end === -1 ? undefined : end);
}

export function parseReport(markdown: string): ParsedReport {
  const text = markdown.replace(/\r\n/g, '\n');
  const machine = Object.fromEntries(
    [...sectionOf(text, 'Machine').matchAll(/^- ([^:]+): (.*)$/gm)].map((match) => [
      match[1]!,
      match[2]!,
    ]),
  );
  const scenarios = new Map<string, ScenarioFigures>();
  for (const line of sectionOf(text, 'Summary').split('\n')) {
    const cells = line.split('|').map((cell) => cell.trim());
    const [, title, perSecond, p50, p95, p99, errors, broken] = cells;
    if (!title || !broken || title === 'Scenario' || title.startsWith('---')) continue;
    const poolWait = /average wait ([\d.]+) ms/.exec(sectionOf(text, title))?.[1] ?? 'n/a';
    scenarios.set(title, {
      perSecond: perSecond!,
      p50: p50!,
      p95: p95!,
      p99: p99!,
      errors: errors!,
      broken,
      poolWait,
    });
  }
  if (scenarios.size === 0) throw new Error('No summary table found in the report');
  return { machine, scenarios };
}

const COLUMNS: [string, keyof ScenarioFigures][] = [
  ['Requests/s', 'perSecond'],
  ['p50 ms', 'p50'],
  ['p95 ms', 'p95'],
  ['p99 ms', 'p99'],
  ['Errors %', 'errors'],
  ['Pool wait ms', 'poolWait'],
];

function table(header: string[], rows: string[][]): string {
  return [header, header.map(() => '---'), ...rows]
    .map((cells) => `| ${cells.join(' | ')} |`)
    .join('\n');
}

export function formatComparison({
  before,
  after,
  biggerPool,
}: {
  before: ParsedReport;
  after: ParsedReport;
  biggerPool: ParsedReport;
}): string {
  for (const other of [after, biggerPool]) {
    if (other.machine.CPU !== before.machine.CPU) {
      throw new Error('These reports come from different machines, so they cannot be compared');
    }
  }
  const rows = [...before.scenarios].map(([title, old]) => {
    const now = after.scenarios.get(title);
    if (!now) throw new Error(`The "after" report has no scenario "${title}"`);
    return [title, ...COLUMNS.map(([, key]) => `${old[key]} → ${now[key]}`)];
  });
  const poolRows = [
    [after, after.machine['Database pool per process']],
    [biggerPool, biggerPool.machine['Database pool per process']],
  ] as const;
  const broken = [before, after, biggerPool]
    .flatMap((report) => [...report.scenarios.values()])
    .reduce((sum, figures) => sum + Number(figures.broken), 0);
  const { CPU, Memory, Docker, Date: date } = after.machine;

  return `k6 against the local Docker stack, ${date ?? ''}. Machine: ${CPU ?? ''}, ${Memory ?? ''} RAM; Docker ${Docker ?? ''}. k6 shares the machine with the services.

Before → after the changes in [docs/performance.md](docs/performance.md):

${table(['Scenario', ...COLUMNS.map(([name]) => name)], rows)}

Hot show with a bigger connection pool:

${table(
  ['Pool per process', ...COLUMNS.map(([name]) => name)],
  poolRows.map(([report, size]) => {
    const figures = report.scenarios.get('B. Hot show');
    if (!figures) throw new Error('A report has no "B. Hot show" scenario');
    return [size ?? 'n/a', ...COLUMNS.map(([, key]) => figures[key])];
  }),
)}

Broken invariants across these runs: ${String(broken)}. Full reports: [docs/load-tests](docs/load-tests).`;
}

/** Replaces what is between the markers. Prettier leaves that part alone. */
export function insertIntoReadme(readme: string, comparison: string): string {
  const text = readme.replace(/\r\n/g, '\n');
  const start = text.indexOf(START);
  const end = text.indexOf(END);
  if (start === -1 || end === -1) throw new Error('README.md has no load-results markers');
  return `${text.slice(0, start)}${START}\n\n${comparison}\n\n${text.slice(end)}`;
}
