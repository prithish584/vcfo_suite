import type { MisSnapshot, NoteCategory } from '../model';

/**
 * MIS — what is worth a CFO note this month, ranked (wireframe E, step 2). Pure code, no model: the
 * model writes only about these signals, so the notes stay on the month's real movements and the
 * same month always gets the same choice of topics.
 */

export type Signal = { id: string; category: NoteCategory; weight: number; facts: string[]; hint: string };

export function rankSignals(now: MisSnapshot, previous: MisSnapshot | null = null, limit = 8): Signal[] {
  const out: Signal[] = [];
  const s = now.statement;
  const rev = Math.abs(s.revenue) || 1;

  for (const l of s.lines) {
    if (l.revenue > 0 && l.ebitda < 0) {
      out.push({ id: `loss.${l.code}`, category: 'margin', weight: 100 + Math.abs(l.ebitda) / rev * 100, facts: [`line.${l.code}.ebitda`, `line.${l.code}.ebitda_pct`, `line.${l.code}.revenue`, `line.${l.code}.direct`], hint: `${l.name} lost money this month.` });
    }
  }

  const p = previous?.statement;
  if (p) {
    const revChange = p.revenue ? (s.revenue - p.revenue) / Math.abs(p.revenue) : 0;
    if (Math.abs(revChange) >= 0.1) out.push({ id: 'move.revenue', category: 'margin', weight: 60 + Math.abs(revChange) * 100, facts: ['revenue', 'prev.revenue', 'change.revenue', 'change.revenue_pct'], hint: `Revenue moved ${revChange > 0 ? 'up' : 'down'} against last month.` });
    if (s.ebitdaPct !== null && p.ebitdaPct !== null && Math.abs(s.ebitdaPct - p.ebitdaPct) >= 0.02)
      out.push({ id: 'move.margin', category: 'margin', weight: 70 + Math.abs(s.ebitdaPct - p.ebitdaPct) * 500, facts: ['ebitda_pct', 'prev.ebitda_pct', 'change.ebitda_pct_pts', 'ebitda'], hint: 'The EBITDA margin moved by two points or more.' });
    const cashChange = p.cashClosing ? (s.cashClosing - p.cashClosing) / Math.abs(p.cashClosing) : 0;
    if (Math.abs(cashChange) >= 0.15) out.push({ id: 'move.cash', category: 'cash', weight: 50 + Math.abs(cashChange) * 50, facts: ['cash', 'prev.cash', 'change.cash'], hint: `Cash ${cashChange > 0 ? 'rose' : 'fell'} sharply.` });
  }

  if (s.unallocatedOverheads > 0 && s.unallocatedOverheads / rev >= 0.01) {
    out.push({ id: 'oh.unallocated', category: 'lines', weight: 40 + (s.unallocatedOverheads / rev) * 100, facts: ['unallocated_oh', 'corporate_oh', 'ebitda'], hint: 'Corporate overhead is not allocated to the service lines, so line margins are before it.' });
  }

  for (const c of now.checks) {
    if (c.status === 'fail') out.push({ id: `check.${c.code}`, category: 'checks', weight: 200, facts: [`check.${c.code}`], hint: `Check failing: ${c.label}${c.detail ? ` (${c.detail})` : ''}.` });
    else if (c.status === 'noted') out.push({ id: `check.${c.code}`, category: 'checks', weight: 30, facts: [`check.${c.code}`], hint: `Explained difference: ${c.label}. Note: ${c.note ?? ''}` });
  }

  const sal = now.salary;
  if (sal) {
    const customers = sal.customers.filter((c) => c.kind === 'customer');
    const total = customers.reduce((t, c) => t + c.cost, 0);
    const top = customers[0];
    if (top && total && top.cost / total >= 0.3) {
      out.push({ id: 'customer.concentration', category: 'customers', weight: 45 + (top.cost / total) * 50, facts: [`customer.${top.customer}.cost`, `customer.${top.customer}.hours`, `customer.${top.customer}.share`], hint: `${top.customer} takes a large share of staff time.` });
    }
    if (sal.hours && sal.billableHours / sal.hours < 0.7) {
      out.push({ id: 'salary.utilisation', category: 'salaries', weight: 40 + (0.7 - sal.billableHours / sal.hours) * 100, facts: ['salary.utilisation', 'salary.hours', 'salary.billable_hours'], hint: 'Less than 70% of timesheet hours were on customers.' });
    }
    if (sal.unallocated && sal.gross && sal.unallocated / sal.gross >= 0.02) {
      out.push({ id: 'salary.unallocated', category: 'salaries', weight: 35, facts: ['salary.unallocated', 'salary.gross'], hint: 'Part of the staff cost is on no client (missing or short timesheets).' });
    }
  }

  if (!out.length) out.push({ id: 'summary', category: 'margin', weight: 1, facts: ['revenue', 'ebitda', 'ebitda_pct', 'pat'], hint: 'A steady month: summarise the result.' });
  return out.sort((a, b) => b.weight - a.weight).slice(0, limit);
}
