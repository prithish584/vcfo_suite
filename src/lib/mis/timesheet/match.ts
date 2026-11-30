import type { TimesheetRow } from '../model';

/**
 * MIS — matches the rows of an entomo upload to the book's employee master, and its client
 * columns to the columns already set up (docs/specs/mis/PLAN.md, section 8). Pure.
 *
 * An employee is matched by, in order: the employee code (leading zeros ignored, so "000003" and
 * "3" agree), then a saved alias or the master name (case, dots and extra spaces ignored). A name
 * that fits two employees is not guessed: the row is listed as new so someone picks.
 */

export type MasterEmployee = { id: string; code: string | null; name: string; aliases: string[] };

export type MatchResult = {
  /** Source row → employee id. */
  matched: Map<number, string>;
  /** Rows nobody in the master fits. */
  unmatched: TimesheetRow[];
  /** Rows whose name fits more than one employee. */
  ambiguous: TimesheetRow[];
  /** Client columns not yet set up, in sheet order. */
  newColumns: string[];
};

export function nameKey(name: string): string {
  return name.toLowerCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
}

export function codeKey(code: string): string {
  const c = code.trim().toLowerCase();
  return /^\d+$/.test(c) ? c.replace(/^0+(?=\d)/, '') : c;
}

export function columnKey(name: string): string {
  return name.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function matchTimesheet(
  rows: TimesheetRow[],
  employees: MasterEmployee[],
  columns: string[],
  knownColumnKeys: Iterable<string>,
): MatchResult {
  const byCode = new Map<string, string>();
  const byName = new Map<string, Set<string>>();
  for (const e of employees) {
    if (e.code) byCode.set(codeKey(e.code), e.id);
    for (const n of [e.name, ...e.aliases]) {
      const k = nameKey(n);
      if (!k) continue;
      if (!byName.has(k)) byName.set(k, new Set());
      byName.get(k)!.add(e.id);
    }
  }

  const matched = new Map<number, string>();
  const unmatched: TimesheetRow[] = [];
  const ambiguous: TimesheetRow[] = [];
  for (const row of rows) {
    const viaCode = row.rawCode ? byCode.get(codeKey(row.rawCode)) : undefined;
    if (viaCode) {
      matched.set(row.sourceRow, viaCode);
      continue;
    }
    const ids = byName.get(nameKey(row.rawName));
    if (ids && ids.size === 1) matched.set(row.sourceRow, [...ids][0]);
    else if (ids && ids.size > 1) ambiguous.push(row);
    else unmatched.push(row);
  }

  const known = new Set([...knownColumnKeys].map(columnKey));
  const newColumns = columns.filter((c) => !known.has(columnKey(c)));
  return { matched, unmatched, ambiguous, newColumns };
}
