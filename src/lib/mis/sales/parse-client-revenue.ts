import ExcelJS from 'exceljs';
import { text, type WorkbookInput } from '@/lib/receivables/import-workbook';
import { amountOf, isZip, parseTallySalesRegister, TallyImportError } from '@/lib/receivables/tally-sales-register';
import { paise, type RevenueSource } from '../model';

/**
 * MIS — reads the month's client revenue from a sales file (owner, 1 Dec 2026: "either from Tally or
 * Zoho; the firm is shifting to Zoho"). Pure: bytes in, revenue per client out. Two files are known:
 *
 *  - Tally: the Sales Register (Display More Reports › Sales Register, Alt+E to Excel), read by the
 *    receivables parser (`src/lib/receivables/tally-sales-register.ts`). Revenue is the Value
 *    column, the invoice before GST; an export without a Value column falls back to Gross Total.
 *  - Zoho Books: Reports › Sales › "Sales by Customer", exported as XLSX or CSV (columns Customer
 *    Name, Invoice Count, Sales, Sales With Tax), or any invoice list with a Customer Name column and
 *    an amount column. Revenue is the amount without tax: Sales, else Sub Total, Item Total, Amount
 *    or Total, and Sales With Tax only when nothing else is there. Rows of one customer are summed.
 *
 * Which file it is comes from its header row: "Voucher No." is Tally, "Customer Name" is Zoho.
 */

export class SalesImportError extends Error {
  constructor(readonly code: 'not_sales_file' | 'no_rows') {
    super(code);
  }
}

export type ClientRevenueFile = {
  source: RevenueSource;
  /** "1-Nov-26 to 30-Nov-26" as printed in a Tally file; null for Zoho. */
  periodText: string | null;
  sheetName: string | null;
  /** Revenue per client, highest first; names as written in the file. */
  parties: Array<{ name: string; revenue: number }>;
  total: number;
  /** Rows read (invoices for Tally, rows for Zoho). */
  rows: number;
  warnings: string[];
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Zoho amount columns in order of preference: without tax first. */
const ZOHO_AMOUNT = ['sales', 'saleswithouttax', 'subtotal', 'itemtotal', 'amount', 'total', 'bcytotal', 'saleswithtax'];
const ZOHO_CUSTOMER = ['customername', 'customer', 'customerdisplayname', 'clientname'];
const SKIP_ROW = /^(grand\s*)?total$|^sub\s*total$/i;

function sumParties(rows: Array<{ name: string; amount: number }>): Array<{ name: string; revenue: number }> {
  const byName = new Map<string, { name: string; revenue: number }>();
  for (const r of rows) {
    const key = r.name.toLowerCase().replace(/\s+/g, ' ').trim();
    const cur = byName.get(key) ?? { name: r.name.replace(/\s+/g, ' ').trim(), revenue: 0 };
    cur.revenue += r.amount;
    byName.set(key, cur);
  }
  return [...byName.values()].map((p) => ({ ...p, revenue: paise(p.revenue) })).sort((a, b) => b.revenue - a.revenue);
}

function finish(source: RevenueSource, periodText: string | null, sheetName: string | null, rows: Array<{ name: string; amount: number }>, warnings: string[]): ClientRevenueFile {
  if (!rows.length) throw new SalesImportError('no_rows');
  const parties = sumParties(rows);
  return { source, periodText, sheetName, parties, total: paise(parties.reduce((t, p) => t + p.revenue, 0)), rows: rows.length, warnings };
}

/** Splits one CSV line, honouring double quotes. */
function csvCells(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** A Zoho table: find the header row, then read customer and amount. */
function readZohoTable(table: string[][], sheetName: string | null): ClientRevenueFile | null {
  for (let r = 0; r < Math.min(table.length, 30); r++) {
    const heads = table[r].map((h) => norm(h));
    const customer = heads.findIndex((h) => ZOHO_CUSTOMER.includes(h));
    if (customer < 0) continue;
    const amountKey = ZOHO_AMOUNT.find((k) => heads.includes(k));
    if (!amountKey) throw new SalesImportError('not_sales_file');
    const amount = heads.indexOf(amountKey);
    const rows: Array<{ name: string; amount: number }> = [];
    const warnings: string[] = [];
    if (amountKey === 'saleswithtax') warnings.push('The file has only "Sales With Tax"; revenue includes GST.');
    for (let i = r + 1; i < table.length; i++) {
      const name = (table[i][customer] ?? '').replace(/\s+/g, ' ').trim();
      if (!name || SKIP_ROW.test(name)) continue;
      const raw = (table[i][amount] ?? '').replace(/[,₹\s]/g, '').replace(/^INR/i, '').replace(/\(([\d.]+)\)/, '-$1');
      const n = Number(raw);
      if (!raw || !Number.isFinite(n)) {
        warnings.push(`Row ${i + 1} (${name.slice(0, 40)}): no amount; skipped.`);
        continue;
      }
      rows.push({ name: name.slice(0, 120), amount: n });
    }
    return finish('zoho', null, sheetName, rows, warnings);
  }
  return null;
}

function worksheetTable(ws: ExcelJS.Worksheet): string[][] {
  const out: string[][] = [];
  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const cells: string[] = [];
    for (let c = 1; c <= Math.max(row.cellCount, 1); c++) {
      const v = row.getCell(c).value;
      const n = amountOf(v);
      cells.push(typeof v === 'number' || (v && typeof v === 'object' && 'result' in v) ? String(n ?? '') : text(v));
    }
    out.push(cells);
  }
  return out;
}

/** Reads a Tally sales register or a Zoho Books sales export. Throws `SalesImportError`. */
export async function parseClientRevenue(input: Uint8Array | ArrayBuffer): Promise<ClientRevenueFile> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!bytes.length) throw new SalesImportError('no_rows');

  if (!isZip(bytes)) {
    // Not an xlsx: a Zoho CSV export, or nothing we know.
    const csv = new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
    if (!/customer/i.test(csv.slice(0, 4000))) throw new SalesImportError('not_sales_file');
    const table = csv.split(/\r?\n/).map(csvCells);
    const zoho = readZohoTable(table, null);
    if (!zoho) throw new SalesImportError('not_sales_file');
    return zoho;
  }

  // Tally first: its parser knows the register's header block and voucher rules.
  try {
    const t = await parseTallySalesRegister(bytes);
    const noValue = t.rows.some((r) => r.valueInr == null);
    const warnings = [...t.warnings];
    if (noValue) warnings.push('The register has no Value column; revenue is the Gross Total, which includes GST.');
    return finish(
      'tally',
      t.period || null,
      null,
      t.rows.map((r) => ({ name: r.clientName, amount: r.valueInr ?? r.amountInr })),
      warnings,
    );
  } catch (e) {
    if (!(e instanceof TallyImportError)) throw e;
    if (e.code === 'no_rows') throw new SalesImportError('no_rows');
  }

  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(bytes) as unknown as WorkbookInput);
  } catch {
    throw new SalesImportError('not_sales_file');
  }
  for (const ws of wb.worksheets) {
    const zoho = readZohoTable(worksheetTable(ws), ws.name);
    if (zoho) return zoho;
  }
  throw new SalesImportError('not_sales_file');
}
