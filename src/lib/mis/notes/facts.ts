import type { MisSnapshot } from '../model';

/**
 * MIS — the facts pack behind the AI CFO notes (docs/specs/mis/PLAN.md, section 2; wireframe E).
 * Every number the model may use is here, with an id, a unit and the words it may be written in.
 * The model sees only this list, and the number check reads its notes against it, so a note can
 * quote nothing that is not a figure of the month. No person's pay is in it: salaries appear as
 * customer and service-line totals only.
 */

export type FactUnit = 'inr' | 'pct' | 'hours' | 'count';
export type Fact = { id: string; label: string; value: number; unit: FactUnit };

const r2 = (n: number) => Math.round(n * 100) / 100;

export function buildFacts(now: MisSnapshot, previous: MisSnapshot | null = null): Fact[] {
  const facts: Fact[] = [];
  const add = (id: string, label: string, value: number | null | undefined, unit: FactUnit) => {
    if (value === null || value === undefined || !Number.isFinite(value)) return;
    facts.push({ id, label, value: unit === 'pct' ? r2(value * 100) : r2(value), unit });
  };
  const s = now.statement;
  add('revenue', 'Revenue', s.revenue, 'inr');
  add('direct', 'Direct costs', s.direct, 'inr');
  add('gross_contribution', 'Gross contribution', s.grossContribution, 'inr');
  add('overheads', 'Overheads (direct and corporate)', s.directOverheads + s.corporateOverheads, 'inr');
  add('corporate_oh', 'Corporate overhead pool', s.corporateOverheads, 'inr');
  add('unallocated_oh', 'Corporate overhead not allocated to any line', s.unallocatedOverheads, 'inr');
  add('ebitda', 'EBITDA', s.ebitda, 'inr');
  add('ebitda_pct', 'EBITDA margin', s.ebitdaPct, 'pct');
  add('other_income', 'Other income (incl. FX)', s.otherIncome, 'inr');
  add('depreciation', 'Depreciation', s.depreciation, 'inr');
  add('interest', 'Interest', s.interest, 'inr');
  add('pat', 'Profit after tax', s.pat, 'inr');
  add('cash', 'Closing cash and bank', s.cashClosing, 'inr');

  for (const l of s.lines) {
    const k = `line.${l.code}`;
    add(`${k}.revenue`, `${l.name} revenue`, l.revenue, 'inr');
    add(`${k}.direct`, `${l.name} direct costs`, l.direct, 'inr');
    add(`${k}.direct_oh`, `${l.name} direct overheads`, l.directOverheads, 'inr');
    add(`${k}.ebitda`, `${l.name} EBITDA`, l.ebitda, 'inr');
    add(`${k}.ebitda_pct`, `${l.name} EBITDA margin`, l.ebitdaPct, 'pct');
    if (s.revenue) add(`${k}.share`, `${l.name} share of revenue`, l.revenue / s.revenue, 'pct');
  }

  const p = previous?.statement;
  if (p) {
    add('prev.revenue', 'Revenue last month', p.revenue, 'inr');
    add('prev.ebitda', 'EBITDA last month', p.ebitda, 'inr');
    add('prev.ebitda_pct', 'EBITDA margin last month', p.ebitdaPct, 'pct');
    add('prev.pat', 'Profit after tax last month', p.pat, 'inr');
    add('prev.cash', 'Closing cash last month', p.cashClosing, 'inr');
    add('change.revenue', 'Change in revenue', s.revenue - p.revenue, 'inr');
    add('change.ebitda', 'Change in EBITDA', s.ebitda - p.ebitda, 'inr');
    add('change.cash', 'Change in cash', s.cashClosing - p.cashClosing, 'inr');
    if (p.revenue) add('change.revenue_pct', 'Change in revenue', (s.revenue - p.revenue) / Math.abs(p.revenue), 'pct');
    if (s.ebitdaPct !== null && p.ebitdaPct !== null) add('change.ebitda_pct_pts', 'Change in EBITDA margin (points)', (s.ebitdaPct - p.ebitdaPct), 'pct');
  }

  const sal = now.salary;
  if (sal) {
    add('salary.gross', 'Staff cost from entomo', sal.gross, 'inr');
    add('salary.employees', 'People on the timesheet', sal.employees, 'count');
    add('salary.hours', 'Timesheet hours', sal.hours, 'hours');
    add('salary.billable_hours', 'Hours on customers', sal.billableHours, 'hours');
    if (sal.hours) add('salary.utilisation', 'Share of hours on customers', sal.billableHours / sal.hours, 'pct');
    add('salary.unallocated', 'Staff cost not on any client', sal.unallocated, 'inr');
    const customerCost = sal.customers.filter((c) => c.kind === 'customer').reduce((t, c) => t + c.cost, 0);
    sal.customers.slice(0, 12).forEach((c) => {
      const k = `customer.${c.customer}`;
      add(`${k}.cost`, `${c.customer} staff cost`, c.cost, 'inr');
      add(`${k}.hours`, `${c.customer} hours`, c.hours, 'hours');
      if (c.kind === 'customer' && customerCost) add(`${k}.share`, `${c.customer} share of customer staff cost`, c.cost / customerCost, 'pct');
    });
  }

  for (const c of now.checks) {
    if (c.status === 'fail' || c.status === 'noted' || c.status === 'warn') {
      const m = c.detail?.match(/-?[\d,]+(?:\.\d+)?/);
      if (m) add(`check.${c.code}`, `${c.label}: ${c.detail}`, Number(m[0].replace(/,/g, '')), c.detail?.includes('%') ? 'count' : 'inr');
    }
  }
  return facts;
}
