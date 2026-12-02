import { paise, type SalaryFlag, type SalarySplit, type TimesheetRow } from '../model';

/**
 * MIS — splits each employee's gross pay over the clients they logged hours to (docs/specs/mis/
 * PLAN.md, section 8). Pure. The arithmetic is the cost-centre sheet's:
 *
 *   cost per hour      = gross earnings ÷ timesheet hours
 *   cost for a client  = cost per hour × hours logged to that client
 *   unallocated        = gross − Σ client cost   (hours not booked to any column)
 *
 * The employee's service line is fixed (from the master); the clients change every month.
 *
 * Flags, for the review grid:
 *   hours_mismatch  the client hours do not add up to the timesheet hours
 *   no_gross        the gross earnings cell is blank
 *   unpaid_hours    hours logged with a zero or blank gross
 *   copied_hours    exactly the same client hours as last month (a copied timesheet?)
 *   cost_spike      cost per hour more than twice last month's (e.g. 40 h on a full salary)
 *   unmatched       not yet in the employee master
 */

export type SplitEmployee = { id: string; name: string; serviceLineId: string | null };

export type PreviousMonth = { hours: Record<string, number>; costPerHour: number | null };

function sameHours(a: Record<string, number>, b: Record<string, number>): boolean {
  const ka = Object.keys(a);
  if (ka.length === 0 || ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Math.abs((b[k] ?? NaN) - a[k]) < 0.001);
}

export function splitRow(row: TimesheetRow, employee: SplitEmployee | null, previous?: PreviousMonth): SalarySplit {
  const gross = row.gross ?? 0;
  const timesheetHours = row.timesheetHours ?? 0;
  const bookedHours = Object.values(row.hours).reduce((s, h) => s + h, 0);
  const costPerHour = timesheetHours > 0 && gross ? gross / timesheetHours : null;

  const cost: Record<string, number> = {};
  let allocated = 0;
  if (costPerHour !== null) {
    for (const [col, h] of Object.entries(row.hours)) {
      const c = paise(costPerHour * h);
      cost[col] = c;
      allocated += c;
    }
  }

  const flags: SalaryFlag[] = [];
  if (!employee) flags.push('unmatched');
  if (Math.abs(bookedHours - timesheetHours) >= 0.01) flags.push('hours_mismatch');
  if (row.gross == null) flags.push('no_gross');
  if (!gross && bookedHours > 0) flags.push('unpaid_hours');
  if (previous && sameHours(row.hours, previous.hours)) flags.push('copied_hours');
  if (previous?.costPerHour && costPerHour && costPerHour > 2 * previous.costPerHour) flags.push('cost_spike');

  return {
    rowId: row.rowId ?? null,
    kind: row.kind ?? 'fte',
    edited: row.edited ?? false,
    employeeId: employee?.id ?? null,
    name: employee?.name ?? row.rawName,
    serviceLineId: employee?.serviceLineId ?? null,
    gross: paise(gross),
    timesheetHours,
    bookedHours: Math.round(bookedHours * 100) / 100,
    costPerHour,
    cost,
    unallocated: paise(gross - allocated),
    flags,
  };
}

/** Splits every row. `employeeOf` maps a source row to its master employee. */
export function splitSalaries(
  rows: TimesheetRow[],
  employeeOf: (row: TimesheetRow) => SplitEmployee | null,
  previousOf: (employeeId: string) => PreviousMonth | undefined = () => undefined,
): SalarySplit[] {
  return rows.map((r) => {
    const e = employeeOf(r);
    return splitRow(r, e, e ? previousOf(e.id) : undefined);
  });
}
