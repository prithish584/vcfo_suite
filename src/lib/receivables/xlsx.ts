import ExcelJS from 'exceljs';
import { COLOR, date, type DocCells, type DocColumn } from '@/lib/doc-kit';
import { addDataRow, addHeaderRow, addTitleBlock, addTotalRow, applyPrintSetup, argb, autoWidth, paiseColumns, styleStatusCell, XLSX_FONT } from '@/lib/doc-kit/xlsx';
import { istDay, standardDownloadName } from '@/lib/files/download-name';
import { foreignAmountHeader } from './currencies';
import { daysOverdue, monthBlocks, rowStatus, shownAmount, type MonthBlock } from './doc-model';
import type { SnapshotRow } from './model';
import { foreignAmountOf, isForeignRow, isOpen, sumInr } from './summary';

/**
 * RECEIVABLES EXCEL EXPORT — the published version as an .xlsx on the SBC document kit. Sheet
 * "Summary": a title block, then a month block per invoice month (group heading, orange head, the
 * rows, the month's open total) and Total Receivables. Sheet "Invoices": one flat row per invoice
 * for filtering. Used for the email attachment and the Download Excel buttons.
 *
 * Status colours come from the kit: overdue red, due today amber, received green, due later muted.
 * When any row is in a foreign currency, Summary gains Currency and the foreign amount ("USD
 * Amount", or "Foreign Amount" when currencies are mixed) before the INR, and Invoices gains
 * Currency, the foreign amount and Booked rate after Amount INR.
 */

export type ReceivablesWorkbookOptions = {
  /** Shown under the title: the client organisation, partner or view name. */
  client?: string;
};

const FC_FORMAT = '#,##0.00';
const RATE_FORMAT = '0.0000';
const solid = (hex: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: argb(hex) } });

const col = (key: string, label: string, kind: DocColumn['kind'] = 'text'): DocColumn => ({ key, label, kind });

function summaryColumns(foreign: boolean, fcCodes: string[]): DocColumn[] {
  return [
    col('client', 'Client'),
    col('due', 'Due Date', 'date'),
    ...(foreign ? [col('currency', 'Currency'), col('fc', foreignAmountHeader(fcCodes), 'number')] : []),
    col('amount', 'Invoice Amount INR', 'money'),
    col('days', 'No of Days Over Due', 'number'),
    col('remarks', 'Remarks'),
  ];
}

function invoiceColumns(foreign: boolean, fcCodes: string[]): DocColumn[] {
  return [
    col('month', 'Invoice month', 'date'),
    col('client', 'Client'),
    col('invoiceNo', 'Invoice no.'),
    col('partner', 'Client partner'),
    col('due', 'Due date', 'date'),
    col('amount', 'Amount INR', 'money'),
    ...(foreign ? [col('currency', 'Currency'), col('fc', foreignAmountHeader(fcCodes, 'amount'), 'number'), col('rate', 'Booked rate', 'number')] : []),
    col('days', 'Days overdue', 'number'),
    col('status', 'Status'),
    col('paidOn', 'Paid on', 'date'),
  ];
}

const currencyOf = (r: SnapshotRow): string => (isForeignRow(r) ? (r.currency ?? '').toUpperCase() : 'INR');

function summaryCells(r: SnapshotRow, today: string, foreign: boolean): DocCells {
  const dl = daysOverdue(r, today);
  return {
    client: r.clientName,
    due: r.dueDate,
    ...(foreign ? { currency: currencyOf(r), fc: foreignAmountOf(r) } : {}),
    amount: shownAmount(r),
    days: isOpen(r) ? (dl ?? '-') : '',
    remarks: isOpen(r) ? '' : 'Received',
  };
}

function invoiceCells(r: SnapshotRow, today: string, foreign: boolean): DocCells {
  return {
    month: r.invoiceMonth,
    client: r.clientName,
    invoiceNo: r.invoiceNo ?? '',
    partner: r.partnerName ?? '',
    due: r.dueDate,
    amount: shownAmount(r),
    ...(foreign ? { currency: currencyOf(r), fc: foreignAmountOf(r), rate: isForeignRow(r) && r.fxRate ? r.fxRate : null } : {}),
    days: daysOverdue(r, today) ?? '',
    status: isOpen(r) ? 'Open' : 'Received',
    paidOn: r.paidOn ?? '',
  };
}

function colourDays(cell: ExcelJS.Cell, r: SnapshotRow, today: string): void {
  const status = rowStatus(r, today);
  if (status === 'due-later') cell.font = { name: XLSX_FONT, size: 10, color: { argb: argb(COLOR.muted) } };
  else styleStatusCell(cell, status);
}

function writeMonthBlock(ws: ExcelJS.Worksheet, start: number, block: MonthBlock, cols: DocColumn[], o: { today: string; foreign: boolean; paise: ReadonlySet<string> }): number {
  let r = start;
  const heading = ws.getRow(r);
  heading.height = 22;
  ws.mergeCells(r, 1, r, cols.length);
  const hc = heading.getCell(1);
  hc.value = block.title;
  hc.font = { name: XLSX_FONT, size: 11, bold: true, color: { argb: argb(COLOR.navy) } };
  hc.fill = solid(COLOR.orangeSoft);
  hc.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  addHeaderRow(ws, ++r, cols);
  const daysKey = cols.findIndex((c) => c.key === 'days') + 1;
  const remarksKey = cols.findIndex((c) => c.key === 'remarks') + 1;
  for (const inv of block.rows) {
    r++;
    const row = addDataRow(ws, r, cols, summaryCells(inv, o.today, o.foreign), { paise: o.paise });
    if (o.foreign) row.getCell(cols.findIndex((c) => c.key === 'fc') + 1).numFmt = FC_FORMAT;
    if (isOpen(inv)) colourDays(row.getCell(daysKey), inv, o.today);
    else {
      row.eachCell({ includeEmpty: true }, (c, n) => {
        if (n <= cols.length) c.fill = solid(COLOR.positiveSoft);
      });
      styleStatusCell(row.getCell(remarksKey), 'received');
    }
  }
  r++;
  addTotalRow(ws, r, cols, { client: `${block.short}- Receivables`, amount: block.openInr }, o.paise);
  return r + 2;
}

function buildSummary(wb: ExcelJS.Workbook, rows: SnapshotRow[], today: string, title: Parameters<typeof addTitleBlock>[1], fcCodes: string[]): void {
  const ws = wb.addWorksheet('Summary', { views: [{ showGridLines: false }] });
  const foreign = rows.some(isForeignRow);
  const cols = summaryColumns(foreign, fcCodes);
  let r = addTitleBlock(ws, title);
  const paise = paiseColumns(cols, [...rows.map((x) => ({ amount: shownAmount(x) })), { amount: sumInr(rows.filter(isOpen)) }]);
  for (const block of monthBlocks(rows, today)) r = writeMonthBlock(ws, r, block, cols, { today, foreign, paise });
  addTotalRow(ws, r, cols, { client: 'Total Receivables', amount: sumInr(rows.filter(isOpen)) }, paise);
  ws.autoFilter = undefined;
  ws.views = [{ showGridLines: false }];
  autoWidth(ws, cols, { fromRow: 5 });
  ws.getColumn(1).width = Math.max(ws.getColumn(1).width ?? 0, 26);
  applyPrintSetup(ws, { orientation: foreign ? 'landscape' : 'portrait' });
}

function buildInvoices(wb: ExcelJS.Workbook, rows: SnapshotRow[], today: string, title: Parameters<typeof addTitleBlock>[1], fcCodes: string[]): void {
  const ws = wb.addWorksheet('Invoices', { views: [{ showGridLines: false }] });
  const foreign = rows.some(isForeignRow);
  const cols = invoiceColumns(foreign, fcCodes);
  const head = addTitleBlock(ws, { ...title, title: 'Receivables · Invoices' });
  addHeaderRow(ws, head, cols);
  const sorted = [...rows].sort((a, b) => a.invoiceMonth.localeCompare(b.invoiceMonth) || a.dueDate.localeCompare(b.dueDate));
  const paise = paiseColumns(cols, sorted.map((x) => ({ amount: shownAmount(x) })));
  const at = (key: string) => cols.findIndex((c) => c.key === key) + 1;
  sorted.forEach((inv, i) => {
    const row = addDataRow(ws, head + 1 + i, cols, invoiceCells(inv, today, foreign), { zebra: i % 2 === 1, paise });
    row.getCell(at('month')).numFmt = 'mmm-yyyy';
    if (foreign) {
      row.getCell(at('fc')).numFmt = FC_FORMAT;
      row.getCell(at('rate')).numFmt = RATE_FORMAT;
    }
    const status = rowStatus(inv, today);
    if (status === 'due-later') row.getCell(at('status')).font = { name: XLSX_FONT, size: 10, bold: true, color: { argb: argb(COLOR.muted) } };
    else styleStatusCell(row.getCell(at('status')), status);
    if (status === 'overdue') colourDays(row.getCell(at('days')), inv, today);
  });
  autoWidth(ws, cols, { fromRow: head });
  applyPrintSetup(ws, { headerRow: head });
}

export async function receivablesWorkbook(rows: SnapshotRow[], today: string, options: ReceivablesWorkbookOptions = {}): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'VCFO Suite';
  const fcCodes = rows.filter(isForeignRow).map((r) => r.currency);
  const title = { title: 'Receivables', client: options.client, period: `As of ${date(today)}`, preparedOn: date(today) };
  buildSummary(wb, rows, today, title, fcCodes);
  buildInvoices(wb, rows, today, title, fcCodes);
  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}

/** The standard download name (GL-08): `Receivables[-<view>]_<Client>_<DD-MM-YYYY>.xlsx`. */
export function receivablesWorkbookName(clientOrgName: string, today: string, view = ''): string {
  return standardDownloadName(view ? `Receivables ${view}` : 'Receivables', clientOrgName, 'xlsx', istDay(today));
}
