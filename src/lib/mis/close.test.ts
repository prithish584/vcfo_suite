import { describe, expect, it } from 'vitest';
import { applyLate, closeDayLabel, closeRuleApplies, closesAt, diffLate, lateEntriesOf, nextMonthKey, prevMonthKey, reportState } from './close';
import type { HeadTotal, MisSnapshot, ServiceLine } from './model';
import { statementFromHeads } from './statement/compute';
import { buildYtd } from './ytd';

const lines: ServiceLine[] = [
  { id: 'L1', code: 'TA', name: 'Talent', kind: 'line', sort: 1 },
  { id: 'P', code: 'CORP', name: 'Corporate', kind: 'overhead_pool', sort: 9 },
];
const head = (headId: string, type: HeadTotal['type'], amount: number, serviceLineId: string | null = 'L1'): HeadTotal => ({ headId, name: headId, type, serviceLineId, amount });

function snap(heads: HeadTotal[], clients: Array<{ customer: string; revenue: number | null; cost: number | null }> = []): MisSnapshot {
  const statement = statementFromHeads(heads, lines, { L1: 1 });
  const rows = clients.map((c) => ({ ...c, hours: null, margin: c.revenue !== null && c.cost !== null ? c.revenue - c.cost : null }));
  return {
    orgName: 'Acme',
    month: '2026-12',
    periodText: null,
    currency: 'INR',
    serviceLines: lines,
    statement,
    kpis: { revenue: statement.revenue, ebitda: statement.ebitda, ebitdaPct: statement.ebitdaPct, pat: statement.pat, cashClosing: statement.cashClosing, previous: null },
    salary: null,
    checks: [],
    notes: [],
    clients: { source: 'zoho', revenue: clients.reduce((s, c) => s + (c.revenue ?? 0), 0), rows },
    ytd: buildYtd('2026-12', [{ month: '2026-12', statement, clients: rows }]),
  };
}

describe('the close dates', () => {
  it('closes at 11:59 pm IST on the 5th of the next month', () => {
    expect(closesAt('2026-12').toISOString()).toBe('2027-01-05T18:29:59.999Z');
    expect(closeDayLabel('2026-12')).toBe('5 Jan 2027');
  });

  it('starts with December 2026', () => {
    expect(closeRuleApplies('2026-11')).toBe(false);
    expect(closeRuleApplies('2026-12')).toBe(true);
    expect(reportState('2026-11', new Date('2027-06-01'))).toBeNull();
  });

  it('is a draft during the month, open to the 5th, then closed', () => {
    expect(reportState('2026-12', new Date('2026-12-20T10:00:00Z'))).toBe('draft');
    // 1 Jan 2027, 00:30 IST.
    expect(reportState('2026-12', new Date('2026-12-31T19:00:00Z'))).toBe('open');
    expect(reportState('2026-12', new Date('2027-01-05T18:29:00Z'))).toBe('open');
    expect(reportState('2026-12', new Date('2027-01-05T18:31:00Z'))).toBe('closed');
  });

  it('steps months across the year end', () => {
    expect(nextMonthKey('2026-12')).toBe('2027-01');
    expect(prevMonthKey('2027-01')).toBe('2026-12');
  });
});

describe('late entries', () => {
  const closed = snap([head('Fees', 'revenue', 1000), head('Rent', 'overhead', 100), head('Bank', 'cash', 50, null)], [{ customer: 'Zen Ltd', revenue: 1000, cost: 300 }]);
  const live = snap([head('Fees', 'revenue', 1200), head('Rent', 'overhead', 140), head('Bank', 'cash', 50, null), head('Audit', 'overhead', 20, 'P')], [
    { customer: 'Zen Ltd', revenue: 1200, cost: 300 },
  ]);

  it('lists every head and client figure that moved', () => {
    const items = diffLate(closed, live);
    expect(items.map((i) => [i.key, i.before, i.after, i.change])).toEqual([
      ['head:Fees', 1000, 1200, 200],
      ['head:Rent', 100, 140, 40],
      ['head:Audit', 0, 20, 20],
      ['client_revenue:zen', 1000, 1200, 200],
    ]);
  });

  it('lists nothing when only rounding moved', () => {
    expect(diffLate(closed, snap([head('Fees', 'revenue', 1000.2), head('Rent', 'overhead', 100), head('Bank', 'cash', 50, null)], [{ customer: 'Zen Ltd', revenue: 1000, cost: 300 }]))).toEqual([]);
  });

  it('folds approved items into the closed report, and only those', () => {
    const items = diffLate(closed, live);
    const merged = applyLate(closed, items.filter((i) => i.key === 'head:Rent' || i.key === 'client_revenue:zen'));
    expect(merged.statement.revenue).toBe(1000);
    expect(merged.statement.ebitda).toBe(860);
    expect(merged.kpis.ebitda).toBe(860);
    expect(merged.clients?.rows[0]).toMatchObject({ revenue: 1200, cost: 300, margin: 900 });
    expect(merged.ytd?.pnl.ebitda).toBe(860);
    expect(merged.ytd?.clients[0]).toMatchObject({ revenue: 1200 });
    // What is left over is exactly the items not approved.
    expect(diffLate(merged, live).map((i) => i.key)).toEqual(['head:Fees', 'head:Audit']);
  });

  it('adds a head the closed report did not have', () => {
    const merged = applyLate(closed, diffLate(closed, live));
    expect(merged.statement.ebitda).toBe(live.statement.ebitda);
    expect(merged.statement.corporateOverheads).toBe(20);
  });

  it('gives the net effect on EBITDA and PAT', () => {
    const late = lateEntriesOf('2026-12', closesAt('2026-12'), closed, diffLate(closed, live));
    expect(late.ebitda).toBe(200 - 40 - 20);
    expect(late.pat).toBe(140);
  });
});

describe('labels', () => {
  it('names the state, the title and the note', async () => {
    const { reportStatusLabel, lateEntriesTitle } = await import('./close');
    expect(reportStatusLabel('2026-12', { state: 'open', closesAt: '', approved: 0 })).toBe('Open until 5 Jan 2027');
    expect(reportStatusLabel('2026-12', { state: 'closed', closesAt: '', approved: 2 })).toBe('Closed on 5 Jan 2027 · 2 late entries approved in');
    expect(lateEntriesTitle('2026-12')).toBe('Late entries for December 2026');
  });
});
