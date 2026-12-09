import { parsePeriodHint } from '@/lib/dates/period-hint';

/**
 * FOLDER PERIODS — what period a folder or file name in the evidence tree names.
 *
 * The firm files proofs under financial-year folders ("5. FY 2026-27", "FY 2026-27", "2026-27") and
 * month folders below them ("1.April", "04. Apr 2026", "April 2026"). A month folder with no year
 * takes its year from the financial year above it, so "10.January" in FY 2026-27 is January 2027.
 * Quarter ("Q1", "Quarter 2", "Apr-Jun") and half-year ("H1", "Apr-Sep") names are read too.
 *
 * Pure: names in, ISO dates out. Dates are plain strings, so no time zone can move a day.
 */

const pad = (n: number) => String(n).padStart(2, '0');

/** Month words, longest first so "september" wins over "sep". */
const MONTH_WORDS: ReadonlyArray<readonly [string, number]> = [
  ['september', 9],
  ['february', 2],
  ['november', 11],
  ['december', 12],
  ['january', 1],
  ['october', 10],
  ['august', 8],
  ['april', 4],
  ['march', 3],
  ['june', 6],
  ['july', 7],
  ['sept', 9],
  ['jan', 1],
  ['feb', 2],
  ['mar', 3],
  ['apr', 4],
  ['may', 5],
  ['jun', 6],
  ['jul', 7],
  ['aug', 8],
  ['sep', 9],
  ['oct', 10],
  ['nov', 11],
  ['dec', 12],
];
const MONTH_RE = new RegExp(`(?<![a-z])(${MONTH_WORDS.map(([w]) => w).join('|')})(?![a-z])`, 'i');
const MONTH_NUMBER = new Map(MONTH_WORDS);

/** The track-from month as "2026-04", from "2026-04" or any date in that month. */
export function trackFromMonthOf(value: string): string {
  const m = /^(\d{4})-(0[1-9]|1[0-2])(?:-\d{2})?$/.exec(value.trim());
  if (!m) throw new Error(`invalid track-from month: "${value}"`);
  return `${m[1]}-${m[2]}`;
}

/** "2026-04" moved by `n` months. */
export function addMonths(month: string, n: number): string {
  const total = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}

/** The last day of a month, "2026-02" → "2026-02-28". */
export function lastDayOf(month: string): string {
  const day = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  return `${month}-${pad(day)}`;
}

/** The financial year's start year of a month: April 2026 to March 2027 is 2026. */
export function fyStartOfMonth(month: string): number {
  const year = Number(month.slice(0, 4));
  return Number(month.slice(5, 7)) >= 4 ? year : year - 1;
}

/** "2026-27" for 2026. */
export function fyKeyOf(startYear: number): string {
  return `${startYear}-${pad((startYear + 1) % 100)}`;
}

/** The calendar month of a month number inside a financial year: month 1 in FY 2026-27 is January 2027. */
export function monthInFy(fyStart: number, monthNumber: number): string {
  return `${monthNumber >= 4 ? fyStart : fyStart + 1}-${pad(monthNumber)}`;
}

/** The last day of quarter `q` (1 to 4) of a financial year. */
export function quarterEndOf(fyStart: number, q: number): string {
  return [`${fyStart}-06-30`, `${fyStart}-09-30`, `${fyStart}-12-31`, `${fyStart + 1}-03-31`][q - 1]!;
}

/** The last day of half `h` (1 is April to September, 2 is October to March) of a financial year. */
export function halfEndOf(fyStart: number, h: number): string {
  return h === 1 ? `${fyStart}-09-30` : `${fyStart + 1}-03-31`;
}

/** The quarter (1 to 4) of the financial year that a month falls in. */
export function quarterOfMonth(month: string): number {
  const m = Number(month.slice(5, 7));
  return m >= 4 ? Math.ceil((m - 3) / 3) : 4;
}

/** A leading list number such as "5. " or "04) " that the firm puts in front of folder names. */
function withoutListNumber(name: string): string {
  return name.replace(/^\s*\d{1,2}\s*[.)_]\s*(?=\D)/, '').replace(/^\s*\d{1,2}\s+-\s+(?=\D)/, '');
}

/**
 * The start year of the financial year a name gives: "5. FY 2026-27", "FY 26-27", "F.Y. 2026-2027",
 * "2026-27" and "AY 2027-28" (an assessment year, which is the financial year before it) all give
 * 2026. A bare pair of years must be written with four digits first, so "04-2026" is not a year.
 */
export function parseFyName(name: string): number | null {
  const text = withoutListNumber(name);
  const prefixed = /(?<![a-z])(f|a)\.?\s*y\.?\s*'?(20\d{2}|\d{2})\s*[-–_/ ]\s*'?(20\d{2}|\d{2})(?!\d)/i.exec(text);
  if (prefixed) {
    const start = fullYear(prefixed[2]!);
    if (!followsYear(start, prefixed[3]!)) return null;
    return prefixed[1]!.toLowerCase() === 'a' ? start - 1 : start;
  }
  const bare = /(?<!\d)(20\d{2})\s*[-–_/]\s*(20\d{2}|\d{2})(?!\d)/.exec(text);
  if (bare) {
    const start = Number(bare[1]);
    return followsYear(start, bare[2]!) ? start : null;
  }
  return null;
}

function fullYear(raw: string): number {
  return raw.length === 2 ? 2000 + Number(raw) : Number(raw);
}

/** True when `endRaw` ("27" or "2027") is the year after `start`. */
function followsYear(start: number, endRaw: string): boolean {
  if (start < 2000 || start > 2098) return false;
  return endRaw.length === 2 ? (start + 1) % 100 === Number(endRaw) : Number(endRaw) === start + 1;
}

/**
 * The month a folder name gives, as "2026-04". A name with its own year ("04. Apr 2026", "April
 * 2026", "2026-04") gives that month. A name with only a month word ("1.April") takes the year from
 * `fyStart`, the financial year of the folder above; without one it gives null, because guessing
 * the year would put a proof in the wrong year. A financial-year name is never a month.
 */
export function parseMonthName(name: string, fyStart: number | null = null): string | null {
  if (parseFyName(name) !== null) return null;
  const text = withoutListNumber(name);
  const hint = parsePeriodHint(text);
  if (hint) return hint.from.slice(0, 7);
  const word = MONTH_RE.exec(text);
  if (!word || fyStart === null) return null;
  return monthInFy(fyStart, MONTH_NUMBER.get(word[1]!.toLowerCase())!);
}

/** True when a name holds a month word, with or without a year. */
export function hasMonthWord(name: string): boolean {
  return parseFyName(name) === null && MONTH_RE.test(withoutListNumber(name));
}

/** The month a file name gives on its own (a date or a month with a year), or null. */
export function monthInFileName(name: string): string | null {
  const hint = parsePeriodHint(name);
  return hint ? hint.from.slice(0, 7) : null;
}

/**
 * The return period of a GST portal download, "GSTR3B_<GSTIN>_<MMYYYY>.pdf" or
 * "GSTR1_<GSTIN>_<MMYYYY>.json", as "2026-04". The GSTIN is 15 letters and digits.
 */
export function gstPortalPeriod(name: string): string | null {
  const m = /^gstr[-_ ]?[0-9a-z]{1,3}_[0-9a-z]{15}_(0[1-9]|1[0-2])(20\d{2})(?![0-9])/i.exec(name.trim());
  return m ? `${m[2]}-${m[1]}` : null;
}

/** Month ranges that name a quarter: "Apr-Jun", "April to June". */
const QUARTER_RANGES: ReadonlyArray<readonly [RegExp, number]> = [
  [/apr\w*\s*(?:to|-|–|_)\s*jun/i, 1],
  [/jul\w*\s*(?:to|-|–|_)\s*sep/i, 2],
  [/oct\w*\s*(?:to|-|–|_)\s*dec/i, 3],
  [/jan\w*\s*(?:to|-|–|_)\s*mar/i, 4],
];

/** The quarter a name gives: "Q1", "24Q_Q4", "Quarter 2", "Qtr-3", "Apr-Jun". */
export function parseQuarterName(name: string): number | null {
  const m = /(?:^|[^a-z0-9])q([1-4])(?![0-9])/i.exec(name) ?? /(?:quarter|qtr)\s*[-_.]?\s*([1-4])(?![0-9])/i.exec(name);
  if (m) return Number(m[1]);
  for (const [re, q] of QUARTER_RANGES) if (re.test(name)) return q;
  return null;
}

/** The half-year a name gives: 1 for "H1", "Apr-Sep" or "first half", 2 for "H2", "Oct-Mar" or "second half". */
export function parseHalfName(name: string): number | null {
  if (/(?:^|[^a-z0-9])h1(?![0-9])|apr\w*\s*(?:to|-|–|_)\s*sep|first half/i.test(name)) return 1;
  if (/(?:^|[^a-z0-9])h2(?![0-9])|oct\w*\s*(?:to|-|–|_)\s*mar|second half/i.test(name)) return 2;
  return null;
}
