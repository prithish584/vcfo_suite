import type { StaffAreaContext } from './staff-areas';
import type { AskTool } from './types';

/**
 * CALCULATE (docs/specs/ask-general/SPEC.md, Changes 6; loop item 3.3).
 *
 * Arithmetic, GST, TDS and date sums for the chat, so the model never does sums in its head. The
 * expression is read by a small recursive-descent parser over numbers, + - * / ^, brackets, a
 * percent sign and the words "of", "lakh" and "crore". Nothing is evaluated as code: there is no
 * `eval`, no `Function` and no variable or function lookup, and any other word is refused.
 *
 * Amounts are rounded to paise. Figures come back as plain numbers and in the Indian grouping
 * (1,25,000), so the answer can quote them as they are.
 */

const MAX_EXPRESSION = 300;

export class CalcError extends Error {}

type Token = { kind: 'num'; value: number } | { kind: 'op'; value: string };

const WORD_MULTIPLIERS: Record<string, number> = {
  lakh: 1e5,
  lakhs: 1e5,
  lac: 1e5,
  lacs: 1e5,
  crore: 1e7,
  crores: 1e7,
  cr: 1e7,
};

/** Splits an expression into numbers and operators; any other character or word is refused. */
function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const text = source.replace(/₹|\brs\.?|\binr\b/gi, ' ');
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    // A number may use Indian or western grouping (1,25,000 or 125,000) and a decimal part.
    const num = /^(\d[\d,]*(?:\.\d+)?|\.\d+)/.exec(text.slice(i));
    if (num) {
      const raw = num[1]!;
      if (raw.includes(',') && !/^\d{1,3}(?:,\d{2})*,\d{3}(?:\.\d+)?$|^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(raw)) {
        throw new CalcError(`"${raw}" is not a number I can read.`);
      }
      tokens.push({ kind: 'num', value: Number(raw.replace(/,/g, '')) });
      i += raw.length;
      continue;
    }
    const word = /^[a-z]+/i.exec(text.slice(i));
    if (word) {
      const w = word[0].toLowerCase();
      if (w === 'of' || w === 'x' || w === 'times') tokens.push({ kind: 'op', value: '*' });
      else if (w in WORD_MULTIPLIERS) tokens.push({ kind: 'op', value: w });
      else throw new CalcError(`"${word[0]}" is not something I can calculate. Use numbers, + - * / ^, brackets, %, "of", "lakh" or "crore".`);
      i += word[0].length;
      continue;
    }
    if ('+-*/^()%×÷'.includes(ch)) {
      tokens.push({ kind: 'op', value: ch === '×' ? '*' : ch === '÷' ? '/' : ch });
      i += 1;
      continue;
    }
    throw new CalcError(`"${ch}" is not allowed in a calculation.`);
  }
  return tokens;
}

/**
 * Grammar:
 *   expr    := term (('+' | '-') term)*
 *   term    := power (('*' | '/') power)*
 *   power   := unary ('^' power)?
 *   unary   := '-' unary | '+' unary | postfix
 *   postfix := primary ('%' | 'lakh' | 'crore')*
 *   primary := number | '(' expr ')'
 */
function parse(tokens: Token[]): number {
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (value: string) => {
    const t = peek();
    return t?.kind === 'op' && t.value === value;
  };

  function expr(): number {
    let value = term();
    while (isOp('+') || isOp('-')) {
      const op = (tokens[pos++] as Token).value;
      const right = term();
      value = op === '+' ? value + right : value - right;
    }
    return value;
  }
  function term(): number {
    let value = power();
    while (isOp('*') || isOp('/')) {
      const op = (tokens[pos++] as Token).value;
      const right = power();
      if (op === '/' && right === 0) throw new CalcError('That divides by zero.');
      value = op === '*' ? value * right : value / right;
    }
    return value;
  }
  function power(): number {
    const base = unary();
    if (isOp('^')) {
      pos += 1;
      return base ** power();
    }
    return base;
  }
  function unary(): number {
    if (isOp('-')) {
      pos += 1;
      return -unary();
    }
    if (isOp('+')) {
      pos += 1;
      return unary();
    }
    return postfix();
  }
  function postfix(): number {
    let value = primary();
    for (;;) {
      const t = peek();
      if (t?.kind !== 'op') break;
      if (t.value === '%') value /= 100;
      else if (t.value in WORD_MULTIPLIERS) value *= WORD_MULTIPLIERS[t.value]!;
      else break;
      pos += 1;
    }
    return value;
  }
  function primary(): number {
    const t = tokens[pos++];
    if (!t) throw new CalcError('The calculation ends too early.');
    if (t.kind === 'num') return t.value;
    if (t.value === '(') {
      const value = expr();
      if (!isOp(')')) throw new CalcError('A bracket is not closed.');
      pos += 1;
      return value;
    }
    throw new CalcError(`"${t.value}" is in the wrong place.`);
  }

  const value = expr();
  if (pos < tokens.length) throw new CalcError(`"${(tokens[pos] as Token).value}" is in the wrong place.`);
  return value;
}

/** Evaluates an arithmetic expression safely. Throws CalcError on anything it cannot read. */
export function evaluateExpression(source: string): number {
  if (typeof source !== 'string' || !source.trim()) throw new CalcError('Give me something to calculate.');
  if (source.length > MAX_EXPRESSION) throw new CalcError('That calculation is too long.');
  const value = parse(tokenize(source));
  if (!Number.isFinite(value)) throw new CalcError('The result is too large to show.');
  return value;
}

/** Rounds to paise. */
export const toPaise = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** 125000 as "1,25,000" (Indian grouping, up to two decimals). */
export const indian = (n: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(n);

/** Reads a number argument that may be written with commas, a rupee sign or "lakh". */
function amountOf(raw: unknown, label: string): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) return evaluateExpression(raw);
  throw new CalcError(`Give me the ${label}.`);
}

/** Reads a rate as a percentage: 18, "18" and "18%" all mean 18 per cent. */
function rateOf(raw: unknown, fallback?: number): number {
  if (raw === undefined || raw === null || raw === '') {
    if (fallback === undefined) throw new CalcError('Give me the rate.');
    return fallback;
  }
  const value = typeof raw === 'string' ? Number(raw.replace(/%/g, '').trim()) : Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 100) throw new CalcError('The rate must be a percentage between 0 and 100.');
  return value;
}

export type GstResult = {
  taxable: number;
  rate: number;
  gst: number;
  total: number;
  split: { cgst: number; sgst: number } | { igst: number };
};

/**
 * GST on an amount. Exclusive by default (the amount is the taxable value); `inclusive` treats it as
 * the total and backs the tax out. Within a state the tax splits half CGST and half SGST; between
 * states it is all IGST.
 */
export function gst(amount: number, rate: number, opts: { inclusive?: boolean; interState?: boolean } = {}): GstResult {
  const taxable = opts.inclusive ? toPaise((amount * 100) / (100 + rate)) : toPaise(amount);
  const total = opts.inclusive ? toPaise(amount) : toPaise(amount + (amount * rate) / 100);
  const tax = toPaise(total - taxable);
  const half = toPaise(tax / 2);
  return {
    taxable,
    rate,
    gst: tax,
    total,
    split: opts.interState ? { igst: tax } : { cgst: half, sgst: toPaise(tax - half) },
  };
}

/**
 * The firm's common TDS rates in per cent, by the section names staff still use. A rate passed in
 * the call always wins, so a change in the law or a lower-deduction certificate is one argument away.
 */
export const TDS_RATES: Readonly<Record<string, { rate: number; label: string }>> = {
  '194A': { rate: 10, label: 'Interest other than on securities' },
  '194C_individual': { rate: 1, label: 'Contractor, individual or HUF' },
  '194C': { rate: 2, label: 'Contractor, others' },
  '194H': { rate: 2, label: 'Commission or brokerage' },
  '194I_plant': { rate: 2, label: 'Rent of plant or machinery' },
  '194I': { rate: 10, label: 'Rent of land, building or furniture' },
  '194J_technical': { rate: 2, label: 'Fees for technical services' },
  '194J': { rate: 10, label: 'Fees for professional services' },
  '194Q': { rate: 0.1, label: 'Purchase of goods' },
  '194T': { rate: 10, label: 'Payments by a firm to its partners' },
};

/** Without a PAN, TDS is at least 20 per cent (section 206AA). */
export const NO_PAN_RATE = 20;

export function tds(amount: number, opts: { section?: string; rate?: number; noPan?: boolean } = {}) {
  const key = opts.section?.toUpperCase().replace(/\s+/g, '').replace('_INDIVIDUAL', '_individual').replace('_PLANT', '_plant').replace('_TECHNICAL', '_technical');
  const known = key ? TDS_RATES[key] : undefined;
  if (opts.rate === undefined && !known) {
    throw new CalcError(`I do not have a rate for section ${opts.section ?? '(none)'}. Give me the rate, or one of: ${Object.keys(TDS_RATES).join(', ')}.`);
  }
  let rate = opts.rate ?? known!.rate;
  if (opts.noPan) rate = Math.max(rate, NO_PAN_RATE);
  const deducted = toPaise((amount * rate) / 100);
  return { amount: toPaise(amount), section: known ? key : opts.section ?? null, label: known?.label ?? null, rate, tds: deducted, net: toPaise(amount - deducted) };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * Reads a date as staff write it: 2026-09-30, 30/09/2026 (day first), "30 Sep 2026", "Sep 30" or
 * "1 Apr" (the year defaults to `year`). Dates are calendar days in UTC, so a difference never moves
 * by a daylight-saving hour.
 */
export function parseDay(raw: unknown, year: number): Date {
  if (typeof raw !== 'string' || !raw.trim()) throw new CalcError('Give me the dates.');
  const s = raw.trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1').replace(/,/g, ' ');
  let y: number | undefined;
  let m: number | undefined;
  let d: number | undefined;
  let match: RegExpExecArray | null;
  if ((match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/.exec(s))) {
    [d, m] = [Number(match[1]), Number(match[2])];
    y = match[3] ? Number(match[3].length === 2 ? `20${match[3]}` : match[3]) : year;
  } else if ((match = /^(\d{1,2})\s+([a-z]+)\.?(?:\s+(\d{4}))?$/.exec(s))) {
    d = Number(match[1]);
    m = MONTHS.indexOf(match[2]!.slice(0, 3)) + 1;
    y = match[3] ? Number(match[3]) : year;
  } else if ((match = /^([a-z]+)\.?\s+(\d{1,2})(?:\s+(\d{4}))?$/.exec(s))) {
    m = MONTHS.indexOf(match[1]!.slice(0, 3)) + 1;
    d = Number(match[2]);
    y = match[3] ? Number(match[3]) : year;
  }
  if (!y || !m || !d || m < 1) throw new CalcError(`"${raw}" is not a date I can read. Use a form like 30 Sep 2026 or 2026-09-30.`);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) throw new CalcError(`"${raw}" is not a real date.`);
  return date;
}

const DAY_MS = 86_400_000;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export function daysBetween(from: Date, to: Date) {
  const days = Math.round((to.getTime() - from.getTime()) / DAY_MS);
  return { from: isoDay(from), to: isoDay(to), days, inclusiveDays: days + Math.sign(days || 1) };
}

export function addDays(from: Date, days: number) {
  return { from: isoDay(from), days, date: isoDay(new Date(from.getTime() + days * DAY_MS)) };
}

/** Runs one calculation from the tool input. Exported for tests; the tool wraps it with error copy. */
export function calculate(input: Record<string, unknown>, now: Date = new Date()): Record<string, unknown> {
  const op = typeof input.op === 'string' ? input.op : 'arithmetic';
  const year = now.getUTCFullYear();
  switch (op) {
    case 'arithmetic': {
      const result = evaluateExpression(String(input.expression ?? ''));
      const rounded = Math.round(result * 1e6) / 1e6;
      return { op, expression: input.expression, result: rounded, formatted: indian(rounded) };
    }
    case 'gst': {
      const result = gst(amountOf(input.amount, 'amount'), rateOf(input.rate, 18), {
        inclusive: input.inclusive === true,
        interState: input.interState === true,
      });
      return { op, ...result, formatted: { taxable: indian(result.taxable), gst: indian(result.gst), total: indian(result.total) } };
    }
    case 'tds': {
      const result = tds(amountOf(input.amount, 'amount'), {
        section: typeof input.section === 'string' ? input.section : undefined,
        rate: input.rate === undefined || input.rate === null || input.rate === '' ? undefined : rateOf(input.rate),
        noPan: input.noPan === true,
      });
      return { op, ...result, formatted: { tds: indian(result.tds), net: indian(result.net) }, note: 'Rates are the common ones; pass rate to use another (for example under a lower-deduction certificate).' };
    }
    case 'days_between':
      return { op, ...daysBetween(parseDay(input.from, year), parseDay(input.to, year)) };
    case 'add_days': {
      const days = Number(input.days);
      if (!Number.isInteger(days) || Math.abs(days) > 36_600) throw new CalcError('Give me a whole number of days.');
      return { op, ...addDays(parseDay(input.from, year), days) };
    }
    default:
      throw new CalcError(`I do not know the calculation "${op}". Use arithmetic, gst, tds, days_between or add_days.`);
  }
}

export const CALCULATE_TOOL: AskTool<StaffAreaContext> = {
  definition: {
    name: 'calculate',
    description:
      'Exact sums so you never calculate in your head. op "arithmetic" takes an expression with numbers (1,25,000 is fine), + - * / ^, brackets, %, "of", "lakh" and "crore". op "gst" takes amount, rate (default 18), inclusive and interState and gives the CGST/SGST or IGST split. op "tds" takes amount and a section (194C, 194C_individual, 194H, 194I, 194I_plant, 194J, 194J_technical, 194A, 194Q, 194T) or a rate, and noPan. op "days_between" takes from and to; op "add_days" takes from and days. Dates may be 2026-09-30, 30/09/2026 or 30 Sep; the year defaults to this year. Read only.',
    input_schema: {
      type: 'object',
      properties: {
        op: { type: 'string', enum: ['arithmetic', 'gst', 'tds', 'days_between', 'add_days'] },
        expression: { type: 'string', description: 'For arithmetic, for example "18% of 1,25,000" or "(45000 + 12500) * 12"' },
        amount: { type: ['number', 'string'], description: 'For gst and tds' },
        rate: { type: ['number', 'string'], description: 'A percentage, for example 18' },
        inclusive: { type: 'boolean', description: 'For gst: the amount already includes GST' },
        interState: { type: 'boolean', description: 'For gst: supply between states, so IGST' },
        section: { type: 'string', description: 'For tds, for example 194J' },
        noPan: { type: 'boolean', description: 'For tds: the payee has no PAN (at least 20%)' },
        from: { type: 'string', description: 'A date' },
        to: { type: 'string', description: 'A date' },
        days: { type: 'number', description: 'For add_days; negative goes back' },
      },
      required: ['op'],
      additionalProperties: false,
    },
  },
  run: async ({ data }, input) => {
    try {
      return calculate(input, data?.now ?? new Date());
    } catch (error) {
      if (error instanceof CalcError) return { error: 'cannot_calculate', message: error.message };
      throw error;
    }
  },
};

export const CALCULATE_TOOLS: Readonly<Record<string, AskTool<StaffAreaContext>>> = { calculate: CALCULATE_TOOL };
