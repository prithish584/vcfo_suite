import { describe, expect, it } from 'vitest';
import type { ServiceLine, Statement } from '../model';
import { buildChecks } from './checks';

const serviceLines: ServiceLine[] = [
  { id: 'ta', code: 'TA', name: 'TA', kind: 'line', sort: 0 },
  { id: 'bss', code: 'BSS', name: 'BSS', kind: 'line', sort: 1 },
  { id: 'corp', code: 'Corporate', name: 'Corporate', kind: 'overhead_pool', sort: 2 },
];

function statement(over: Partial<Statement> = {}): Statement {
  return {
    revenue: 100,
    direct: 50,
    grossContribution: 50,
    directOverheads: 0,
    corporateOverheads: 10,
    unallocatedOverheads: 10,
    ebitda: 40,
    ebitdaPct: 0.4,
    otherIncome: 0,
    depreciation: 0,
    interest: 0,
    pbt: 40,
    tax: 0,
    pat: 40,
    cashClosing: 0,
    heads: [{ headId: 'h1', name: 'TA Revenue', type: 'revenue', serviceLineId: 'ta', amount: 100 }],
    lines: [],
    unmapped: [],
    ...over,
  };
}

const tb = { ledgers: 188, debit: 1000, credit: 1000 };
const byCode = (cs: ReturnType<typeof buildChecks>['checks']) => Object.fromEntries(cs.map((c) => [c.code, c]));

describe('buildChecks', () => {
  it('asks for the trial balance first and blocks publishing', () => {
    const out = buildChecks({ tb: null, statement: null, serviceLines, ohAllocation: {} });
    expect(out.publishable).toBe(false);
    expect(out.checks).toEqual([expect.objectContaining({ code: 'tb_read', status: 'fail' })]);
  });

  it('passes a clean month; OH not allocated and NP not entered are warnings only', () => {
    const out = buildChecks({ tb, statement: statement(), serviceLines, ohAllocation: {} });
    const c = byCode(out.checks);
    expect(c.tb_read.detail).toBe('188');
    expect(c.tb_tallies.status).toBe('ok');
    expect(c.unmapped.status).toBe('ok');
    expect(c.oh_alloc).toMatchObject({ status: 'warn', detail: 'Not allocated' });
    expect(c.net_profit).toMatchObject({ status: 'warn', detail: 'Not entered' });
    expect(out.publishable).toBe(true);
  });

  it('fails when the TB does not tally or ledgers are unmapped', () => {
    const out = buildChecks({
      tb: { ledgers: 3, debit: 100, credit: 90 },
      statement: statement({ unmapped: [{ ledger: 'Stray', monthAmount: 5, closingSigned: 0 }] }),
      serviceLines,
      ohAllocation: {},
    });
    const c = byCode(out.checks);
    expect(c.tb_tallies.status).toBe('fail');
    expect(c.unmapped).toMatchObject({ status: 'fail', detail: '1: Stray' });
    expect(out.publishable).toBe(false);
  });

  it('wants the OH % to total 100 across revenue lines', () => {
    expect(byCode(buildChecks({ tb, statement: statement(), serviceLines, ohAllocation: { ta: 0.4, bss: 0.6 } }).checks).oh_alloc.status).toBe('ok');
    const bad = buildChecks({ tb, statement: statement(), serviceLines, ohAllocation: { ta: 0.4, bss: 0.5 } });
    expect(byCode(bad.checks).oh_alloc).toMatchObject({ status: 'fail', detail: 'Must total 100% (now 90.0%)' });
    expect(bad.publishable).toBe(false);
  });

  it('compares profit with Tally, and a note explains a difference', () => {
    const off = buildChecks({ tb, statement: statement(), serviceLines, ohAllocation: {}, tallyNetProfit: 30 });
    expect(byCode(off.checks).net_profit).toMatchObject({ status: 'fail', detail: 'Difference 10' });
    expect(off.publishable).toBe(false);
    const noted = buildChecks({ tb, statement: statement(), serviceLines, ohAllocation: {}, tallyNetProfit: 30, notes: { net_profit: 'Provision booked after export' } });
    expect(byCode(noted.checks).net_profit).toMatchObject({ status: 'noted', note: 'Provision booked after export' });
    expect(noted.publishable).toBe(true);
  });

  it('a note does not clear a hard failure', () => {
    const out = buildChecks({
      tb: { ledgers: 3, debit: 100, credit: 90 },
      statement: statement(),
      serviceLines,
      ohAllocation: {},
      notes: { tb_tallies: 'ignore it' },
    });
    expect(byCode(out.checks).tb_tallies.status).toBe('fail');
  });

  it('checks the salary upload: unmatched employees block, a gross difference needs a note', () => {
    const out = buildChecks({
      tb,
      statement: statement(),
      serviceLines,
      ohAllocation: {},
      salary: { entomoGross: 210, ledgerSalary: 230, unmatchedEmployees: 2 },
    });
    const c = byCode(out.checks);
    expect(c.employees_matched).toMatchObject({ status: 'fail', detail: '2 to set up' });
    expect(c.salary_reconcile.status).toBe('fail');
    const fixed = buildChecks({
      tb,
      statement: statement(),
      serviceLines,
      ohAllocation: {},
      salary: { entomoGross: 210, ledgerSalary: 230, unmatchedEmployees: 0 },
      notes: { salary_reconcile: 'PF and gratuity are not in entomo gross' },
    });
    expect(byCode(fixed.checks).salary_reconcile.status).toBe('noted');
    expect(fixed.publishable).toBe(true);
  });

  it('matches the salary ledgers against all pay, or against the FTEs alone when consultants are booked elsewhere', () => {
    const run = (ledgerSalary: number) =>
      byCode(
        buildChecks({
          tb,
          statement: statement(),
          serviceLines,
          ohAllocation: {},
          salary: { entomoGross: 1000, consultantGross: 150, ledgerSalary, unmatchedEmployees: 0 },
        }).checks,
      ).salary_reconcile;
    expect(run(1000).status).toBe('ok');
    const fte = run(850);
    expect(fte.status).toBe('ok');
    expect(fte.detail).toContain('booked outside the salary ledgers');
    const off = run(900);
    expect(off.status).toBe('fail');
    expect(off.detail).toContain('without consultants 850, difference -50');
  });

  it('warns when revenue or direct cost sits on an overhead pool', () => {
    const out = buildChecks({
      tb,
      statement: statement({ heads: [{ headId: 'x', name: 'Stray Revenue', type: 'revenue', serviceLineId: 'corp', amount: 5 }] }),
      serviceLines,
      ohAllocation: {},
    });
    expect(byCode(out.checks).pool_heads).toMatchObject({ status: 'warn', detail: 'Stray Revenue' });
    expect(out.publishable).toBe(true);
  });
});
