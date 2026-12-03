/**
 * The rule that lines up the totals of the three MIS tables side by side (owner, 3 Dec 2026): every
 * table is stretched to the same number of rows, the view's closing summary rows move to the end, and
 * blank ruled rows fill the gap between its body and them, so the totals of the three sections sit on
 * one line and nothing follows them. A table with no closing total simply ends in blank rows.
 *
 * The closing summary rows are the trailing run of `total` and `subtotal` rows. It is the rule of the
 * Excel report's MIS sheet (`paddedLines` in `report/workbook.ts`, which looks at totals only): no
 * full table ends in a subtotal, so the two agree there. The dashboard's short table drops the "rest"
 * rows, which leaves "Staff cost charged to clients" right above "Total cost"; counting subtotals
 * keeps the two highlighted rows together at the bottom instead of leaving the subtotal above the
 * blank rows. Pure.
 */

type Kinded = { kind?: string };

const closing = (r: Kinded) => r.kind === 'total' || r.kind === 'subtotal';

/** How many rows at the end of `rows` are closing summary rows, counted from the last. */
export function trailingTotals<T extends Kinded>(rows: readonly T[]): number {
  let n = 0;
  while (n < rows.length && closing(rows[rows.length - 1 - n])) n++;
  return n;
}

/**
 * `rows` stretched to `length` with `blank()` rows inserted just before the closing summary rows. A
 * table already as long as `length`, or longer, comes back unchanged.
 */
export function padToTotals<T extends Kinded>(rows: readonly T[], length: number, blank: () => T): T[] {
  const cut = rows.length - trailingTotals(rows);
  const fill = Math.max(0, length - rows.length);
  return [...rows.slice(0, cut), ...Array.from({ length: fill }, blank), ...rows.slice(cut)];
}
