import { paise, type CustomerCost, type SalarySplit, type SalarySummary, type TimesheetColumnKind } from './model';

/**
 * MIS — rolls the month's salary split up by customer and by service line (docs/specs/mis/PLAN.md,
 * sections 7 and 8). Pure.
 *
 * Several timesheet columns can be one customer (Client K Site 1 and Client K Site 2 are two sites of
 * Client K). Columns set up as `internal` (Acme-Internal) or `presales` (Future Client, Prospects)
 * are kept as their own rows so the dashboard can show them as overhead, not customer cost.
 * A column nobody has set up yet counts as a customer under its own name.
 */

export type ColumnSetup = { name: string; kind: TimesheetColumnKind; customer: string | null };

/** Key for an employee with no service line yet. */
export const NO_LINE = 'unassigned';

const colKey = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Adds the pay register's EOR staff to the month's summary (owner, 3 Dec 2026). Each EOR person works
 * for one client, named in the EOR tab's Cost Center, so their whole gross pay is that client's staff
 * cost, with no hours. It joins a customer row of the same name, or becomes its own customer row.
 * `gross` and `employees` stay the Employees and Consultants tabs' figures; `eor` carries the EOR total.
 */
export function addEorCosts(summary: SalarySummary, eor: Array<{ client: string; people: number; gross: number }> | undefined): SalarySummary {
  if (!eor?.length) return summary;
  const customers = summary.customers.map((c) => ({ ...c, byLine: { ...c.byLine } }));
  for (const e of eor) {
    const row = customers.find((c) => c.kind === 'customer' && colKey(c.customer) === colKey(e.client));
    if (row) row.cost = paise(row.cost + e.gross);
    else customers.push({ customer: e.client, kind: 'customer', hours: 0, cost: paise(e.gross), byLine: {} });
  }
  customers.sort((a, b) => (a.kind === b.kind ? b.cost - a.cost : a.kind === 'customer' ? -1 : b.kind === 'customer' ? 1 : a.kind < b.kind ? -1 : 1));
  return {
    ...summary,
    customers,
    eor: { people: eor.reduce((t, e) => t + e.people, 0), gross: paise(eor.reduce((t, e) => t + e.gross, 0)) },
  };
}

export function summariseSalaries(splits: SalarySplit[], columns: ColumnSetup[]): SalarySummary {
  const setup = new Map(columns.map((c) => [colKey(c.name), c]));
  const customers = new Map<string, CustomerCost>();
  const byLine: Record<string, number> = {};
  let gross = 0;
  let hours = 0;
  let billableHours = 0;
  let unallocated = 0;

  for (const s of splits) {
    const line = s.serviceLineId ?? NO_LINE;
    gross += s.gross;
    hours += s.timesheetHours;
    unallocated += s.unallocated;
    byLine[line] = (byLine[line] ?? 0) + s.gross;
    for (const [col, cost] of Object.entries(s.cost)) {
      const c = setup.get(colKey(col));
      const kind: TimesheetColumnKind = c?.kind ?? 'customer';
      const name = (kind === 'customer' ? c?.customer : null) || c?.name || col;
      const key = `${kind}:${colKey(name)}`;
      const row = customers.get(key) ?? { customer: name, kind, hours: 0, cost: 0, byLine: {} };
      // Hours come from the split's cost cell back through the cost per hour, to stay with the sheet.
      const h = s.costPerHour ? cost / s.costPerHour : 0;
      row.hours += h;
      row.cost += cost;
      row.byLine[line] = paise((row.byLine[line] ?? 0) + cost);
      customers.set(key, row);
      if (kind === 'customer') billableHours += h;
    }
  }

  const list = [...customers.values()]
    .map((c) => ({ ...c, hours: Math.round(c.hours * 100) / 100, cost: paise(c.cost) }))
    .sort((a, b) => (a.kind === b.kind ? b.cost - a.cost : a.kind === 'customer' ? -1 : b.kind === 'customer' ? 1 : a.kind < b.kind ? -1 : 1));

  return {
    employees: splits.length,
    gross: paise(gross),
    hours: Math.round(hours * 100) / 100,
    billableHours: Math.round(billableHours * 100) / 100,
    unallocated: paise(unallocated),
    customers: list,
    byLine: Object.fromEntries(Object.entries(byLine).map(([k, v]) => [k, paise(v)])),
  };
}
