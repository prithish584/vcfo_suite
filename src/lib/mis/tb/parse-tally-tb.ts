import ExcelJS from 'exceljs';
import { dateOf, text, type WorkbookInput } from '@/lib/receivables/import-workbook';
import { PERIOD, isZip } from '@/lib/receivables/tally-sales-register';
import { paise, type TbLine } from '../model';

/**
 * MIS — reads a Tally "Trial Balance" export (docs/specs/mis/PLAN.md). Pure: bytes in, ledgers out.
 *
 * The file is what Tally writes with Alt+E from Display More Reports › Trial Balance, with the period
 * set to one month:
 *  - a title block (company name, address lines, GSTINs, "Trial Balance", "1-Apr-26 to 30-Apr-26");
 *  - a heading row whose first cell is "Particulars", and one or two more heading rows under it
 *    ("Opening | Transactions | Closing", then "Balance | Debit | Credit | Balance");
 *  - one row per ledger, then "Grand Total".
 *
 * The same layout sits in the "1. Paste TB" sheet of the pilot client's MIS workbook, so that sheet is read
 * when a legacy workbook is uploaded instead of the raw export.
 *
 * Amounts follow the workbook's own formulas exactly:
 *  - month amount = transactions debit − transactions credit;
 *  - the closing balance is unsigned in the export, so its side is worked out: when
 *    |opening + month − closing| < 1 or |−opening + month − closing| < 1 it is a debit (+), else a
 *    credit (−). A "Dr"/"Cr" suffix, when Tally prints one, wins over that rule.
 */

export class TbImportError extends Error {
  constructor(readonly code: 'not_xlsx' | 'not_trial_balance' | 'no_rows') {
    super(code);
  }
}

export type TallyTrialBalance = {
  company: string;
  /** "1-Apr-26 to 30-Apr-26", as printed. */
  periodText: string | null;
  periodFrom: string | null;
  periodTo: string | null;
  /** YYYY-MM of the period's last day, or null when the file has no period line. */
  month: string | null;
  sheetName: string;
  lines: TbLine[];
  totals: { debit: number; credit: number };
};

type Side = 'dr' | 'cr' | null;
type Amount = { value: number; side: Side } | null;

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** A cell as an unsigned amount with its Dr/Cr side when printed. Brackets and minus mean credit. */
function amountWithSide(v: ExcelJS.CellValue): Amount {
  if (typeof v === 'number') return { value: Math.abs(v), side: v < 0 ? 'cr' : null };
  if (v && typeof v === 'object' && 'result' in v && typeof v.result === 'number') {
    return { value: Math.abs(v.result), side: v.result < 0 ? 'cr' : null };
  }
  const raw = text(v).replace(/[,₹\s]/g, '');
  if (!raw) return null;
  const sideMatch = raw.match(/(Dr|Cr)\.?$/i);
  const side: Side = sideMatch ? (sideMatch[1].toLowerCase() as Side) : null;
  let s = raw.replace(/(Dr|Cr)\.?$/i, '');
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (s.startsWith('-')) {
    negative = true;
    s = s.slice(1);
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return { value: n, side: side ?? (negative ? 'cr' : null) };
}

/** "1-Apr-26 to 30-Apr-26" → its two ISO dates. */
export function periodDates(periodText: string): { from: string | null; to: string | null } {
  const [a, b] = periodText.split(/\s+to\s+/i);
  return { from: a ? dateOf(a.trim()) : null, to: b ? dateOf(b.trim()) : null };
}

type Layout = { headerRow: number; particulars: number; opening: number; debit: number; credit: number; closing: number };

/** Finds the "Particulars" heading and, from the heading rows under it, which column is which. */
function findLayout(ws: ExcelJS.Worksheet): Layout | null {
  for (let r = 1; r <= Math.min(ws.rowCount, 60); r++) {
    const row = ws.getRow(r);
    for (let c = 1; c <= Math.min(row.cellCount || 10, 10); c++) {
      if (norm(text(row.getCell(c).value)) !== 'particulars') continue;
      const words: Record<number, string> = {};
      for (let rr = r; rr <= r + 2; rr++) {
        for (let cc = c + 1; cc <= c + 8; cc++) words[cc] = (words[cc] ?? '') + norm(text(ws.getRow(rr).getCell(cc).value));
      }
      const find = (word: string) => Number(Object.keys(words).find((k) => words[Number(k)].includes(word)) ?? 0);
      const opening = find('opening');
      const debit = find('debit');
      const credit = find('credit');
      const closing = find('closing');
      const fallback = (n: number) => c + n;
      return {
        headerRow: r,
        particulars: c,
        opening: opening || fallback(1),
        debit: debit || fallback(2),
        credit: credit || fallback(3),
        closing: closing || fallback(4),
      };
    }
  }
  return null;
}

function readSheet(ws: ExcelJS.Worksheet): TallyTrialBalance | null {
  const layout = findLayout(ws);
  if (!layout) return null;

  let company = '';
  let periodText: string | null = null;
  for (let r = 1; r <= Math.min(layout.headerRow + 1, 40); r++) {
    const row = ws.getRow(r);
    for (let c = 1; c <= Math.min(row.cellCount || 1, 6); c++) {
      const t = text(row.getCell(c).value).trim();
      if (!t) continue;
      if (!company && r < layout.headerRow) company = t;
      const m = t.match(PERIOD);
      if (m && !periodText) periodText = m[0].replace(/\s+/g, ' ');
    }
  }

  const lines: TbLine[] = [];
  let debitTotal = 0;
  let creditTotal = 0;
  // The heading block is the "Particulars" row and up to two rows of sub-headings under it.
  for (let r = layout.headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const ledger = text(row.getCell(layout.particulars).value).trim().replace(/\s+/g, ' ');
    if (!ledger || /^grand\s*total$/i.test(ledger)) continue;
    const opening = amountWithSide(row.getCell(layout.opening).value);
    const debit = amountWithSide(row.getCell(layout.debit).value);
    const credit = amountWithSide(row.getCell(layout.credit).value);
    const closing = amountWithSide(row.getCell(layout.closing).value);
    if (!opening && !debit && !credit && !closing) continue; // a group heading or an empty ledger

    const dr = debit?.value ?? 0;
    const cr = credit?.value ?? 0;
    const open = opening?.value ?? 0;
    const close = closing?.value ?? 0;
    const monthAmount = paise(dr - cr);
    let closingSigned: number;
    if (closing?.side === 'dr') closingSigned = close;
    else if (closing?.side === 'cr') closingSigned = -close;
    else {
      const debitSide = Math.abs(open + monthAmount - close) < 1 || Math.abs(-open + monthAmount - close) < 1;
      closingSigned = debitSide ? close : -close;
    }
    debitTotal += dr;
    creditTotal += cr;
    lines.push({
      ledger,
      opening: open,
      debit: dr,
      credit: cr,
      closing: close,
      monthAmount,
      closingSigned: paise(closingSigned),
    });
  }

  const dates = periodText ? periodDates(periodText) : { from: null, to: null };
  return {
    company,
    periodText,
    periodFrom: dates.from,
    periodTo: dates.to,
    month: dates.to ? dates.to.slice(0, 7) : null,
    sheetName: ws.name,
    lines,
    totals: { debit: paise(debitTotal), credit: paise(creditTotal) },
  };
}

/**
 * Reads the trial balance. Throws `TbImportError` when the file is not an xlsx trial balance.
 * A legacy MIS workbook is read through its "1. Paste TB" sheet; any other workbook through its
 * first sheet that has a "Particulars" heading.
 */
export async function parseTallyTrialBalance(input: Uint8Array | ArrayBuffer): Promise<TallyTrialBalance> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!isZip(bytes)) throw new TbImportError('not_xlsx');
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(bytes) as unknown as WorkbookInput);
  } catch {
    throw new TbImportError('not_xlsx');
  }
  const preferred = wb.worksheets.find((ws) => /paste\s*tb/i.test(ws.name));
  const order = preferred ? [preferred, ...wb.worksheets.filter((w) => w !== preferred)] : wb.worksheets;
  for (const ws of order) {
    const tb = readSheet(ws);
    if (!tb) continue;
    if (tb.lines.length === 0) throw new TbImportError('no_rows');
    return tb;
  }
  throw new TbImportError('not_trial_balance');
}
