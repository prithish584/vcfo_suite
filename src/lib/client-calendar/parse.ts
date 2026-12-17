import ExcelJS from 'exceljs';

import { cellDate, cellText, type ImportIssue } from '@/lib/statutory-calendar/parse';

/**
 * CLIENT CALENDAR WORKBOOK — reads the Calendar sheet of one client's calendar input workbook
 * (`public/templates/client-calendar-input.xlsx`). The workbook builds that sheet itself from its
 * Calendar Input and Client Details sheets: one row per due date, with the client's name, CIN or
 * LLPIN and PAN repeated on every row, and the branch, state, owner and reviewer of each filing.
 *
 * Columns are found by their header text in the first ten rows, so moved columns still read. Rows
 * whose formulas give empty text are skipped. Nothing here touches the database: `resolve.ts`
 * decides what each row is, and the repository compares it with the client's calendar.
 */

export const CLIENT_CALENDAR_SHEET = 'Calendar';
export const MAX_CLIENT_CALENDAR_ROWS = 3000;

type WorkbookInput = Parameters<ExcelJS.Workbook['xlsx']['load']>[0];

type Field =
  | 'date'
  | 'act'
  | 'title'
  | 'scope'
  | 'note'
  | 'client'
  | 'cin'
  | 'pan'
  | 'branch'
  | 'state'
  | 'gstin'
  | 'category'
  | 'area'
  | 'frequency'
  | 'owner'
  | 'reviewer';

const HEADER_NAMES: Record<Field, readonly string[]> = {
  date: ['due date', 'date'],
  act: ['act'],
  title: ['compliance', 'compliance / form', 'compliance/form'],
  scope: ['applies to'],
  note: ['note', 'notes'],
  client: ['client', 'client name'],
  cin: ['cin / llpin', 'cin/llpin', 'cin', 'llpin'],
  pan: ['pan'],
  branch: ['branch / state', 'branch/state', 'branch'],
  state: ['state code'],
  gstin: ['gstin'],
  category: ['category'],
  area: ['act / area', 'act/area', 'area'],
  frequency: ['frequency'],
  owner: ['owner'],
  reviewer: ['reviewer'],
};

/** The client the workbook names, from its first filled row. */
export interface ClientCalendarClient {
  name: string;
  cin: string;
  pan: string;
}

export interface ClientCalendarRow {
  /** 1-based Excel row. */
  rowNumber: number;
  dueRaw: string;
  dueOn: string | null;
  act: string;
  /** The Compliance text without the " - Branch (KA)" suffix the workbook adds for a branch's copy. */
  title: string;
  /** The Compliance text as the sheet has it. */
  titleRaw: string;
  note: string;
  /** The branch name the row is for ("Head Office", "Bengaluru Branch"). */
  branch: string;
  /** The two-letter state code, upper case, or '' when the sheet has none. */
  stateCode: string;
  /** True when the title carries a branch suffix, so the row is a branch's or another state's own copy. */
  branchCopy: boolean;
  area: string;
  frequency: string;
  /** The role the sheet names: Partner, Manager, Lead or Client (any case), or ''. */
  owner: string;
  reviewer: string;
  client: string;
  cin: string;
  pan: string;
}

export interface ParsedClientCalendar {
  client: ClientCalendarClient | null;
  rows: ClientCalendarRow[];
  /** Problems that stop the import. */
  errors: ImportIssue[];
  /** Problems a person should look at; the rest of the file still reads. */
  warnings: ImportIssue[];
}

const BRANCH_SUFFIX = /\s+-\s+(.+?)\s+\(([A-Za-z]{2})\)\s*$/;

const clean = (text: string) => text.replace(/\s+/g, ' ').trim();
const idNumber = (text: string) => text.replace(/\s+/g, '').toUpperCase();

function findHeader(sheet: ExcelJS.Worksheet): { row: number; columns: Partial<Record<Field, number>> } | null {
  for (let r = 1; r <= Math.min(10, sheet.rowCount); r++) {
    const columns: Partial<Record<Field, number>> = {};
    sheet.getRow(r).eachCell((cell, col) => {
      const name = cellText(cell.value).toLowerCase().replace(/\s+/g, ' ');
      for (const field of Object.keys(HEADER_NAMES) as Field[]) {
        if (columns[field] === undefined && HEADER_NAMES[field].includes(name)) columns[field] = col;
      }
    });
    if (columns.date !== undefined && columns.title !== undefined) return { row: r, columns };
  }
  return null;
}

/** The Compliance title without the branch suffix, and whether it had one. */
export function splitBranchSuffix(title: string): { title: string; branchCopy: boolean } {
  const text = clean(title);
  const m = BRANCH_SUFFIX.exec(text);
  return m ? { title: text.slice(0, m.index).trim(), branchCopy: true } : { title: text, branchCopy: false };
}

/** Reads the workbook. Never throws for a bad file; it reports it. */
export async function parseClientCalendarWorkbook(input: ArrayBuffer | Uint8Array): Promise<ParsedClientCalendar> {
  const errors: ImportIssue[] = [];
  const warnings: ImportIssue[] = [];
  const rows: ClientCalendarRow[] = [];

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(input as unknown as WorkbookInput);
  } catch {
    return { client: null, rows, warnings, errors: [{ row: 0, message: 'This file is not an Excel workbook. Save it as .xlsx and try again.' }] };
  }
  const sheet = workbook.worksheets.find((s) => s.name.trim().toLowerCase() === CLIENT_CALENDAR_SHEET.toLowerCase());
  const header = sheet ? findHeader(sheet) : null;
  if (!sheet || !header) {
    return {
      client: null,
      rows,
      warnings,
      errors: [{ row: 0, message: 'No Calendar sheet with Due Date and Compliance columns was found. Start from the client calendar template.' }],
    };
  }
  if (header.columns.client === undefined && header.columns.cin === undefined && header.columns.pan === undefined) {
    return {
      client: null,
      rows,
      warnings,
      errors: [
        {
          row: header.row,
          message: 'The Calendar sheet has no Client, CIN / LLPIN or PAN column, so it is not a client calendar. The firm-wide calendar is imported on the Statutory calendar page.',
        },
      ],
    };
  }

  const read = (row: ExcelJS.Row, field: Field): ExcelJS.CellValue => {
    const col = header.columns[field];
    return col === undefined ? null : row.getCell(col).value;
  };
  const text = (row: ExcelJS.Row, field: Field) => clean(cellText(read(row, field)));

  let client: ClientCalendarClient | null = null;
  for (let r = header.row + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const dueRaw = text(row, 'date');
    const titleRaw = text(row, 'title');
    if (!dueRaw && !titleRaw) continue;
    if (rows.length >= MAX_CLIENT_CALENDAR_ROWS) {
      errors.push({ row: r, message: `A client calendar can hold at most ${MAX_CLIENT_CALENDAR_ROWS} rows.` });
      break;
    }
    const dueOn = cellDate(read(row, 'date'));
    if (!dueRaw) warnings.push({ row: r, column: 'Due Date', message: 'The row has no due date, so it was left out.' });
    else if (!dueOn) warnings.push({ row: r, column: 'Due Date', message: `"${dueRaw}" is not a date, so the row was left out.` });
    if (!titleRaw) warnings.push({ row: r, column: 'Compliance', message: 'The row has no compliance name, so it was left out.' });

    const { title, branchCopy } = splitBranchSuffix(titleRaw);
    const parsed: ClientCalendarRow = {
      rowNumber: r,
      dueRaw,
      dueOn,
      act: text(row, 'act'),
      title,
      titleRaw,
      note: text(row, 'note'),
      branch: text(row, 'branch'),
      stateCode: idNumber(text(row, 'state')).slice(0, 2),
      branchCopy,
      area: text(row, 'area'),
      frequency: text(row, 'frequency'),
      owner: text(row, 'owner'),
      reviewer: text(row, 'reviewer'),
      client: text(row, 'client'),
      cin: idNumber(text(row, 'cin')),
      pan: idNumber(text(row, 'pan')),
    };
    if (!client && (parsed.client || parsed.cin || parsed.pan)) client = { name: parsed.client, cin: parsed.cin, pan: parsed.pan };
    else if (client) {
      const differs =
        (parsed.cin && client.cin && parsed.cin !== client.cin) ||
        (parsed.pan && client.pan && parsed.pan !== client.pan) ||
        (parsed.client && client.name && parsed.client.toLowerCase() !== client.name.toLowerCase());
      if (differs) errors.push({ row: r, message: 'This row names another client. A calendar workbook is for one client.' });
    }
    if (dueOn && titleRaw) rows.push(parsed);
  }

  if (!client) errors.push({ row: header.row + 1, message: 'The workbook names no client. Fill in the Client Details sheet (name, CIN or LLPIN, PAN).' });
  if (!errors.length && !rows.length) errors.push({ row: header.row + 1, message: 'The Calendar sheet has no due dates. Fill in the Calendar Input sheet first.' });
  return { client, rows, errors, warnings };
}
