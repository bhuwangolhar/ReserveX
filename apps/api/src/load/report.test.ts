import { describe, expect, it } from 'vitest';
import { formatReport, readDockerStats, sumPoolStats, type ScenarioResult } from './report';

describe('load report', () => {
  it('adds up pool reports from the API log', () => {
    const line = (acquires: number, maxWaitMs: number) =>
      `api-1  | {"level":30,"acquires":${String(acquires)},"totalWaitMs":10,"maxWaitMs":${String(maxWaitMs)},"maxWaiting":2,"msg":"Database pool stats"}`;
    expect(sumPoolStats([line(5, 40), 'something else', line(7, 9)])).toEqual({
      acquires: 12,
      totalWaitMs: 20,
      maxWaitMs: 40,
      maxWaiting: 2,
    });
  });

  it('keeps the peak per container of this project only', () => {
    const row = (Name: string, CPUPerc: string, MemUsage: string) =>
      JSON.stringify({ Name, CPUPerc, MemUsage });
    const peaks: ScenarioResult['containers'] = {};
    readDockerStats(
      [row('reservex-load-api-1', '80.5%', '120MiB / 384MiB'), row('other-1', '99%', '1GiB / 2GiB')]
        .concat(row('reservex-load-api-1', '12%', '0.5GiB / 1GiB'))
        .join('\n'),
      peaks,
      'reservex-load-',
    );
    expect(peaks).toEqual({ api: { cpuPercent: 80.5, memoryMiB: 512 } });
  });

  it('writes one summary row per scenario', () => {
    const report = formatReport({
      label: 'baseline',
      machine: { CPU: 'test' },
      plans: '->  Seq Scan on seats se',
      results: [
        {
          name: 'hot-show',
          title: 'Hot show',
          requestNames: ['hold'],
          summary: {
            metrics: {
              http_reqs: { values: { rate: 100, count: 200 } },
              http_req_duration: { values: { 'p(50)': 5, 'p(95)': 9, 'p(99)': 12 } },
              http_req_failed: { values: { rate: 0.005 } },
            },
          },
          containers: { api: { cpuPercent: 99, memoryMiB: 100 } },
          pool: { acquires: 10, totalWaitMs: 200, maxWaitMs: 40, maxWaiting: 7 },
          statements: [{ calls: 1, totalMs: 1, meanMs: 1, share: 50, query: 'select a ||\n  b' }],
          bookingsConfirmed: 0,
          invariantsBroken: 0,
          invariants: '',
        },
      ],
    });
    expect(report).toContain('| Hot show | 100.0 | 5.0 | 9.0 | 12.0 | 0.50 | 0 |');
    expect(report).toContain('| 50.0 | 1 | 1.000 | `select a \\|\\| b` |');
    expect(report).toContain('average 20.0 ms, queue up to 7');
    expect(report).toContain('the API used a full core (peak 99%)');
    expect(report).toContain('in the query plans below: seats.');
    expect(report).not.toContain('\\n');
  });
});
