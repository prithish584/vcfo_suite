import ExcelJS from 'exceljs';
import { text, type WorkbookInput } from '@/lib/receivables/import-workbook';
import { isZip } from '@/lib/receivables/tally-sales-register';
import type { TbLine } from '../model';
import type { TallyTrialBalance } from './parse-tally-tb';

/**
 * MIS — reads a Zoho Books "Trial Balance" report exported as Excel (owner, 3 Dec 2026, from the
 * firm's real October 2026 export). Pure: bytes in, the same shape the Tally reader gives out, so
 * the mapping, the statement and the checks need nothing new.
 *
 * The report has a title cell ("<Company> Trial Balance Basis: Accrual From 01/10/2026 To
 * 31/10/2026"), then the headings "Account | Account Code | Net Debit | Net Credit", then the
 * accounts under the groups Assets, Liabilities, Equities, Income and Expense. A group of accounts
 * (Input Tax Credits, GST Payable) lists its own accounts one step further in and ends with a
 * "Total for …" row. Group rows and "Total for" rows are left out; a parent account keeps its own
 * amount (GST Payable carries 6,03,175 of its own besides its three children).
 *
 * Each account's figure is its net debit or net credit for the report's dates: the month's
 * movement, not a closing balance (HSBC BANK shows a net credit; Current Year Earnings is 0). So the
 * month amount is Net Debit − Net Credit, which is all the P&L needs. There is no closing balance,
 * so the closing is taken as the same movement, and the upload warns that Cash & Bank then shows
 * the month's net movement.
 */

export const ZOHO_TB_MOVEMENT_WARNING =
  'Zoho Books trial balance: each account shows its net movement for the period, not its closing balance, so Cash & Bank shows the month’s net movement rather than the bank balance.';

export type ZohoTrialBalance = TallyTrialBalance & { warnings: string[] };

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** A cell as a number: plain, a formula's cached result, or text with commas. Empty is null. */
function amount(v: ExcelJS.CellValue): number | null {
  if (typeof v === 'number') return v;
  if (v && typeof v === 'object' && 'result' in v && typeof v.result === 'number') return v.result;
  const s = text(v).replace(/[,₹\s]/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** "01/10/2026" (day first, as Zoho Books India prints it) → "2026-10-01"; "1-Oct-26" for the period text. */
function dayFirst(s: string): { iso: string; tally: string } | null {
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return { iso: `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`, tally: `${d}-${MON[mo - 1]}-${String(y).slice(2)}` };
}

type Layout = { headerRow: number; account: number; debit: number; credit: number };

/** The heading row: "Account" with "Net Debit" and "Net Credit" (or "Debit" and "Credit" beside "Account Code"). */
function findLayout(ws: ExcelJS.Worksheet): Layout | null {
  for (let r = 1; r <= Math.min(ws.rowCount, 15); r++) {
    const heads = new Map<string, number>();
    const row = ws.getRow(r);
    for (let c = 1; c <= Math.min(row.cellCount || 10, 12); c++) {
      const k = norm(text(row.getCell(c).value));
      if (k && !heads.has(k)) heads.set(k, c);
    }
    const account = heads.get('account') ?? heads.get('accountname');
    if (!account || heads.has('particulars')) continue;
    const debit = heads.get('netdebit') ?? (heads.has('accountcode') ? heads.get('debit') : undefined);
    const credit = heads.get('netcredit') ?? (heads.has('accountcode') ? heads.get('credit') : undefined);
    if (debit && credit) return { headerRow: r, account, debit, credit };
  }
  return null;
}

/** The company and the period from the title above the headings. */
function titleOf(ws: ExcelJS.Worksheet, headerRow: number): { company: string; from: string | null; to: string | null; periodText: string | null } {
  let company = '';
  for (let r = 1; r < headerRow; r++) {
    const row = ws.getRow(r);
    for (let c = 1; c <= Math.min(row.cellCount || 4, 6); c++) {
      const t = text(row.getCell(c).value);
      if (!t.trim()) continue;
      if (!company) company = t.split(/\r?\n/)[0].trim();
      const m = t.match(/from\s+(\d{1,2}\/\d{1,2}\/\d{4})\s+to\s+(\d{1,2}\/\d{1,2}\/\d{4})/i);
      if (m) {
        const a = dayFirst(m[1]);
        const b = dayFirst(m[2]);
        if (a && b) return { company, from: a.iso, to: b.iso, periodText: `${a.tally} to ${b.tally}` };
      }
      const asOf = t.match(/as\s+of\s+(\d{1,2}\/\d{1,2}\/\d{4})/i);
      if (asOf) {
        const b = dayFirst(asOf[1]);
        if (b) return { company, from: null, to: b.iso, periodText: `As of ${b.tally}` };
      }
    }
  }
  return { company, from: null, to: null, periodText: null };
}

/**
 * Reads a Zoho Books trial balance, or returns null when the workbook is not one (so the caller can
 * try the next kind of file). Throws nothing for a file of another kind.
 */
export async function parseZohoTrialBalance(input: Uint8Array): Promise<ZohoTrialBalance | null> {
  if (!isZip(input)) return null;
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(input) as unknown as WorkbookInput);
  } catch {
    return null;
  }
  for (const ws of wb.worksheets) {
    const layout = findLayout(ws);
    if (!layout) continue;
    const title = titleOf(ws, layout.headerRow);
    const lines: TbLine[] = [];
    let printed: { debit: number; credit: number } | null = null;
    for (let r = layout.headerRow + 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const name = text(row.getCell(layout.account).value).trim().replace(/\s+/g, ' ');
      if (!name) continue;
      const dr = amount(row.getCell(layout.debit).value);
      const cr = amount(row.getCell(layout.credit).value);
      if (/^total for trial balance$/i.test(name)) {
        printed = { debit: round2(dr ?? 0), credit: round2(cr ?? 0) };
        continue;
      }
      // Group headings (Assets, Income …) carry no figures; "Total for …" rows add up accounts already read.
      if (/^total for\b/i.test(name) || (dr === null && cr === null)) continue;
      const debit = round2(dr ?? 0);
      const credit = round2(cr ?? 0);
      const move = round2(debit - credit);
      lines.push({ ledger: name, opening: 0, debit, credit, closing: Math.abs(move), monthAmount: move, closingSigned: move });
    }
    if (!lines.length) return null;
    const summed = { debit: round2(lines.reduce((t, l) => t + l.debit, 0)), credit: round2(lines.reduce((t, l) => t + l.credit, 0)) };
    return {
      company: title.company,
      periodText: title.periodText,
      periodFrom: title.from,
      periodTo: title.to,
      month: title.to ? title.to.slice(0, 7) : null,
      sheetName: ws.name,
      lines,
      // The report's own total when it prints one, so "Debit = Credit" checks the file as Zoho made it.
      totals: printed ?? summed,
      warnings: [ZOHO_TB_MOVEMENT_WARNING],
    };
  }
  return null;
}
