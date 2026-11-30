import { describe, expect, it } from 'vitest';
import type { ReportHead, ServiceLine, TbLine } from '../model';
import { computeStatement } from './compute';

const lines: ServiceLine[] = [
  { id: 'ta', code: 'TA', name: 'TA', kind: 'line', sort: 0 },
  { id: 'bss', code: 'BSS', name: 'BSS', kind: 'line', sort: 1 },
  { id: 'corp', code: 'Corporate', name: 'Corporate', kind: 'overhead_pool', sort: 2 },
];

const heads: ReportHead[] = [
  { id: 'h-ta-rev', name: 'TA Service Revenue', type: 'revenue', serviceLineId: 'ta', sort: 0 },
  { id: 'h-bss-rev', name: 'BSS Fee', type: 'revenue', serviceLineId: 'bss', sort: 1 },
  { id: 'h-bss-dc', name: 'BSS Employee Cost', type: 'direct', serviceLineId: 'bss', sort: 2 },
  { id: 'h-ta-oh', name: 'TA Direct Overheads', type: 'overhead', serviceLineId: 'ta', sort: 3 },
  { id: 'h-legal', name: 'Legal & Professional', type: 'overhead', serviceLineId: 'corp', sort: 4 },
  { id: 'h-fx', name: 'FX Gain / (Loss)', type: 'other_income', serviceLineId: 'corp', sort: 5 },
  { id: 'h-dep', name: 'Depreciation', type: 'depreciation', serviceLineId: 'corp', sort: 6 },
  { id: 'h-int', name: 'Interest Expense', type: 'interest', serviceLineId: 'corp', sort: 7 },
  { id: 'h-tax', name: 'Income Tax', type: 'tax', serviceLineId: 'corp', sort: 8 },
  { id: 'h-cash', name: 'Cash & Bank', type: 'cash', serviceLineId: null, sort: 9 },
  { id: 'h-bs', name: 'Not in MIS', type: 'not_in_mis', serviceLineId: null, sort: 10 },
];

function tb(ledger: string, monthAmount: number, closingSigned = 0): TbLine {
  return { ledger, opening: 0, debit: Math.max(monthAmount, 0), credit: Math.max(-monthAmount, 0), closing: Math.abs(closingSigned), monthAmount, closingSigned };
}

const tbLines: TbLine[] = [
  tb('Talent Acquisition Fee', -1000), // revenue is a credit
  tb('Management Fee', -4000),
  tb('Salaries', 3000),
  tb('Recruitment Expenses', 100),
  tb('Legal Charges', 400),
  tb('Foreign Exchange Difference', 20), // a debit: an FX loss
  tb('Depreciation', 10),
  tb('Interest on OD', 30),
  tb('HSBC BANK', 500, 9000),
  tb('ICICI OD', -100, -200),
  tb('Advance Tax', 0, 777),
  tb('Stray Ledger', 55),
];

const ledgerMap = {
  'talent acquisition fee': 'h-ta-rev',
  'management fee': 'h-bss-rev',
  salaries: 'h-bss-dc',
  'recruitment expenses': 'h-ta-oh',
  'legal charges': 'h-legal',
  'foreign exchange difference': 'h-fx',
  depreciation: 'h-dep',
  'interest on od': 'h-int',
  'hsbc bank': 'h-cash',
  'icici od': 'h-cash',
  'advance tax': 'h-bs',
};

describe('computeStatement', () => {
  it('builds the company P&L with the workbook signs', () => {
    const s = computeStatement({ lines: tbLines, heads, serviceLines: lines, ledgerMap, ohAllocation: {} });
    expect(s.revenue).toBe(5000);
    expect(s.direct).toBe(3000);
    expect(s.grossContribution).toBe(2000);
    expect(s.directOverheads).toBe(100);
    expect(s.corporateOverheads).toBe(400);
    expect(s.ebitda).toBe(1500);
    expect(s.ebitdaPct).toBeCloseTo(0.3);
    expect(s.otherIncome).toBe(-20);
    expect(s.depreciation).toBe(10);
    expect(s.interest).toBe(30);
    expect(s.pbt).toBe(1440);
    expect(s.tax).toBe(0);
    expect(s.pat).toBe(1440);
    expect(s.cashClosing).toBe(8800);
  });

  it('leaves the corporate pool unallocated when no % is set', () => {
    const s = computeStatement({ lines: tbLines, heads, serviceLines: lines, ledgerMap, ohAllocation: {} });
    expect(s.unallocatedOverheads).toBe(400);
    expect(s.lines.map((l) => [l.code, l.revenue, l.direct, l.directOverheads, l.allocatedOverheads, l.ebitda])).toEqual([
      ['TA', 1000, 0, 100, 0, 900],
      ['BSS', 4000, 3000, 0, 0, 1000],
    ]);
    const lineSum = s.lines.reduce((t, l) => t + l.ebitda, 0);
    expect(lineSum - s.unallocatedOverheads).toBe(s.ebitda);
  });

  it('spreads the pool by the allocation % and keeps any remainder unallocated', () => {
    const s = computeStatement({ lines: tbLines, heads, serviceLines: lines, ledgerMap, ohAllocation: { ta: 0.25, bss: 0.5 } });
    expect(s.lines.map((l) => l.allocatedOverheads)).toEqual([100, 200]);
    expect(s.lines.map((l) => l.ebitda)).toEqual([800, 800]);
    expect(s.unallocatedOverheads).toBe(100);
    expect(s.ebitda).toBe(1500);
  });

  it('reports the EBITDA % per line, and null for a line with no revenue', () => {
    const s = computeStatement({
      lines: tbLines,
      heads,
      serviceLines: [...lines, { id: 'ws', code: 'Workspace', name: 'Workspace', kind: 'line', sort: 1.5 }],
      ledgerMap,
      ohAllocation: {},
    });
    expect(s.lines.find((l) => l.code === 'TA')!.ebitdaPct).toBeCloseTo(0.9);
    expect(s.lines.find((l) => l.code === 'Workspace')!.ebitdaPct).toBeNull();
  });

  it('lists unmapped ledgers and matches ledgers without case or extra spaces', () => {
    const s = computeStatement({
      lines: [...tbLines, tb('  SALARIES  ', 1)],
      heads,
      serviceLines: lines,
      ledgerMap,
      ohAllocation: {},
    });
    expect(s.unmapped.map((u) => u.ledger)).toEqual(['Stray Ledger']);
    expect(s.direct).toBe(3001);
  });

  it('gives each head its natural-sign total in head order', () => {
    const s = computeStatement({ lines: tbLines, heads, serviceLines: lines, ledgerMap, ohAllocation: {} });
    const by = Object.fromEntries(s.heads.map((h) => [h.name, h.amount]));
    expect(by['TA Service Revenue']).toBe(1000);
    expect(by['BSS Employee Cost']).toBe(3000);
    expect(by['FX Gain / (Loss)']).toBe(-20);
    expect(by['Cash & Bank']).toBe(8800);
    expect(s.heads[0].name).toBe('TA Service Revenue');
  });
});
