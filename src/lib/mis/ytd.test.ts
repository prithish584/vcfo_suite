import { describe, expect, it } from 'vitest';
import type { ClientRow, Statement } from './model';
import { buildYtd, fyMonths, fyStart } from './ytd';

/** Year to date: April start, months that have figures added up, the rest named as missing. */

function statement(revenue: number, direct: number, overheads: number, extra: Partial<Statement> = {}): Statement {
  const ebitda = revenue - direct - overheads;
  return {
    revenue,
    direct,
    grossContribution: revenue - direct,
    directOverheads: overheads,
    corporateOverheads: 0,
    unallocatedOverheads: 0,
    ebitda,
    ebitdaPct: revenue ? ebitda / revenue : null,
    otherIncome: 100,
    depreciation: 10,
    interest: 5,
    pbt: ebitda + 85,
    tax: 20,
    pat: ebitda + 65,
    cashClosing: 0,
    heads: [
      { headId: 'h-sal', name: 'Salaries', type: 'direct', serviceLineId: 'ta', amount: direct },
      { headId: 'h-rent', name: 'Rent', type: 'overhead', serviceLineId: 'ta', amount: overheads },
      { headId: 'h-rev', name: 'Fees', type: 'revenue', serviceLineId: 'ta', amount: revenue },
    ],
    lines: [{ serviceLineId: 'ta', code: 'TA', name: 'Talent Acquisition', revenue, direct, directOverheads: overheads, allocatedOverheads: 0, ebitda, ebitdaPct: revenue ? ebitda / revenue : null }],
    unmapped: [],
    ...extra,
  };
}

const client = (customer: string, revenue: number | null, cost: number | null): ClientRow => ({ customer, revenue, hours: cost === null ? null : 10, cost, margin: revenue === null ? null : revenue - (cost ?? 0) });

describe('financial year', () => {
  it('starts in April', () => {
    expect(fyStart('2026-11')).toBe('2026-04');
    expect(fyStart('2026-04')).toBe('2026-04');
    expect(fyStart('2027-03')).toBe('2026-04');
    expect(fyStart('2027-01')).toBe('2026-04');
  });

  it('lists the months from April to the month, across the new year', () => {
    expect(fyMonths('2026-11')).toEqual(['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
    expect(fyMonths('2027-02')).toHaveLength(11);
    expect(fyMonths('2027-02').at(-1)).toBe('2027-02');
    expect(fyMonths('2026-04')).toEqual(['2026-04']);
  });
});

describe('buildYtd', () => {
  it('adds up the months that have figures and names the missing ones', () => {
    const y = buildYtd('2026-06', [
      { month: '2026-04', statement: statement(1000, 400, 100), clients: [] },
      { month: '2026-06', statement: statement(2000.5, 700, 300), clients: [] },
      // A month of the previous year is ignored.
      { month: '2026-03', statement: statement(99999, 0, 0), clients: [] },
    ]);
    expect(y.from).toBe('2026-04');
    expect(y.months).toEqual(['2026-04', '2026-06']);
    expect(y.missing).toEqual(['2026-05']);
    expect(y.pnl).toEqual({ revenue: 3000.5, direct: 1100, overheads: 400, ebitda: 1500.5, otherIncome: 200, depInt: 30, tax: 40, pat: 1630.5 });
    expect(y.ebitdaPct).toBeCloseTo(1500.5 / 3000.5, 10);
    expect(y.heads.map((h) => [h.name, h.amount])).toEqual([
      ['Salaries', 1100],
      ['Rent', 400],
    ]);
    expect(y.lines).toHaveLength(1);
    expect(y.lines[0]).toMatchObject({ revenue: 3000.5, ebitda: 1500.5 });
  });

  it('joins a client written differently in two months and keeps unknown sides empty', () => {
    const y = buildYtd('2026-05', [
      { month: '2026-04', statement: statement(100, 0, 0), clients: [client('Acme Retail', 100, 40)] },
      { month: '2026-05', statement: statement(100, 0, 0), clients: [client('Acme Retail Pvt Ltd', 60, null), client('Globex', null, 25.25)] },
    ]);
    expect(y.hasClientRevenue).toBe(true);
    const acme = y.clients.find((c) => c.customer.startsWith('Acme'))!;
    expect(acme).toMatchObject({ revenue: 160, cost: 40, margin: 120 });
    expect(y.clients.find((c) => c.customer === 'Globex')).toMatchObject({ revenue: null, cost: 25.25, margin: null });
  });

  it('with no month of figures is all zero and every month missing', () => {
    const y = buildYtd('2026-05', []);
    expect(y.months).toEqual([]);
    expect(y.missing).toEqual(['2026-04', '2026-05']);
    expect(y.pnl.revenue).toBe(0);
    expect(y.ebitdaPct).toBeNull();
  });
});
