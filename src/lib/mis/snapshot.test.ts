import { describe, expect, it } from 'vitest';
import type { ReportHead, ServiceLine, TbLine, TimesheetRow } from './model';
import { assembleDraft, isSalaryHead, type DraftInput } from './snapshot';

const serviceLines: ServiceLine[] = [
  { id: 'ta', code: 'TA', name: 'TA', kind: 'line', sort: 0 },
  { id: 'corp', code: 'Corporate', name: 'Corporate', kind: 'overhead_pool', sort: 1 },
];
const heads: ReportHead[] = [
  { id: 'rev', name: 'TA Service Revenue', type: 'revenue', serviceLineId: 'ta', sort: 0 },
  { id: 'sal', name: 'TA Employee Cost', type: 'direct', serviceLineId: 'ta', sort: 1 },
  { id: 'legal', name: 'Legal & Professional', type: 'overhead', serviceLineId: 'corp', sort: 2 },
];
const tbLine = (ledger: string, monthAmount: number): TbLine => ({ ledger, opening: 0, debit: Math.max(monthAmount, 0), credit: Math.max(-monthAmount, 0), closing: 0, monthAmount, closingSigned: 0 });
const row = (sourceRow: number, rawName: string, gross: number, hours: Record<string, number>): TimesheetRow => ({
  sourceRow,
  rawCode: null,
  rawName,
  gross,
  timesheetHours: Object.values(hours).reduce((a, b) => a + b, 0),
  hours,
});

function input(over: Partial<DraftInput> = {}): DraftInput {
  return {
    orgName: 'Acme',
    month: '2026-04',
    currency: 'INR',
    serviceLines,
    heads,
    ledgerMap: { 'fee income': 'rev', salaries: 'sal', legal: 'legal' },
    ohAllocation: {},
    tb: { lines: [tbLine('Fee Income', -10000), tbLine('Salaries', 6000), tbLine('Legal', 1000)], periodText: '1-Apr-26 to 30-Apr-26', debit: 7000, credit: 10000 - 3000 },
    timesheet: { rows: [row(2, 'Asha Rao', 6000, { 'Client A': 6, 'Acme-Internal': 4 })], columns: ['Client A', 'Acme-Internal'] },
    master: [{ id: 'e1', code: null, name: 'Asha Rao', aliases: [], serviceLineId: 'ta' }],
    columnSetup: [
      { name: 'Client A', kind: 'customer', customer: null },
      { name: 'Acme-Internal', kind: 'internal', customer: null },
    ],
    previousStatement: null,
    tallyNetProfit: null,
    checkNotes: {},
    acceptedNotes: [],
    ...over,
  };
}

describe('assembleDraft', () => {
  it('builds the statement, KPIs and salary summary for the month', () => {
    const d = assembleDraft(input());
    expect(d.snapshot.statement).toMatchObject({ revenue: 10000, direct: 6000, ebitda: 3000, pat: 3000 });
    expect(d.snapshot.kpis).toMatchObject({ revenue: 10000, ebitda: 3000, previous: null });
    expect(d.snapshot.salary).toMatchObject({ employees: 1, gross: 6000, billableHours: 6 });
    expect(d.splits[0]).toMatchObject({ employeeId: 'e1', serviceLineId: 'ta', cost: { 'Client A': 3600, 'Acme-Internal': 2400 } });
    expect(d.snapshot.periodText).toBe('1-Apr-26 to 30-Apr-26');
  });

  it('reconciles entomo gross with the salary heads and is publishable when they agree', () => {
    const d = assembleDraft(input());
    const reconcile = d.snapshot.checks.find((c) => c.code === 'salary_reconcile')!;
    expect(reconcile.status).toBe('ok');
    expect(d.publishable).toBe(true);
  });

  it('blocks publishing while a person in the timesheet is not in the master, and lists new columns', () => {
    const d = assembleDraft(input({ timesheet: { rows: [row(2, 'Asha Rao', 6000, { 'Client A': 6 }), row(3, 'New Person', 0, { 'Client Z': 2 })], columns: ['Client A', 'Client Z'] } }));
    expect(d.unmatched.map((r) => r.rawName)).toEqual(['New Person']);
    expect(d.newColumns).toEqual(['Client Z']);
    expect(d.publishable).toBe(false);
  });

  it('shows deltas against last month when its statement is known', () => {
    const prev = assembleDraft(input()).snapshot.statement;
    const d = assembleDraft(input({ previousStatement: { ...prev, revenue: 8000 } }));
    expect(d.snapshot.kpis.previous).toMatchObject({ revenue: 8000 });
  });

  it('works with only a trial balance, and with nothing at all', () => {
    expect(assembleDraft(input({ timesheet: null })).snapshot.salary).toBeNull();
    const none = assembleDraft(input({ tb: null, timesheet: null }));
    expect(none.publishable).toBe(false);
    expect(none.snapshot.checks[0]).toMatchObject({ code: 'tb_read', status: 'fail' });
  });

  it('carries accepted notes only, as given', () => {
    const d = assembleDraft(input({ acceptedNotes: [{ category: 'margin', flag: 'needs_decision', text: 'Reprice Workspace.' }] }));
    expect(d.snapshot.notes).toEqual([{ category: 'margin', flag: 'needs_decision', text: 'Reprice Workspace.' }]);
  });
});

describe('isSalaryHead', () => {
  it('picks expense heads named for salaries or employee cost', () => {
    expect(isSalaryHead(heads[1])).toBe(true);
    expect(isSalaryHead({ id: 'x', name: 'Corporate Salaries', type: 'overhead', serviceLineId: null, sort: 0 })).toBe(true);
    expect(isSalaryHead({ id: 'x', name: 'BSS - Employee Cost Recovery', type: 'revenue', serviceLineId: null, sort: 0 })).toBe(false);
    expect(isSalaryHead(heads[2])).toBe(false);
  });
});
