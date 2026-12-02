import ExcelJS from 'exceljs';
import { text, type WorkbookInput } from '@/lib/receivables/import-workbook';
import { amountOf, isZip } from '@/lib/receivables/tally-sales-register';
import type { TimesheetRow } from '../model';

/**
 * MIS — reads the entomo (HRAPP) "Cost-Centre TimeSheet Allocation" export (docs/specs/mis/PLAN.md,
 * section 8). Pure: bytes in, rows out.
 *
 * One sheet per month, named like "APR'26". The heading row holds a few fixed columns and then one
 * column per client, and the client columns change every month:
 *
 *   [Employee ID] | Employees Name | [Service Line] | [Sub-Line] | Gross Earnings | Timesheet Hours |
 *   [Cost Per Hour] | Client B | Client A … | Acme-Internal | … || Client B | Client A … (cost block)
 *
 * The bracketed columns are added by hand today and may be missing; the app keeps the employee
 * master itself, so Service Line, Sub-Line and Cost Per Hour are ignored even when present. The
 * hand-made cost block (the client names repeated, holding cost/hr × hours) is ignored too: the
 * reader stops at a blank heading or at the first client name it has already seen.
 */

export class TimesheetImportError extends Error {
  constructor(readonly code: 'not_xlsx' | 'no_timesheet' | 'sheet_not_found' | 'need_timesheet_file' | 'need_pay_register' | 'no_hours_in_month' | 'month_required') {
    super(code);
  }
}

export type EntomoSheet = { name: string; month: string | null };

export type EntomoTimesheet = {
  sheetName: string;
  month: string | null;
  /** Every sheet that looks like a month of timesheets, for the sheet picker. */
  sheets: EntomoSheet[];
  /** Client column names in sheet order. */
  columns: string[];
  rows: TimesheetRow[];
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** "APR'26", "Apr 26", "April-2026" → "2026-04". */
export function monthOfSheetName(name: string): string | null {
  const m = name.trim().match(/^([A-Za-z]{3,9})\s*['’\-\s_]*\s*(\d{2}|\d{4})$/);
  if (!m) return null;
  const mon = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
  if (mon < 0) return null;
  const year = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
  return `${year}-${String(mon + 1).padStart(2, '0')}`;
}

const FIXED: Record<string, 'code' | 'name' | 'gross' | 'hours' | 'ignore'> = {
  employeeid: 'code',
  empid: 'code',
  employeecode: 'code',
  userdefinedempid: 'code',
  employeesname: 'name',
  employeename: 'name',
  name: 'name',
  grossearnings: 'gross',
  grossearning: 'gross',
  totalearning: 'gross',
  totalearnings: 'gross',
  gross: 'gross',
  timesheethours: 'hours',
  totalhours: 'hours',
  hours: 'hours',
  serviceline: 'ignore',
  subline: 'ignore',
  costperhour: 'ignore',
  department: 'ignore',
  designation: 'ignore',
  revisedcategory: 'ignore',
};

type Layout = { headerRow: number; code: number | null; name: number; gross: number; hours: number; clients: Array<{ col: number; name: string }> };

function findLayout(ws: ExcelJS.Worksheet): Layout | null {
  for (let r = 1; r <= Math.min(ws.rowCount, 30); r++) {
    const row = ws.getRow(r);
    const width = Math.max(row.cellCount, ws.columnCount);
    const found: Partial<Record<'code' | 'name' | 'gross' | 'hours', number>> = {};
    let lastFixed = 0;
    for (let c = 1; c <= width; c++) {
      const kind = FIXED[norm(text(row.getCell(c).value))];
      if (!kind) continue;
      if (kind !== 'ignore' && !found[kind]) found[kind] = c;
      lastFixed = c;
    }
    if (!found.name || !found.gross || !found.hours) continue;

    const clients: Layout['clients'] = [];
    const seen = new Set<string>();
    for (let c = lastFixed + 1; c <= width; c++) {
      const name = text(row.getCell(c).value).trim();
      if (!name) {
        if (clients.length) break; // the blank column before the hand-made cost block
        continue;
      }
      const key = norm(name);
      if (seen.has(key)) break; // the cost block repeats the client names
      seen.add(key);
      clients.push({ col: c, name });
    }
    return { headerRow: r, code: found.code ?? null, name: found.name, gross: found.gross, hours: found.hours, clients };
  }
  return null;
}

function cleanCode(v: string): string | null {
  const s = v.trim();
  if (!s || /^not\s*found$/i.test(s) || /^#n\/?a$/i.test(s)) return null;
  return s;
}

function readRows(ws: ExcelJS.Worksheet, layout: Layout): TimesheetRow[] {
  const rows: TimesheetRow[] = [];
  for (let r = layout.headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const rawName = text(row.getCell(layout.name).value).trim().replace(/\s+/g, ' ');
    if (!rawName || /^(grand\s*)?total$/i.test(rawName)) continue;
    const hours: Record<string, number> = {};
    for (const c of layout.clients) {
      const h = amountOf(row.getCell(c.col).value);
      if (h) hours[c.name] = h;
    }
    rows.push({
      sourceRow: r,
      rawCode: layout.code ? cleanCode(text(row.getCell(layout.code).value)) : null,
      rawName,
      gross: amountOf(row.getCell(layout.gross).value),
      timesheetHours: amountOf(row.getCell(layout.hours).value),
      hours,
    });
  }
  return rows;
}

/**
 * Reads one month of the export. `opts.sheet` picks a sheet by name; `opts.month` (YYYY-MM) by its
 * month. With neither, a single timesheet sheet is read, or the latest month when there are several.
 */
export async function parseEntomoTimesheet(
  input: Uint8Array | ArrayBuffer,
  opts: { sheet?: string; month?: string } = {},
): Promise<EntomoTimesheet> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!isZip(bytes)) throw new TimesheetImportError('not_xlsx');
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(bytes) as unknown as WorkbookInput);
  } catch {
    throw new TimesheetImportError('not_xlsx');
  }

  const candidates = wb.worksheets
    .map((ws) => ({ ws, layout: findLayout(ws), month: monthOfSheetName(ws.name) }))
    .filter((x): x is { ws: ExcelJS.Worksheet; layout: Layout; month: string | null } => x.layout !== null);
  if (candidates.length === 0) throw new TimesheetImportError('no_timesheet');
  const sheets = candidates.map((c) => ({ name: c.ws.name, month: c.month }));

  let pick = candidates[0];
  if (opts.sheet) {
    const found = candidates.find((c) => c.ws.name.trim().toLowerCase() === opts.sheet!.trim().toLowerCase());
    if (!found) throw new TimesheetImportError('sheet_not_found');
    pick = found;
  } else if (opts.month) {
    const found = candidates.find((c) => c.month === opts.month);
    if (!found) throw new TimesheetImportError('sheet_not_found');
    pick = found;
  } else if (candidates.length > 1) {
    const dated = candidates.filter((c) => c.month).sort((a, b) => (a.month! < b.month! ? 1 : -1));
    if (dated.length) pick = dated[0];
  }

  return {
    sheetName: pick.ws.name,
    month: pick.month,
    sheets,
    columns: pick.layout.clients.map((c) => c.name),
    rows: readRows(pick.ws, pick.layout),
  };
}
