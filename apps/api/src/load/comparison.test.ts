import { describe, expect, it } from 'vitest';
import { formatComparison, insertIntoReadme, parseReport } from './comparison';
import { formatReport, type ScenarioResult } from './report';

/** Written by the real formatter, so a change to it that breaks the reader fails here. */
function report(p95: number, pool: string, cpu = 'test cpu') {
  const result: ScenarioResult = {
    name: 'hot-show',
    title: 'B. Hot show',
    requestNames: ['hold'],
    summary: {
      metrics: {
        http_reqs: { values: { rate: 100, count: 200 } },
        http_req_duration: { values: { 'p(50)': 5, 'p(95)': p95, 'p(99)': 90 } },
      },
    },
    containers: {},
    pool: { acquires: 10, totalWaitMs: 30, maxWaitMs: 9, maxWaiting: 2 },
    statements: [],
    bookingsConfirmed: 0,
    invariantsBroken: 0,
    invariants: '',
  };
  return parseReport(
    formatReport({
      label: 'x',
      machine: { CPU: cpu, 'Database pool per process': pool },
      results: [result],
      plans: '',
    }),
  );
}

describe('before and after', () => {
  it('sets the figures of the two runs side by side', () => {
    const text = formatComparison({
      before: report(80, '5'),
      after: report(20, '5'),
      biggerPool: report(25, '10'),
    });

    expect(text).toContain(
      '| B. Hot show | 100.0 → 100.0 | 5.0 → 5.0 | 80.0 → 20.0 | 90.0 → 90.0 | 0.00 → 0.00 | 3.00 → 3.00 |',
    );
    expect(text).toContain('| 10 | 100.0 | 5.0 | 25.0 | 90.0 | 0.00 | 3.00 |');
    expect(text).toContain('Broken invariants across these runs: 0.');
  });

  it('refuses to compare runs from different machines', () => {
    expect(() =>
      formatComparison({
        before: report(80, '5'),
        after: report(20, '5', 'other cpu'),
        biggerPool: report(25, '10'),
      }),
    ).toThrow('different machines');
  });

  it('replaces only what is between the markers, however often it runs', () => {
    const readme =
      '# T\r\n\r\n<!-- prettier-ignore-start -->\r\n<!-- load-results -->\r\nold\r\n<!-- /load-results -->\r\n<!-- prettier-ignore-end -->\r\n\r\nafter\r\n';

    const once = insertIntoReadme(readme, 'new');

    expect(once).toContain('<!-- load-results -->\n\nnew\n\n<!-- /load-results -->');
    expect(once).not.toContain('old');
    expect(once.endsWith('after\n')).toBe(true);
    expect(insertIntoReadme(once, 'new')).toBe(once);
  });
});
