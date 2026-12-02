/**
 * MIS report — turns a table cell's `calc` (src/lib/mis/section-views.ts) into an Excel formula.
 *
 * A `calc` is plain arithmetic (+ − * / and brackets) over numbers and these tokens, all relative
 * to the cell's own table:
 * - `{i:N}`      the cell in the same column on row N of the table (a negative N counts from the end);
 * - `{c:M}`      the cell on the same row in column M;
 * - `{i:N,c:M}`  the cell on row N in column M;
 * - `{sum}`      the same column added up over every row above this one;
 * - `{plain}`    the same column added up over the table's plain rows (no total, subtotal or "rest").
 *
 * The formula is only used when it gives the figure the app shows: `resolveCalc` works it out from the
 * cells as written and returns null when a cell it needs is empty or the result differs, so a sheet
 * never shows a formula that disagrees with the dashboard. Pure.
 */

export type CalcContext = {
  /** This cell's row and column in its table, 0-based. */
  row: number;
  col: number;
  /** How many rows the table has, and each row's kind. */
  kinds: Array<string | undefined>;
  /** The A1 address of a table cell. */
  ref: (row: number, col: number) => string;
  /** The number written in a table cell, or null when it holds none. */
  val: (row: number, col: number) => number | null;
};

/** Works out plain arithmetic; null when the text is not arithmetic or it divides by zero. */
export function evaluate(expr: string): number | null {
  let at = 0;
  const peek = () => expr[at];
  const skip = () => {
    while (expr[at] === ' ') at++;
  };
  const factor = (): number => {
    skip();
    if (peek() === '(') {
      at++;
      const v = sum();
      skip();
      if (peek() !== ')') throw new Error('bracket');
      at++;
      return v;
    }
    if (peek() === '-') {
      at++;
      return -factor();
    }
    const m = /^\d+(\.\d+)?/.exec(expr.slice(at));
    if (!m) throw new Error('number');
    at += m[0].length;
    return Number(m[0]);
  };
  const term = (): number => {
    let v = factor();
    for (;;) {
      skip();
      const op = peek();
      if (op !== '*' && op !== '/') return v;
      at++;
      const w = factor();
      if (op === '/' && w === 0) throw new Error('zero');
      v = op === '*' ? v * w : v / w;
    }
  };
  const sum = (): number => {
    let v = term();
    for (;;) {
      skip();
      const op = peek();
      if (op !== '+' && op !== '-') return v;
      at++;
      const w = term();
      v = op === '+' ? v + w : v - w;
    }
  };
  try {
    const v = sum();
    skip();
    return at === expr.length && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

/** A number inside an expression: negatives in brackets, so "a-(-5)" stays arithmetic. */
const lit = (v: number) => (v < 0 ? `(${v})` : String(v));

/**
 * The Excel formula for `calc` at this cell and the figure it gives, or null when it cannot be
 * written (a cell it reads is empty, or it is not arithmetic).
 */
export function resolveCalc(calc: string, ctx: CalcContext): { formula: string; value: number } | null {
  const n = ctx.kinds.length;
  let ok = true;
  const sumOf = (rows: number[]): { f: string; v: number } | null => {
    if (!rows.length) return null;
    let v = 0;
    for (const r of rows) v += ctx.val(r, ctx.col) ?? 0;
    const runs = rows.every((r, i) => i === 0 || r === rows[i - 1] + 1);
    const f = runs ? `SUM(${ctx.ref(rows[0], ctx.col)}:${ctx.ref(rows[rows.length - 1], ctx.col)})` : `(${rows.map((r) => ctx.ref(r, ctx.col)).join('+')})`;
    return { f, v };
  };
  const token = (body: string): { f: string; v: number } | null => {
    if (body === 'sum') return sumOf(Array.from({ length: ctx.row }, (_, i) => i));
    if (body === 'plain') return sumOf(ctx.kinds.map((k, i) => (k ? -1 : i)).filter((i) => i >= 0 && i !== ctx.row));
    let row = ctx.row;
    let col = ctx.col;
    for (const part of body.split(',')) {
      const m = /^([ic]):(-?\d+)$/.exec(part.trim());
      if (!m) return null;
      if (m[1] === 'i') row = Number(m[2]) < 0 ? n + Number(m[2]) : Number(m[2]);
      else col = Number(m[2]);
    }
    if (row < 0 || row >= n || (row === ctx.row && col === ctx.col)) return null;
    const v = ctx.val(row, col);
    return v === null ? null : { f: ctx.ref(row, col), v };
  };
  let formula = '';
  let numbers = '';
  let last = 0;
  for (const m of calc.matchAll(/\{([^}]*)\}/g)) {
    const t = token(m[1]);
    if (!t) ok = false;
    const before = calc.slice(last, m.index);
    formula += before + (t?.f ?? '');
    numbers += before + lit(t?.v ?? 0);
    last = (m.index ?? 0) + m[0].length;
  }
  if (!ok) return null;
  formula += calc.slice(last);
  numbers += calc.slice(last);
  const value = evaluate(numbers);
  return value === null ? null : { formula, value };
}
