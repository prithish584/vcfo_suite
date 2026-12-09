import ExcelJS from 'exceljs';

import { parsePeriodHint } from '@/lib/dates/period-hint';
import { cellDate } from '@/lib/statutory-calendar/parse';
import type { DateOrder, ParsedTracker, TrackerIssue, TrackerRow, TrackerSheet } from './types';

/**
 * TRACKER PARSE — reads the firm's monthly compliance tracker workbook into rows (plan M3).
 *
 * The workbook has one sheet per month ("Apr'26", "June'26 ", "August'25"), often out of order,
 * plus hidden helper sheets ("Dmmy", "Sheet1") that are skipped. Each month sheet has a title,
 * then a header row (S.No | Act/Compliance | Forms | Due Date | Filed Date | Remarks, or the older
 * S.No | Compliance | Forms | Due Date | Date of Filing/Preparation | Status) somewhere in its first
 * 15 rows. Columns are found by their header text, so a moved column still reads.
 *
 * Rules the real trackers need:
 *   - The S.No column is never trusted for numbering (copied formulas show #REF!). Only whether it
 *     is empty is used, to tell a heading row ("Labour Registers") from the rows under it.
 *   - A merged Act cell is carried down to every row it covers.
 *   - Typed dates are read day first or month first, decided once per sheet from the dates in it.
 *     A date that cannot exist ("31-06-2026") is reported on the row, never guessed.
 *   - The signature block under the table ("Reporting Manager", "Date:") ends the sheet.
 *
 * The parser never throws for a bad file; it reports the problem. It reads; it decides nothing
 * about obligations (that is aliases.ts and resolve.ts).
 */

type WorkbookInput = Parameters<ExcelJS.Workbook['xlsx']['load']>[0];

export const HEADER_SEARCH_ROWS = 15;
export const MAX_TRACKER_SHEETS = 120;
export const MAX_ROWS_PER_SHEET = 1000;

type Field = 'sno' | 'act' | 'form' | 'due' | 'filed' | 'remarks';

/** Header names after `headerKey` (lower case, letters and digits only). */
const HEADER_NAMES: Record<Field, readonly string[]> = {
  sno: ['sno', 'slno', 'srno', 'serialno', 'serialnumber', 'sn'],
  act: [
    'actcompliance',
    'actcompliances',
    'compliance',
    'compliances',
    'complianceact',
    'act',
    'particulars',
    'nameofcompliance',
    'natureofcompliance',
    'compliancename',
    'complianceactivity',
    'compliancesactivities',
  ],
  form: ['forms', 'form', 'formno', 'formname', 'formnumber', 'return', 'returnform', 'formreturn'],
  due: ['duedate', 'due', 'dueon', 'duedates', 'statutoryduedate'],
  filed: [
    'fileddate',
    'filedon',
    'datefiled',
    'dateoffiling',
    'dateoffilingpreparation',
    'dateoffilingpayment',
    'dateofpaymentfiling',
    'filingdate',
    'filingpaymentdate',
    'completedon',
    'completiondate',
    'dateofcompletion',
    'paymentdate',
  ],
  remarks: ['remarks', 'remark', 'status', 'comments', 'comment', 'notes', 'note'],
};

const FIELD_ORDER: readonly Field[] = ['sno', 'act', 'form', 'due', 'filed', 'remarks'];

/** Words a date cell holds when there is deliberately no date. They are blanks, not errors. */
const NO_DATE = new Set(['', '-', '--', '–', '—', '.', 'na', 'n/a', 'n.a.', 'nil', 'none', 'not applicable', 'notapplicable']);

/** The signature block under the table. The sheet ends at the first row that looks like it. */
const FOOTER = /^(_{3,}|-{5,}|reporting (manager|partner)\b|(prepared|reviewed|approved|checked) by\b|date\s*:?$|signature\b)/i;

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_BY_PREFIX = new Map(MONTH_NAMES.map((name, i) => [name.slice(0, 3).toLowerCase(), i + 1] as const));

/** A header cell's text reduced to lower-case letters and digits ("Date of Filing/Preparation" is "dateoffilingpreparation"). */
export function headerKey(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** The text a person sees in a cell: rich text joined, formula results, hyperlink text, error codes. */
export function cellString(value: ExcelJS.CellValue): string {
  if (value == null) return '';
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if ('richText' in value && Array.isArray(value.richText)) return value.richText.map((r) => r.text).join('').trim();
    if ('error' in value && value.error) return String(value.error);
    if ('result' in value) return cellString((value.result ?? null) as ExcelJS.CellValue);
    if ('text' in value && typeof value.text === 'string') return value.text.trim();
    return '';
  }
  return String(value).replace(/\s+/g, ' ').trim();
}

function fieldOf(key: string): Field | null {
  if (!key) return null;
  for (const field of FIELD_ORDER) if (HEADER_NAMES[field].includes(key)) return field;
  if (key.startsWith('dateoffiling') || key.startsWith('filed')) return 'filed';
  if (key.startsWith('duedate')) return 'due';
  return null;
}

interface HeaderMatch {
  row: number;
  columns: Partial<Record<Field, number>>;
}

function findHeader(sheet: ExcelJS.Worksheet): HeaderMatch | null {
  const last = Math.min(HEADER_SEARCH_ROWS, sheet.rowCount);
  for (let r = 1; r <= last; r++) {
    const columns: Partial<Record<Field, number>> = {};
    sheet.getRow(r).eachCell((cell, col) => {
      const field = fieldOf(headerKey(cellString(cell.value)));
      if (field && columns[field] === undefined) columns[field] = col;
    });
    if (columns.act !== undefined && columns.filed !== undefined) return { row: r, columns };
  }
  return null;
}

/** "2026-04" from a period hint, or null. */
function monthOfNames(...names: string[]): string | null {
  const hint = parsePeriodHint(...names);
  return hint ? hint.from.slice(0, 7) : null;
}

function monthLabel(month: string): string {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}

function daysIn(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

const pad = (n: number) => String(n).padStart(2, '0');

/** An ISO date from parts, or the reason the parts are not a real date. */
function dateFromParts(raw: string, year: number, month: number, day: number): { iso: string | null; error: string | null } {
  if (year < 100) year += 2000;
  if (year < 2000 || year > 2099) return { iso: null, error: `"${raw}" has the year ${year}, which is out of range.` };
  if (month < 1 || month > 12) return { iso: null, error: `"${raw}" is not a real date: there is no month ${month}.` };
  const last = daysIn(year, month);
  if (day < 1 || day > last) {
    return { iso: null, error: `"${raw}" is not a real date: ${MONTH_NAMES[month - 1]} ${year} has ${last} days.` };
  }
  return { iso: `${year}-${pad(month)}-${pad(day)}`, error: null };
}

const NUMERIC_DATE = /^(\d{1,2})[\s./-]+(\d{1,2})[\s./-]+(\d{4}|\d{2})$/;
const DAY_MONTH_NAME = /^(\d{1,2})[\s./-]*([a-z]{3,9})[\s.,/-]*(\d{4}|\d{2})$/i;
const MONTH_NAME_DAY = /^([a-z]{3,9})[\s./-]*(\d{1,2}),?[\s.,/-]*(\d{4})$/i;
const ISO_TEXT = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ t].*)?$/i;

/** Day and month of a typed numeric date, when the text is one ("05-07-2026"). */
function numericParts(text: string): [number, number] | null {
  const m = NUMERIC_DATE.exec(text.trim());
  return m ? [Number(m[1]), Number(m[2])] : null;
}

export interface TrackerDate {
  raw: string;
  iso: string | null;
  /** Why a non-empty cell is not a date, or null. */
  error: string | null;
}

/**
 * Reads a Due Date or Filed Date cell. Date cells and Excel serial numbers go through `cellDate`
 * from the statutory calendar import. Typed dates are read here, so an impossible date gets a
 * reason and a numeric one follows the sheet's day or month order.
 */
export function readTrackerDate(cell: ExcelJS.CellValue, order: DateOrder): TrackerDate {
  // A formula cell is read by its result, so "=E5+30" is a date and a text result is typed text.
  const value: ExcelJS.CellValue =
    typeof cell === 'object' && cell !== null && !(cell instanceof Date) && 'result' in cell && !('error' in cell)
      ? ((cell.result ?? null) as ExcelJS.CellValue)
      : cell;
  const raw = cellString(value);
  if (NO_DATE.has(raw.toLowerCase())) return { raw, iso: null, error: null };
  if (typeof value === 'object' && value !== null && !(value instanceof Date) && 'error' in value && value.error) {
    return { raw, iso: null, error: `"${raw}" is not a date.` };
  }
  const typed = typeof value === 'string' || (typeof value === 'object' && value !== null && 'richText' in value);
  if (!typed) {
    const iso = cellDate(value);
    if (!iso) return { raw, iso: null, error: `"${raw}" is not a date.` };
    const year = Number(iso.slice(0, 4));
    return year < 2000 || year > 2099 ? { raw, iso: null, error: `"${raw}" has the year ${year}, which is out of range.` } : { raw, iso, error: null };
  }

  const text = raw.replace(/(\d)(st|nd|rd|th)\b/gi, '$1');
  const numeric = numericParts(text);
  if (numeric) {
    const year = Number(NUMERIC_DATE.exec(text.trim())![3]);
    const [first, second] = numeric;
    const [day, month] = order === 'mdy' ? [second, first] : [first, second];
    const parsed = dateFromParts(raw, year, month, day);
    return { raw, ...parsed };
  }
  let m = ISO_TEXT.exec(text);
  if (m) return { raw, ...dateFromParts(raw, Number(m[1]), Number(m[2]), Number(m[3])) };
  m = DAY_MONTH_NAME.exec(text);
  if (m) {
    const month = MONTH_BY_PREFIX.get(m[2]!.slice(0, 3).toLowerCase());
    if (month) return { raw, ...dateFromParts(raw, Number(m[3]), month, Number(m[1])) };
  }
  m = MONTH_NAME_DAY.exec(text);
  if (m) {
    const month = MONTH_BY_PREFIX.get(m[1]!.slice(0, 3).toLowerCase());
    if (month) return { raw, ...dateFromParts(raw, Number(m[3]), month, Number(m[2])) };
  }
  const fallback = cellDate(text);
  if (fallback) return { raw, iso: fallback, error: null };
  return { raw, iso: null, error: `"${raw}" is not a date.` };
}

/**
 * Day first or month first for one sheet's typed dates. A first number above 12 proves day first
 * and a second number above 12 proves month first. With no proof, or proof both ways, it is day
 * first, the Indian way.
 */
export function decideDateOrder(texts: readonly string[]): { order: DateOrder; mixed: boolean } {
  let dayFirst = 0;
  let monthFirst = 0;
  for (const text of texts) {
    const parts = numericParts(text.replace(/(\d)(st|nd|rd|th)\b/gi, '$1'));
    if (!parts) continue;
    const [a, b] = parts;
    if (a > 12 && b <= 12) dayFirst++;
    else if (b > 12 && a <= 12) monthFirst++;
  }
  if (monthFirst > 0 && dayFirst === 0) return { order: 'mdy', mixed: false };
  return { order: 'dmy', mixed: monthFirst > 0 && dayFirst > 0 };
}

interface RawRow {
  rowNumber: number;
  sno: string;
  act: string;
  form: string;
  due: ExcelJS.CellValue;
  dueText: string;
  filed: ExcelJS.CellValue;
  filedText: string;
  remarks: string;
  hidden: boolean;
}

/** A dash in the Forms column means "no form". */
const cleanForm = (text: string) => (/^[-–—.\s]*$/.test(text) ? '' : text);

function readRawRows(sheet: ExcelJS.Worksheet, header: HeaderMatch): { rows: RawRow[]; truncated: boolean } {
  const rows: RawRow[] = [];
  const { columns } = header;
  const value = (row: ExcelJS.Row, field: Field): ExcelJS.CellValue => {
    const col = columns[field];
    return col === undefined ? null : row.getCell(col).value;
  };
  const headerAct = headerKey(cellString(sheet.getRow(header.row).getCell(columns.act!).value));
  let previousAct = '';
  let truncated = false;

  for (let r = header.row + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const actCell = row.getCell(columns.act!);
    // An S.No cell merged down from the row above counts as empty: the row sits under a heading.
    const snoCell = columns.sno === undefined ? null : row.getCell(columns.sno);
    const snoCovered = !!snoCell && snoCell.isMerged && snoCell.master !== snoCell;
    let act = cellString(actCell.value);
    const form = cleanForm(cellString(value(row, 'form')));
    const due = value(row, 'due');
    const filed = value(row, 'filed');
    const raw: RawRow = {
      rowNumber: r,
      sno: snoCovered ? '' : cellString(value(row, 'sno')),
      act,
      form,
      due,
      dueText: cellString(due),
      filed,
      filedText: cellString(filed),
      remarks: cellString(value(row, 'remarks')),
      hidden: row.hidden === true,
    };
    if (FOOTER.test(act) || FOOTER.test(raw.filedText) || FOOTER.test(raw.sno)) break;
    // A repeated header row inside the table is not data.
    if (act && headerKey(act) === headerAct && fieldOf(headerKey(raw.filedText)) === 'filed') continue;
    // A blank Act cell under a row of the same group, not merged, still belongs to that group.
    if (!act && form && previousAct && !actCell.isMerged) act = previousAct;
    raw.act = act;
    if (act) previousAct = act;
    rows.push(raw);
    if (rows.length >= MAX_ROWS_PER_SHEET) {
      truncated = r < sheet.rowCount;
      break;
    }
  }
  return { rows, truncated };
}

const isBlank = (r: RawRow) => !r.act && !r.form && !r.dueText && !r.filedText && !r.remarks;
const isHeading = (r: RawRow) => !!r.act && !r.form && !r.dueText && !r.filedText && !r.remarks;

/** Reads one month sheet's rows, with sections, carried-down Acts and dates. */
function readSheetRows(
  sheet: ExcelJS.Worksheet,
  index: number,
  period: string,
  header: HeaderMatch,
  warnings: TrackerIssue[],
): { rows: TrackerRow[]; order: DateOrder } {
  const { rows: raws, truncated } = readRawRows(sheet, header);
  if (truncated) {
    warnings.push({ sheet: sheet.name, row: 0, message: `Only the first ${MAX_ROWS_PER_SHEET} rows of this sheet were read.` });
  }
  const { order, mixed } = decideDateOrder(
    raws.flatMap((r) => [typeof r.due === 'string' ? r.due : '', typeof r.filed === 'string' ? r.filed : '']).filter(Boolean),
  );
  if (mixed) {
    warnings.push({ sheet: sheet.name, row: 0, message: 'This sheet mixes day-first and month-first dates. They were read day first; check them.' });
  }
  const hasSno = header.columns.sno !== undefined;
  const rows: TrackerRow[] = [];
  let section: string | null = null;

  for (let i = 0; i < raws.length; i++) {
    const raw = raws[i]!;
    if (isBlank(raw)) {
      section = null;
      continue;
    }
    if (section !== null && hasSno && raw.sno) section = null;
    if (isHeading(raw)) {
      const next = raws[i + 1];
      const opensSection = next && !isBlank(next) && (hasSno ? !!raw.sno && !next.sno : /register/i.test(raw.act));
      if (opensSection) {
        section = raw.act;
        continue;
      }
    }
    const due = readTrackerDate(raw.due, order);
    const filed = readTrackerDate(raw.filed, order);
    for (const [column, date] of [
      ['Due Date', due],
      ['Filed Date', filed],
    ] as const) {
      if (date.error) warnings.push({ sheet: sheet.name, row: raw.rowNumber, column, message: date.error });
    }
    rows.push({
      sheet: sheet.name,
      sheetIndex: index,
      period,
      rowNumber: raw.rowNumber,
      act: raw.act,
      form: raw.form,
      section,
      dueRaw: due.raw,
      dueOn: due.iso,
      dueError: due.error,
      filedRaw: filed.raw,
      filedOn: filed.iso,
      filedError: filed.error,
      remarks: raw.remarks,
      hidden: raw.hidden,
    });
  }
  return { rows, order };
}

/** The month the title rows above the header name ("Compliances for the month of April 2026"). */
function titlePeriodOf(sheet: ExcelJS.Worksheet, headerRow: number): string | null {
  for (let r = 1; r < headerRow; r++) {
    const texts: string[] = [];
    sheet.getRow(r).eachCell((cell) => {
      const text = cellString(cell.value);
      if (text && !texts.includes(text)) texts.push(text);
    });
    const month = texts.length ? monthOfNames(texts.join(' ')) : null;
    if (month) return month;
  }
  return null;
}

/** Reads the tracker workbook. Never throws for a bad file; it reports the problem. */
export async function parseTrackerWorkbook(input: ArrayBuffer | Uint8Array): Promise<ParsedTracker> {
  const errors: TrackerIssue[] = [];
  const warnings: TrackerIssue[] = [];
  const sheets: TrackerSheet[] = [];
  const rows: TrackerRow[] = [];

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(input as unknown as WorkbookInput);
  } catch {
    errors.push({ sheet: null, row: 0, message: 'This file is not an Excel workbook. Save it as .xlsx and try again.' });
    return { sheets, rows, errors, warnings };
  }

  const worksheets = workbook.worksheets.slice(0, MAX_TRACKER_SHEETS);
  if (workbook.worksheets.length > MAX_TRACKER_SHEETS) {
    warnings.push({ sheet: null, row: 0, message: `Only the first ${MAX_TRACKER_SHEETS} sheets were read.` });
  }
  const sheetByPeriod = new Map<string, string>();

  worksheets.forEach((sheet, index) => {
    const base: TrackerSheet = {
      name: sheet.name,
      index,
      status: 'read',
      period: null,
      titlePeriod: null,
      headerRow: null,
      dateOrder: 'dmy',
      rowCount: 0,
    };
    if (sheet.state === 'hidden' || sheet.state === 'veryHidden') {
      sheets.push({ ...base, status: 'hidden' });
      return;
    }
    const header = findHeader(sheet);
    const namePeriod = monthOfNames(sheet.name.trim());
    const titlePeriod = header ? titlePeriodOf(sheet, header.row) : null;
    if (!header) {
      sheets.push({ ...base, status: 'no_header', period: namePeriod });
      if (namePeriod) {
        warnings.push({ sheet: sheet.name, row: 0, message: `No header row with Act/Compliance and Filed Date was found in the first ${HEADER_SEARCH_ROWS} rows.` });
      }
      return;
    }
    const period = namePeriod ?? titlePeriod;
    if (!period) {
      sheets.push({ ...base, status: 'no_period', headerRow: header.row });
      warnings.push({ sheet: sheet.name, row: 0, message: 'Neither the sheet name nor its title names a month, so the sheet was skipped.' });
      return;
    }
    if (!namePeriod) {
      warnings.push({ sheet: sheet.name, row: 0, message: `The sheet name names no month, so the title's month (${monthLabel(period)}) was used.` });
    } else if (titlePeriod && titlePeriod !== namePeriod) {
      warnings.push({
        sheet: sheet.name,
        row: 0,
        message: `The sheet name says ${monthLabel(namePeriod)} but its title says ${monthLabel(titlePeriod)}. The sheet name was used.`,
      });
    }
    const earlier = sheetByPeriod.get(period);
    if (earlier) {
      warnings.push({ sheet: sheet.name, row: 0, message: `"${earlier}" is also for ${monthLabel(period)}. Rows for the same filing are matched up later.` });
    } else {
      sheetByPeriod.set(period, sheet.name);
    }

    const read = readSheetRows(sheet, index, period, header, warnings);
    sheets.push({
      ...base,
      status: read.rows.length ? 'read' : 'empty',
      period,
      titlePeriod,
      headerRow: header.row,
      dateOrder: read.order,
      rowCount: read.rows.length,
    });
    rows.push(...read.rows);
  });

  if (!sheets.some((s) => s.status === 'read')) {
    errors.push({
      sheet: null,
      row: 0,
      message: 'No month sheet could be read. Each month needs a sheet named for it (such as Apr\'26) with an Act/Compliance and a Filed Date column.',
    });
  }
  return { sheets, rows, errors, warnings };
}

export interface RemarkFacts {
  /** Reference numbers named in the remarks: ARN, acknowledgement, challan, CIN, TRRN or token. */
  references: { label: string; value: string }[];
  /** The first amount written with Rs, INR or the rupee sign. */
  amount: number | null;
}

const REFERENCE = /\b(arn|ack(?:nowledge?ment)?(?:\s*(?:no|number))?|challan(?:\s*(?:no|number))?|cin|trrn|token(?:\s*(?:no|number))?)(?![a-z])\s*[.:#-]?\s*(?:no\.?\s*)?[:#-]?\s*([A-Z0-9][A-Z0-9/-]{5,})/gi;
const AMOUNT = /(?:\brs\.?|\binr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i;

/** Reference numbers and an amount written in a row's Remarks, for the filing details at publish. */
export function remarkFacts(remarks: string): RemarkFacts {
  const references: RemarkFacts['references'] = [];
  for (const m of remarks.matchAll(REFERENCE)) {
    const label = m[1]!.toLowerCase().replace(/\s+/g, ' ');
    references.push({ label, value: m[2]!.toUpperCase() });
  }
  const amount = AMOUNT.exec(remarks);
  const value = amount ? Number(amount[1]!.replace(/,/g, '')) : NaN;
  return { references, amount: Number.isFinite(value) ? value : null };
}
