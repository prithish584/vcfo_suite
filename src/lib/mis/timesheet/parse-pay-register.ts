import type ExcelJS from 'exceljs';
import { text } from '@/lib/receivables/import-workbook';
import { amountOf } from '@/lib/receivables/tally-sales-register';
import type { StaffKind } from '../model';

/**
 * MIS — reads the entomo pay register workbook: the "Employees" tab (gross earned this month, kind
 * `fte`) and the "Consultants" tab (taxable value, kind `consultant`). The "EOR" tab (staff Summit
 * employs on a client's behalf) is not read person by person; its gross earnings are added up per
 * client from its "Cost Center" column (owner, 3 Dec 2026), because each EOR person works for that one
 * client. The other tabs (Summary, Leave Encashment, F&F and so on) are never read.
 * Pure: an opened workbook in, people out. The cell helpers here are shared with the timesheet log reader.
 */

export type PayPerson = { kind: StaffKind; rawCode: string | null; rawName: string; gross: number | null };
/** One client's EOR staff for the month: how many people and their gross earnings added up. */
export type EorClient = { client: string; people: number; gross: number };
export type PayRegister = { month: string | null; people: PayPerson[]; eor: EorClient[] };

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Some tabs claim sixteen thousand columns, so a row is never scanned past this many. */
const MAX_COLS = 200;
const ERROR_TEXT = /^#(REF!|N\/A|VALUE!|NAME\?|DIV\/0!|NULL!|NUM!)$/i;

/** Heading text compared without case, spaces or punctuation: "Employee ID" → "employeeid". */
export function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** A cell as trimmed text. Error cells (`#REF!`, `#N/A`) and formulas with no cached result read as empty. */
export function cellText(v: ExcelJS.CellValue): string {
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('error' in v) return '';
    if ('formula' in v || 'sharedFormula' in v) return 'result' in v ? cellText(v.result as ExcelJS.CellValue) : '';
  }
  const s = text(v).trim().replace(/\s+/g, ' ');
  return ERROR_TEXT.test(s) ? '' : s;
}

/** A cell as a number rounded to two decimals, or null when it is empty, an error or not a number. */
export function cellNumber(v: ExcelJS.CellValue): number | null {
  if (!cellText(v)) return null;
  const n = amountOf(v);
  return n === null ? null : Math.round(n * 100) / 100;
}

/** A real date cell (or a formula whose cached result is a date) as YYYY-MM-DD, else null. */
export function cellDate(v: ExcelJS.CellValue): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  if (v && typeof v === 'object' && 'result' in v) return cellDate(v.result as ExcelJS.CellValue);
  return null;
}

/** The first column of each heading in a row, keyed by the normalised heading text. */
export function headingsOf(row: ExcelJS.Row): Map<string, number> {
  const out = new Map<string, number>();
  const width = Math.min(row.cellCount, MAX_COLS);
  for (let c = 1; c <= width; c++) {
    const key = norm(cellText(row.getCell(c).value));
    if (key && !out.has(key)) out.set(key, c);
  }
  return out;
}

/** "Acme_Pay_Register_Oct-26.xlsx" → "2026-10". The month name may sit anywhere in the file name. */
export function monthOfFileName(name: string): string | null {
  const base = name.replace(/\.[A-Za-z0-9]+$/, '');
  const re = /(?:^|[^A-Za-z])([A-Za-z]{3,9})[\s'’_.-]*(\d{4}|\d{2})(?!\d)/g;
  for (let m = re.exec(base); m; m = re.exec(base)) {
    const word = m[1].toLowerCase();
    const mon = MONTHS.findIndex((x, i) => word === x || (word.length > 3 && FULL_MONTHS[i].startsWith(word)));
    if (mon < 0) continue;
    const year = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
    return `${year}-${String(mon + 1).padStart(2, '0')}`;
  }
  return null;
}

const FULL_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

type EmployeesLayout = { ws: ExcelJS.Worksheet; headerRow: number; code: number | null; name: number; gross: number };

/** The heading row of an employees tab. `strict` also asks for Employee ID and Net Pay, for a tab found by its headings alone. */
function employeesLayout(ws: ExcelJS.Worksheet, strict: boolean): EmployeesLayout | null {
  for (let r = 1; r <= Math.min(ws.rowCount, 30); r++) {
    const h = headingsOf(ws.getRow(r));
    const name = h.get('employeename');
    const gross = h.get('grossearnings');
    const code = h.get('employeeid') ?? null;
    if (!name || !gross) continue;
    if (strict && (!code || !h.has('netpay'))) continue;
    return { ws, headerRow: r, code, name, gross };
  }
  return null;
}

/**
 * The tab named "Employees" when it has the headings; otherwise the first tab with Employee ID,
 * Employee Name, Gross Earnings and Net Pay that is neither EOR nor a leave-encashment tab.
 */
function findEmployees(wb: ExcelJS.Workbook): EmployeesLayout | null {
  for (const ws of wb.worksheets) {
    if (ws.name.trim().toLowerCase() !== 'employees') continue;
    const layout = employeesLayout(ws, false);
    if (layout) return layout;
  }
  for (const ws of wb.worksheets) {
    const name = ws.name.trim().toLowerCase();
    if (name === 'employees' || name === 'eor' || name === 'consultants' || name.includes('leave') || name.includes('encash')) continue;
    const layout = employeesLayout(ws, true);
    if (layout) return layout;
  }
  return null;
}

const isTotal = (name: string) => /^(grand\s*|sub\s*)?totals?\b/i.test(name);

function cleanCode(v: string): string | null {
  return !v || /^not\s*found$/i.test(v) ? null : v;
}

/** The most common month among the date cells above the heading row; the first seen wins a tie. */
function monthAbove(layout: EmployeesLayout): string | null {
  const counts = new Map<string, number>();
  for (let r = 1; r < layout.headerRow; r++) {
    const row = layout.ws.getRow(r);
    const width = Math.min(row.cellCount, MAX_COLS);
    for (let c = 1; c <= width; c++) {
      const d = cellDate(row.getCell(c).value);
      if (d) counts.set(d.slice(0, 7), (counts.get(d.slice(0, 7)) ?? 0) + 1);
    }
  }
  let best: string | null = null;
  for (const [month, n] of counts) if (best === null || n > counts.get(best)!) best = month;
  return best;
}

function readEmployees(layout: EmployeesLayout): PayPerson[] {
  const people: PayPerson[] = [];
  for (let r = layout.headerRow + 1; r <= layout.ws.rowCount; r++) {
    const row = layout.ws.getRow(r);
    const rawName = cellText(row.getCell(layout.name).value);
    if (!rawName || isTotal(rawName)) continue;
    people.push({ kind: 'fte', rawCode: layout.code ? cleanCode(cellText(row.getCell(layout.code).value)) : null, rawName, gross: cellNumber(row.getCell(layout.gross).value) });
  }
  return people;
}

/** The "Consultants" tab, when there is one: the cost is Taxable Value, or Fee when that is empty. */
function readConsultants(wb: ExcelJS.Workbook): PayPerson[] {
  const ws = wb.worksheets.find((s) => s.name.trim().toLowerCase() === 'consultants');
  if (!ws) return [];
  for (let r = 1; r <= Math.min(ws.rowCount, 15); r++) {
    const h = headingsOf(ws.getRow(r));
    const name = h.get('name') ?? h.get('consultantname');
    const taxable = h.get('taxablevalue');
    const fee = h.get('fee');
    if (!name || (!taxable && !fee)) continue;
    const code = h.get('consultants') ?? h.get('consultant') ?? h.get('consultantid') ?? null;
    const people: PayPerson[] = [];
    for (let i = r + 1; i <= ws.rowCount; i++) {
      const row = ws.getRow(i);
      const rawName = cellText(row.getCell(name).value);
      if (!rawName || isTotal(rawName)) continue;
      const rawCode = code ? cleanCode(cellText(row.getCell(code).value)) : null;
      if (rawCode && isTotal(rawCode)) continue;
      const gross = (taxable ? cellNumber(row.getCell(taxable).value) : null) ?? (fee ? cellNumber(row.getCell(fee).value) : null);
      people.push({ kind: 'consultant', rawCode, rawName, gross });
    }
    return people;
  }
  return [];
}

/**
 * The "EOR" tab, when there is one: each row's Gross Earnings added up by its Cost Center (the client).
 * A row with no cost center counts under "EOR (no cost center)", so no pay is dropped. Largest first.
 */
function readEor(wb: ExcelJS.Workbook): EorClient[] {
  const ws = wb.worksheets.find((s) => s.name.trim().toLowerCase() === 'eor');
  if (!ws) return [];
  for (let r = 1; r <= Math.min(ws.rowCount, 30); r++) {
    const h = headingsOf(ws.getRow(r));
    const name = h.get('employeename');
    const gross = h.get('grossearnings');
    const centre = h.get('costcenter') ?? h.get('costcentre') ?? h.get('client');
    if (!name || !gross || !centre) continue;
    const by = new Map<string, EorClient>();
    for (let i = r + 1; i <= ws.rowCount; i++) {
      const row = ws.getRow(i);
      const rawName = cellText(row.getCell(name).value);
      const pay = cellNumber(row.getCell(gross).value);
      if (!rawName || isTotal(rawName) || !pay) continue;
      const client = cellText(row.getCell(centre).value) || 'EOR (no cost center)';
      const key = client.toLowerCase();
      const cur = by.get(key) ?? { client, people: 0, gross: 0 };
      cur.people++;
      cur.gross = Math.round((cur.gross + pay) * 100) / 100;
      by.set(key, cur);
    }
    return [...by.values()].sort((a, b) => b.gross - a.gross);
  }
  return [];
}

/** Reads the pay register, or returns null when the workbook has no employees tab. */
export function readPayRegister(wb: ExcelJS.Workbook, fileName = ''): PayRegister | null {
  const layout = findEmployees(wb);
  if (!layout) return null;
  return { month: monthAbove(layout) ?? monthOfFileName(fileName), people: [...readEmployees(layout), ...readConsultants(wb)], eor: readEor(wb) };
}
