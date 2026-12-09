import type { StartPoint } from '@/lib/projects/start-point';

/**
 * Reads the cell values of the onboarding CSV: the start phase, a day and a month. Excel saves a
 * date in a CSV the way the cell shows it, so several spellings are read. Day-first is the Indian
 * order and wins; a month-first date is read only when it cannot be anything else ("3/15/2019").
 */

const START_ALIASES: Record<string, StartPoint> = {
  incorporation: 'incorporation',
  inc: 'incorporation',
  incorp: 'incorporation',
  preincorporation: 'incorporation',
  new: 'incorporation',
  newcompany: 'incorporation',
  registration: 'registrations',
  registrations: 'registrations',
  reg: 'registrations',
  regn: 'registrations',
  postincorporation: 'registrations',
  compliance: 'compliances',
  compliances: 'compliances',
  comp: 'compliances',
  compl: 'compliances',
  operationalreadiness: 'compliances',
};

/** The start phase a cell names ("Compliances", "Compl.", "Reg", "Post-Incorporation"), or null. */
export function parseStartPhase(text: string): StartPoint | null {
  return START_ALIASES[text.toLowerCase().replace(/[^a-z]/g, '')] ?? null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** The month number (1 to 12) a word names: "Apr", "April", "Sept". */
function monthOfWord(word: string): number | null {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (w.length < 3) return null;
  const at = MONTHS.findIndex((m) => w.startsWith(m));
  if (at < 0) return null;
  // Any start of the full name counts ("Sep", "Sept", "Septem"); "Junk" does not.
  const full = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'][at]!;
  return full.startsWith(w) || w === 'sept' ? at + 1 : null;
}

/** A two-digit year as a four-digit one: 00 to 79 are 2000s, 80 to 99 are 1900s. */
function fullYear(text: string): number {
  const n = Number(text);
  if (text.length > 2) return n;
  return n <= 79 ? 2000 + n : 1900 + n;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** `YYYY-MM-DD` when the day exists (no 31 June), else null. */
function isoOf(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

export type DayRead = { ok: true; iso: string; monthFirst?: boolean } | { ok: false };

/**
 * A day from a cell: `2019-03-15`, `15-03-2019`, `15/03/19`, `15.03.2019`, `15-Mar-2019`,
 * `15 March 2019`. Impossible dates ("31-06-2026") are refused.
 */
export function parseDay(text: string): DayRead {
  const t = text.trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
  if (m) {
    const iso = isoOf(Number(m[1]), Number(m[2]), Number(m[3]));
    return iso ? { ok: true, iso } : { ok: false };
  }
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(t);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const year = fullYear(m[3]!);
    const dayFirst = isoOf(year, b, a);
    if (dayFirst) return { ok: true, iso: dayFirst };
    // Only a date that cannot be day-first is read month-first ("3/15/2019").
    const monthFirst = b > 12 ? isoOf(year, a, b) : null;
    return monthFirst ? { ok: true, iso: monthFirst, monthFirst: true } : { ok: false };
  }
  m = /^(\d{1,2})[\s-]+([A-Za-z]{3,9})\.?,?[\s-]+(\d{2}|\d{4})$/.exec(t);
  if (m) {
    const month = monthOfWord(m[2]!);
    const iso = month ? isoOf(fullYear(m[3]!), month, Number(m[1])) : null;
    return iso ? { ok: true, iso } : { ok: false };
  }
  return { ok: false };
}

/**
 * The first day of the month a cell names: `Apr 2026`, `April 2026`, `Apr-26`, `Apr'26`,
 * `2026-04`, `04/2026`, or any day `parseDay` reads (its month is taken).
 */
export function parseMonth(text: string): string | null {
  const t = text.trim();
  let m = /^([A-Za-z]{3,9})\.?[\s\-'’]*(\d{2}|\d{4})$/.exec(t);
  if (m) {
    const month = monthOfWord(m[1]!);
    const year = fullYear(m[2]!);
    return month && year >= 1900 && year <= 2100 ? `${year}-${pad(month)}-01` : null;
  }
  m = /^(\d{4})[-/.](\d{1,2})$/.exec(t);
  if (m) {
    const month = Number(m[2]);
    return month >= 1 && month <= 12 ? `${m[1]}-${pad(month)}-01` : null;
  }
  m = /^(\d{1,2})[-/.](\d{4})$/.exec(t);
  if (m) {
    const month = Number(m[1]);
    return month >= 1 && month <= 12 ? `${m[2]}-${pad(month)}-01` : null;
  }
  const day = parseDay(t);
  return day.ok ? `${day.iso.slice(0, 7)}-01` : null;
}

/** A CIN as the MCA issues it: listing, industry, state, year, ownership and a number. */
export const CIN_PATTERN = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/;
