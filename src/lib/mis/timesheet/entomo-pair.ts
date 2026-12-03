import ExcelJS from 'exceljs';
import type { WorkbookInput } from '@/lib/receivables/import-workbook';
import { isZip } from '@/lib/receivables/tally-sales-register';
import type { TimesheetRow } from '../model';
import { parseEntomoTimesheet, TimesheetImportError, type EntomoTimesheet } from './parse-entomo';
import { readPayRegister, type EorClient, type PayRegister } from './parse-pay-register';
import { readTimesheetLog, type LogEntry } from './parse-timesheet-log';

/**
 * MIS — the entomo month as two files (owner, 3 Dec 2026): the pay register (each person's gross pay)
 * and the day-by-day "Timesheet Comprehensive" export (hours per client per day). Together they give
 * what the single "Cost-Centre TimeSheet Allocation" sheet gives: one row per person with gross pay
 * and hours per client.
 */

export type EntomoFile = { name: string; bytes: Uint8Array };
export type EntomoFileKind = 'allocation' | 'pay_register' | 'timesheet_log';

export type EntomoPair = EntomoTimesheet & {
  /** The two files read, by name. */
  files: { payRegister: string; timesheet: string };
  /** Entries not yet approved whose hours were counted all the same. */
  draft: { entries: number; hours: number };
  /** Timesheet entries dated outside the month, which were left out. */
  outsideMonth: number;
  /** The pay register's EOR staff, added up per client (each is charged in full to that client). */
  eor: EorClient[];
};

export const PAIR_SHEET_NAME = 'Pay register + timesheet';

type Opened = { kind: 'pay_register'; pay: PayRegister } | { kind: 'timesheet_log'; log: LogEntry[] } | { kind: 'allocation' } | { kind: 'none' };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Opens a workbook and reads it as whichever export it is. The log is tried first: its headings are the most distinctive. */
async function open(bytes: Uint8Array, name = ''): Promise<Opened> {
  if (!isZip(bytes)) throw new TimesheetImportError('not_xlsx');
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(bytes) as unknown as WorkbookInput);
  } catch {
    throw new TimesheetImportError('not_xlsx');
  }
  const log = readTimesheetLog(wb);
  if (log) return { kind: 'timesheet_log', log };
  const pay = readPayRegister(wb, name);
  if (pay) return { kind: 'pay_register', pay };
  try {
    await parseEntomoTimesheet(bytes);
    return { kind: 'allocation' };
  } catch {
    return { kind: 'none' };
  }
}

/** Which entomo export a workbook is, or null when it is none of them. */
export async function detectEntomoFile(bytes: Uint8Array): Promise<EntomoFileKind | null> {
  try {
    const opened = await open(bytes);
    return opened.kind === 'none' ? null : opened.kind;
  } catch {
    return null;
  }
}

/** An employee id for joining: trimmed, lower-case, and without leading zeros when it is all digits. */
export function codeKey(code: string | null): string {
  const s = (code ?? '').trim().toLowerCase();
  return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, '') : s;
}

/** A name for joining: lower-case, with punctuation and extra spaces removed. */
export function nameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The month (YYYY-MM) that holds the most entries; the earliest seen wins a tie. */
function busiestMonth(log: LogEntry[]): string | null {
  const counts = new Map<string, number>();
  for (const e of log) if (e.date) counts.set(e.date.slice(0, 7), (counts.get(e.date.slice(0, 7)) ?? 0) + 1);
  let best: string | null = null;
  for (const [month, n] of counts) if (best === null || n > counts.get(best)!) best = month;
  return best;
}

/** Reads a pay register and a day-by-day timesheet, in either order, for one month (YYYY-MM). */
export async function parseEntomoPair(files: EntomoFile[], opts: { month?: string } = {}): Promise<EntomoPair> {
  let pay: { name: string; data: PayRegister } | null = null;
  let log: { name: string; data: LogEntry[] } | null = null;
  for (const f of files) {
    const opened = await open(f.bytes, f.name);
    if (opened.kind === 'pay_register' && !pay) pay = { name: f.name, data: opened.pay };
    // A month's timesheet may come as several exports (a zip of weekly files): their entries are read as one.
    if (opened.kind === 'timesheet_log') log = log ? { name: `${log.name} + ${f.name}`, data: [...log.data, ...opened.log] } : { name: f.name, data: opened.log };
  }
  if (!pay && !log) throw new TimesheetImportError('no_timesheet');
  if (!log) throw new TimesheetImportError('need_timesheet_file');
  if (!pay) throw new TimesheetImportError('need_pay_register');

  // The pay register's own month wins over the month on screen (owner, 2 Dec 2026: October files
  // uploaded while November was open went in as November and lost every timesheet hour). The month
  // on screen is used only for a register that does not say its month, then the busiest month.
  const month = pay.data.month ?? opts.month ?? busiestMonth(log.data);
  if (!month) throw new TimesheetImportError('month_required');

  // Pay register people first, in sheet order (employees, then consultants).
  type Person = { row: TimesheetRow; total: number; byClient: Map<string, number> };
  const people: Person[] = [];
  const byCode = new Map<string, Person>();
  const byName = new Map<string, Person | null>();
  const add = (p: { kind: TimesheetRow['kind']; rawCode: string | null; rawName: string; gross: number | null }, fromPay: boolean): Person => {
    const person: Person = {
      row: { sourceRow: people.length + 1, rawCode: p.rawCode, rawName: p.rawName, gross: p.gross, timesheetHours: null, hours: {}, kind: p.kind },
      total: 0,
      byClient: new Map(),
    };
    people.push(person);
    const ck = codeKey(p.rawCode);
    if (ck && !byCode.has(ck)) byCode.set(ck, person);
    const nk = nameKey(p.rawName);
    // Two pay register people with one name cannot be told apart by name, so that name joins nobody.
    if (nk) byName.set(nk, fromPay && byName.has(nk) ? null : (byName.get(nk) ?? person));
    return person;
  };
  for (const p of pay.data.people) add(p, true);

  const clientTotals = new Map<string, number>();
  const draft = { entries: 0, hours: 0 };
  let outsideMonth = 0;
  let inMonth = 0;
  for (const e of log.data) {
    if (!e.date || e.date.slice(0, 7) !== month) {
      outsideMonth++;
      continue;
    }
    inMonth++;
    const person = byCode.get(codeKey(e.rawCode)) ?? byName.get(nameKey(e.rawName)) ?? add({ kind: 'fte', rawCode: e.rawCode, rawName: e.rawName, gross: null }, false);
    person.total += e.hours;
    person.byClient.set(e.client, (person.byClient.get(e.client) ?? 0) + e.hours);
    clientTotals.set(e.client, (clientTotals.get(e.client) ?? 0) + e.hours);
    if (e.draft) {
      draft.entries++;
      draft.hours += e.hours;
    }
  }
  if (inMonth === 0 && pay.data.people.length === 0) throw new TimesheetImportError('no_hours_in_month');

  for (const p of people) {
    if (p.byClient.size === 0) continue;
    p.row.timesheetHours = round2(p.total);
    for (const [client, h] of p.byClient) if (round2(h) !== 0) p.row.hours[client] = round2(h);
  }
  const columns = [...clientTotals]
    .filter(([, h]) => round2(h) !== 0)
    .sort((a, b) => b[1] - a[1])
    .map(([name]) => name);

  return {
    sheetName: PAIR_SHEET_NAME,
    month,
    sheets: [],
    columns,
    rows: people.map((p) => p.row),
    files: { payRegister: pay.name, timesheet: log.name },
    draft: { entries: draft.entries, hours: round2(draft.hours) },
    outsideMonth,
    eor: pay.data.eor ?? [],
  };
}
