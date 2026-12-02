import ExcelJS from 'exceljs';
import { text, type WorkbookInput } from '@/lib/receivables/import-workbook';
import { amountOf, isZip } from '@/lib/receivables/tally-sales-register';
import { paise } from '../model';

/**
 * MIS — reads a Zoho Books "Profit and Loss" report run for one cost centre (owner, 2 Dec 2026: the
 * firm exports one per client, "Profit and Loss - <client> - Oct 2026.xlsx", and zips the month's
 * files). Pure: bytes in, the cost centre's income and costs out. Returns null for any other file.
 *
 * The file, as Zoho writes it:
 *  - one sheet; its first cell holds the company, "Profit and Loss", "Basis: Accrual", the period
 *    "From 01/10/2026 To 31/10/2026" and "Cost Centre: <name>", on separate lines;
 *  - a heading row "Account | Account Code | Total";
 *  - section rows (Operating Income, Cost of Goods Sold, Operating Expense, Non Operating Income,
 *    Non Operating Expense, Other Comprehensive Income), each followed by its accounts, indented,
 *    with the amount under Total;
 *  - summary rows ("Total for …", Gross Profit, Operating Profit, Net Profit/Loss).
 *
 * The summary rows come out of the export as 0 (they are formulas Zoho does not calculate in the
 * file), so they are never read: every figure here is added up from the account rows.
 */

export type CostCentreLine = { account: string; amount: number };

export type CostCentrePl = {
  costCentre: string;
  /** YYYY-MM of the period's last day, or null when the file has no period line. */
  month: string | null;
  periodText: string | null;
  /** Operating Income accounts: the client's revenue. */
  income: CostCentreLine[];
  /** Cost of Goods Sold and Operating Expense accounts charged to the cost centre. */
  expenses: CostCentreLine[];
  otherIncome: CostCentreLine[];
  otherExpenses: CostCentreLine[];
  revenue: number;
  cost: number;
};

const SECTIONS: Record<string, 'income' | 'expenses' | 'otherIncome' | 'otherExpenses' | 'skip'> = {
  'operating income': 'income',
  'cost of goods sold': 'expenses',
  'operating expense': 'expenses',
  'operating expenses': 'expenses',
  'non operating income': 'otherIncome',
  'non operating expense': 'otherExpenses',
  'non operating expenses': 'otherExpenses',
  'other comprehensive income': 'skip',
};
const SUMMARY = /^(total for |gross profit|operating profit|net profit|net loss)/i;

/** "From 01/10/2026 To 31/10/2026" → 2026-10. Day first unless the numbers say otherwise (Zoho India writes dd/MM/yyyy). */
export function monthOfPeriod(periodText: string): string | null {
  const m = periodText.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s*to\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/i);
  if (!m) return null;
  const a = Number(m[4]);
  const b = Number(m[5]);
  const month = a > 12 ? b : b > 12 ? a : b;
  if (month < 1 || month > 12) return null;
  return `${m[6]}-${String(month).padStart(2, '0')}`;
}

const sum = (lines: CostCentreLine[]) => paise(lines.reduce((t, l) => t + l.amount, 0));

export async function readCostCentrePl(input: Uint8Array): Promise<CostCentrePl | null> {
  if (!isZip(input)) return null;
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(input) as unknown as WorkbookInput);
  } catch {
    return null;
  }
  const ws = wb.worksheets[0];
  if (!ws) return null;

  // The title block: "Profit and Loss" and "Cost Centre: <name>" in the first rows.
  let title = '';
  for (let r = 1; r <= Math.min(ws.rowCount, 6); r++) {
    ws.getRow(r).eachCell({ includeEmpty: false }, (c) => {
      title += `\n${text(c.value)}`;
    });
  }
  if (!/profit\s+and\s+loss/i.test(title)) return null;
  const centre = title.match(/cost\s*cent(?:re|er)\s*:\s*([^\n]+)/i)?.[1]?.trim();
  if (!centre) return null;
  const periodText = title.match(/from\s+\S+\s+to\s+\S+/i)?.[0] ?? null;

  // The heading row: "Account" first, "Total" for the amount.
  let headRow = 0;
  let amountCol = 0;
  for (let r = 1; r <= Math.min(ws.rowCount, 12) && !headRow; r++) {
    const row = ws.getRow(r);
    if (text(row.getCell(1).value).trim().toLowerCase() !== 'account') continue;
    row.eachCell({ includeEmpty: false }, (c, col) => {
      if (text(c.value).trim().toLowerCase() === 'total') amountCol = col;
    });
    if (amountCol) headRow = r;
  }
  if (!headRow) return null;

  const out: Pick<CostCentrePl, 'income' | 'expenses' | 'otherIncome' | 'otherExpenses'> = { income: [], expenses: [], otherIncome: [], otherExpenses: [] };
  let section: keyof typeof out | 'skip' | null = null;
  for (let r = headRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const label = text(row.getCell(1).value).replace(/\s+/g, ' ').trim();
    if (!label) continue;
    const heading = SECTIONS[label.toLowerCase()];
    if (heading) {
      section = heading;
      continue;
    }
    if (SUMMARY.test(label) || !section || section === 'skip') continue;
    const amount = amountOf(row.getCell(amountCol).value);
    if (amount === null || amount === 0) continue;
    out[section].push({ account: label.slice(0, 120), amount: paise(amount) });
  }

  return {
    costCentre: centre.slice(0, 120),
    month: periodText ? monthOfPeriod(periodText) : null,
    periodText,
    ...out,
    revenue: sum(out.income),
    cost: sum(out.expenses),
  };
}
