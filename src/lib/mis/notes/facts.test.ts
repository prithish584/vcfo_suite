import { describe, expect, it } from 'vitest';
import type { MisSnapshot } from '../model';
import { buildFacts } from './facts';
import { rankSignals } from './signals';

const snap = (over: Partial<{ revenue: number; ebitda: number; pct: number; cash: number; wsEbitda: number; unalloc: number; salary: MisSnapshot['salary']; checks: MisSnapshot['checks'] }> = {}) =>
  ({
    statement: {
      revenue: over.revenue ?? 1000000,
      direct: 600000,
      grossContribution: 400000,
      directOverheads: 50000,
      corporateOverheads: 100000,
      unallocatedOverheads: over.unalloc ?? 0,
      ebitda: over.ebitda ?? 250000,
      ebitdaPct: over.pct ?? 0.25,
      otherIncome: 0,
      depreciation: 0,
      interest: 0,
      pbt: 250000,
      tax: 0,
      pat: 250000,
      cashClosing: over.cash ?? 5000000,
      heads: [],
      lines: [
        { serviceLineId: 'ta', code: 'TA', name: 'TA', revenue: 800000, direct: 400000, directOverheads: 0, allocatedOverheads: 0, ebitda: 400000, ebitdaPct: 0.5 },
        { serviceLineId: 'ws', code: 'Workspace', name: 'Workspace', revenue: 200000, direct: 250000, directOverheads: 0, allocatedOverheads: 0, ebitda: over.wsEbitda ?? -50000, ebitdaPct: -0.25 },
      ],
      unmapped: [],
    },
    salary: over.salary ?? null,
    checks: over.checks ?? [],
    notes: [],
  }) as unknown as MisSnapshot;

describe('buildFacts', () => {
  it('lists the month’s figures with ids, margins in percent, and changes against last month', () => {
    const f = Object.fromEntries(buildFacts(snap(), snap({ revenue: 800000, pct: 0.2 })).map((x) => [x.id, x]));
    expect(f.revenue).toMatchObject({ value: 1000000, unit: 'inr' });
    expect(f.ebitda_pct).toMatchObject({ value: 25, unit: 'pct' });
    expect(f['line.Workspace.ebitda'].value).toBe(-50000);
    expect(f['line.TA.share'].value).toBe(80);
    expect(f['change.revenue'].value).toBe(200000);
    expect(f['change.revenue_pct'].value).toBe(25);
    expect(f['change.ebitda_pct_pts'].value).toBe(5);
  });

  it('has customer and line totals for salaries, never a person', () => {
    const salary = { employees: 2, gross: 300000, hours: 300, billableHours: 150, unallocated: 0, customers: [{ customer: 'Client A', kind: 'customer', hours: 150, cost: 150000, byLine: {} }], byLine: {} };
    const ids = buildFacts(snap({ salary: salary as MisSnapshot['salary'] })).map((x) => x.id);
    expect(ids).toEqual(expect.arrayContaining(['salary.gross', 'salary.utilisation', 'customer.Client A.cost', 'customer.Client A.share']));
    expect(ids.some((id) => id.startsWith('employee'))).toBe(false);
  });
});

describe('rankSignals', () => {
  it('puts a failing check first (it blocks publishing), then a loss-making line, then big moves', () => {
    const s = rankSignals(snap({ checks: [{ code: 'net_profit', label: 'Profit vs Tally', status: 'fail', detail: 'Difference 1,200' }] }), snap({ revenue: 700000 }));
    expect(s.map((x) => x.id)).toEqual(['check.net_profit', 'loss.Workspace', 'move.revenue']);
  });

  it('flags unallocated overhead, low utilisation and customer concentration', () => {
    const salary = { employees: 2, gross: 300000, hours: 300, billableHours: 150, unallocated: 0, customers: [{ customer: 'Client A', kind: 'customer', hours: 150, cost: 150000, byLine: {} }], byLine: {} };
    const ids = rankSignals(snap({ wsEbitda: 10, unalloc: 100000, salary: salary as MisSnapshot['salary'] })).map((x) => x.id);
    expect(ids).toEqual(expect.arrayContaining(['oh.unallocated', 'salary.utilisation', 'customer.concentration']));
  });

  it('a quiet month still gets one summary signal', () => {
    const s = rankSignals({ ...snap(), statement: { ...snap().statement, lines: [] } } as MisSnapshot);
    expect(s.map((x) => x.id)).toEqual(['summary']);
  });
});
