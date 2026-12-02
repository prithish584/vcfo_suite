import { describe, expect, it } from 'vitest';
import { snapshotInUsd, previousMonthKey, rateNote } from './currency';
import type { ClientRow, MisSnapshot, Statement } from './model';
import { buildYtd } from './ytd';

/**
 * MIS in US dollars: P&L at the month's average rate, Cash & Bank at the month-end rate, YTD as
 * each month at its own rate, last month at last month's rate; ratios unchanged.
 */

function statement(revenue: number, ebitda: number, cash: number): Statement {
  return {
    revenue,
    direct: revenue - ebitda,
    grossContribution: ebitda,
    directOverheads: 0,
    corporateOverheads: 0,
    unallocatedOverheads: 0,
    ebitda,
    ebitdaPct: ebitda / revenue,
    otherIncome: 0,
    depreciation: 0,
    interest: 0,
    pbt: ebitda,
    tax: 0,
    pat: ebitda,
    cashClosing: cash,
    heads: [{ headId: 'h', name: 'Salaries', type: 'direct', serviceLineId: 'ta', amount: revenue - ebitda }],
    lines: [{ serviceLineId: 'ta', code: 'TA', name: 'Talent Acquisition', revenue, direct: revenue - ebitda, directOverheads: 0, allocatedOverheads: 0, ebitda, ebitdaPct: ebitda / revenue }],
    unmapped: [],
  };
}

const clients: ClientRow[] = [{ customer: 'Acme', revenue: 8400, hours: 10, cost: 4200, margin: 4200 }];
const oct = statement(800000, 400000, 1600000);
const nov = statement(840000, 420000, 1700000);

const snap = {
  orgName: 'Acme',
  month: '2026-11',
  periodText: null,
  currency: 'INR',
  serviceLines: [],
  statement: nov,
  kpis: { revenue: 840000, ebitda: 420000, ebitdaPct: 0.5, pat: 420000, cashClosing: 1700000, previous: { revenue: 800000, ebitda: 400000, ebitdaPct: 0.5, pat: 400000, cashClosing: 1600000 } },
  salary: null,
  checks: [],
  notes: [],
  clients: { source: 'tally', revenue: 8400, rows: clients },
  previousPnl: { revenue: 800000, direct: 400000, overheads: 0, ebitda: 400000, otherIncome: 0, depInt: 0, tax: 0, pat: 400000 },
  ytd: buildYtd('2026-11', [
    { month: '2026-10', statement: oct, clients },
    { month: '2026-11', statement: nov, clients },
  ]),
} as MisSnapshot;

const rates = { '2026-10': { avg: 80, close: 82 }, '2026-11': { avg: 84, close: 85 } };

describe('snapshotInUsd', () => {
  it('divides P&L figures by the month average and cash by the month-end rate; ratios stay', () => {
    const { snapshot: usd, missing } = snapshotInUsd(snap, rates);
    expect(missing).toEqual([]);
    expect(usd.currency).toBe('USD');
    expect(usd.fx).toEqual({ avg: 84, close: 85 });
    expect(usd.statement.revenue).toBe(10000);
    expect(usd.statement.ebitda).toBe(5000);
    expect(usd.statement.cashClosing).toBe(20000);
    expect(usd.statement.ebitdaPct).toBe(0.5);
    expect(usd.statement.lines[0].revenue).toBe(10000);
    expect(usd.clients!.rows[0]).toMatchObject({ revenue: 100, cost: 50, margin: 50 });
  });

  it('converts last month at last month’s rates, for the "vs Oct-26" changes', () => {
    const { snapshot: usd } = snapshotInUsd(snap, rates);
    expect(usd.kpis.previous).toMatchObject({ revenue: 10000, ebitda: 5000, cashClosing: 1600000 / 82 });
    expect(usd.previousPnl!.revenue).toBe(10000);
  });

  it('adds YTD up as each month at its own average rate, not the INR total at one rate', () => {
    const { snapshot: usd } = snapshotInUsd(snap, rates);
    expect(usd.ytd!.pnl.revenue).toBe(800000 / 80 + 840000 / 84);
    expect(usd.ytd!.clients[0].revenue).toBe(8400 / 80 + 8400 / 84);
    expect(usd.ytd!.months).toEqual(['2026-10', '2026-11']);
  });

  it('leaves a month with no rate out of YTD and the change, and stays in INR when this month has none', () => {
    const partial = snapshotInUsd(snap, { '2026-11': { avg: 84, close: 85 } });
    expect(partial.missing).toEqual(['2026-10']);
    expect(partial.snapshot.kpis.previous).toBeNull();
    expect(partial.snapshot.ytd!.missing).toContain('2026-10');
    const none = snapshotInUsd(snap, { '2026-10': rates['2026-10'] });
    expect(none.snapshot).toBe(snap);
    expect(none.missing).toEqual(['2026-11']);
  });

  it('drops YTD for a version kept before the months were stored with it', () => {
    const old = { ...snap, ytd: { ...snap.ytd!, parts: undefined } } as MisSnapshot;
    expect(snapshotInUsd(old, rates).snapshot.ytd).toBeNull();
  });

  it('names the rates used and the month before', () => {
    expect(rateNote(snapshotInUsd(snap, rates).snapshot, 'Nov-26')).toBe('1 USD = ₹84.0000 (Nov-26 average) · Cash & Bank at ₹85.0000 (month end)');
    expect(rateNote(snap, 'Nov-26')).toBeNull();
    expect(previousMonthKey('2027-01')).toBe('2026-12');
  });
});
