import type { Check, OhAllocation, ServiceLine, Statement } from '../model';

/**
 * MIS — the data checks shown on the dashboard (docs/specs/mis/PLAN.md, section 2). They are the
 * pilot workbook's "DATA CHECKS" block plus two for the salary split. A month can be published
 * only when no check is `fail`.
 *
 * Two kinds of failure:
 *  - hard: the numbers are wrong until the data is fixed (TB does not tally, ledgers unmapped,
 *    OH % not 100, employees not matched). A note does not clear them.
 *  - explained: a difference someone can account for (profit vs Tally, salary vs ledgers). A note
 *    turns the `fail` into `noted`, and the note travels with the version.
 */

export type ChecksInput = {
  tb: { ledgers: number; debit: number; credit: number } | null;
  statement: Statement | null;
  serviceLines: ServiceLine[];
  ohAllocation: OhAllocation;
  /** Net profit typed in from Tally for this month, if any. */
  tallyNetProfit?: number | null;
  /**
   * Gross pay from the entomo sheet and salary ledgers from the TB, when salaries were uploaded.
   * `consultantGross` is the part of the gross paid to consultants. Firms often book consultants
   * outside the salary ledgers (for example in Consultancy Charges), so the ledgers may hold either
   * all pay or the FTEs' pay alone; both count as a match. `entomoGross` includes the EOR tab's pay
   * (`eorGross`), because the salary ledgers pay the EOR staff too.
   */
  salary?: { entomoGross: number; consultantGross?: number; eorGross?: number; ledgerSalary: number | null; unmatchedEmployees: number } | null;
  /** Check code → the note someone wrote to explain it. */
  notes?: Record<string, string>;
};

export const NOTEABLE = new Set(['net_profit', 'salary_reconcile']);

const fmt = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

export function buildChecks(input: ChecksInput): { checks: Check[]; publishable: boolean } {
  const checks: Check[] = [];
  const add = (c: Check) => {
    const note = input.notes?.[c.code]?.trim();
    if (c.status === 'fail' && note && NOTEABLE.has(c.code)) checks.push({ ...c, status: 'noted', note });
    else checks.push(note ? { ...c, note } : c);
  };

  if (!input.tb || input.tb.ledgers === 0 || !input.statement) {
    add({ code: 'tb_read', label: 'Trial balance uploaded', status: 'fail', detail: 'Upload the Tally trial balance first.' });
    return { checks, publishable: false };
  }
  const s = input.statement;

  add({ code: 'tb_read', label: 'Ledgers read from the trial balance', status: 'ok', detail: String(input.tb.ledgers) });

  const tallies = Math.abs(input.tb.debit - input.tb.credit) < 1;
  add({
    code: 'tb_tallies',
    label: 'Trial balance tallies (Debit = Credit)',
    status: tallies ? 'ok' : 'fail',
    detail: tallies ? undefined : `Debit ${fmt(input.tb.debit)} vs credit ${fmt(input.tb.credit)}`,
  });

  add({
    code: 'unmapped',
    label: 'Ledgers not mapped',
    status: s.unmapped.length === 0 ? 'ok' : 'fail',
    detail:
      s.unmapped.length === 0
        ? '0'
        : `${s.unmapped.length}: ${s.unmapped
            .slice(0, 5)
            .map((u) => u.ledger)
            .join(', ')}${s.unmapped.length > 5 ? ' …' : ''}`,
  });

  const lineIds = new Set(input.serviceLines.filter((l) => l.kind === 'line').map((l) => l.id));
  const pct = Object.entries(input.ohAllocation)
    .filter(([id]) => lineIds.has(id))
    .reduce((t, [, p]) => t + (p || 0), 0);
  if (pct === 0) {
    add({ code: 'oh_alloc', label: 'Corporate OH allocation', status: 'warn', detail: 'Not allocated' });
  } else if (Math.abs(pct - 1) < 0.0001) {
    add({ code: 'oh_alloc', label: 'Corporate OH allocation', status: 'ok', detail: '100%' });
  } else {
    add({ code: 'oh_alloc', label: 'Corporate OH allocation', status: 'fail', detail: `Must total 100% (now ${(pct * 100).toFixed(1)}%)` });
  }

  const poolIds = new Set(input.serviceLines.filter((l) => l.kind === 'overhead_pool').map((l) => l.id));
  const misplaced = s.heads.filter((h) => (h.type === 'revenue' || h.type === 'direct') && h.amount !== 0 && (!h.serviceLineId || poolIds.has(h.serviceLineId)));
  if (misplaced.length) {
    add({
      code: 'pool_heads',
      label: 'Revenue or direct cost on an overhead pool',
      status: 'warn',
      detail: misplaced.map((h) => h.name).join(', '),
    });
  }

  if (input.tallyNetProfit == null) {
    add({ code: 'net_profit', label: 'Profit vs Tally net profit', status: 'warn', detail: 'Not entered' });
  } else {
    const diff = s.pat - input.tallyNetProfit;
    add({
      code: 'net_profit',
      label: 'Profit vs Tally net profit',
      status: Math.abs(diff) < 1 ? 'ok' : 'fail',
      detail: Math.abs(diff) < 1 ? 'Matches' : `Difference ${fmt(diff)}`,
    });
  }

  if (input.salary) {
    const { entomoGross, consultantGross = 0, eorGross = 0, ledgerSalary, unmatchedEmployees } = input.salary;
    add({
      code: 'employees_matched',
      label: 'entomo employees matched',
      status: unmatchedEmployees === 0 ? 'ok' : 'fail',
      detail: unmatchedEmployees === 0 ? 'All matched' : `${unmatchedEmployees} to set up`,
    });
    if (ledgerSalary != null) {
      const diff = entomoGross - ledgerSalary;
      const fteGross = entomoGross - consultantGross;
      const fteDiff = fteGross - ledgerSalary;
      // The ledgers hold the FTEs' pay alone when consultants are booked outside the salary ledgers.
      const fteOnly = consultantGross > 0 && Math.abs(diff) >= 1 && Math.abs(fteDiff) < 1;
      const extra = consultantGross > 0 ? `; without consultants ${fmt(fteGross)}, difference ${fmt(fteDiff)}` : '';
      const incl = eorGross > 0 ? ` (incl. EOR ${fmt(eorGross)})` : '';
      add({
        code: 'salary_reconcile',
        label: 'entomo gross vs salary ledgers',
        status: Math.abs(diff) < 1 || fteOnly ? 'ok' : 'fail',
        detail: fteOnly
          ? `entomo without consultants ${fmt(fteGross)}${incl} vs ledgers ${fmt(ledgerSalary)}; consultants' ${fmt(consultantGross)} is booked outside the salary ledgers`
          : `entomo ${fmt(entomoGross)}${incl} vs ledgers ${fmt(ledgerSalary)}${Math.abs(diff) < 1 ? '' : ` (difference ${fmt(diff)}${extra})`}`,
      });
    }
  }

  return { checks, publishable: !checks.some((c) => c.status === 'fail') };
}
