import ExcelJS from 'exceljs';
import { COLOR, date, type DocCells, type DocColumn } from '@/lib/doc-kit';
import { addDataRow, addHeaderRow, addTitleBlock, addTotalRow, applyPrintSetup, argb, autoWidth, paiseColumns, XLSX_FONT } from '@/lib/doc-kit/xlsx';
import type { Statement } from './statement';

/**
 * RECEIVABLES STATEMENT EXCEL: the statement of account as an .xlsx on the SBC document kit. Sheet
 * "Statement" holds the title block, the summary (opening, invoiced, received, closing) and every
 * line; sheet "Receipts" lists the payments received in the period. Money is ₹ with lakh grouping,
 * dates are dd-mmm-yyyy, received lines are green and overdue days red.
 */

const col = (key: string, label: string, kind: DocColumn['kind'] = 'text'): DocColumn => ({ key, label, kind });

const SUMMARY_COLUMNS: DocColumn[] = [col('label', 'Summary'), col('gap', ''), col('count', 'Invoices', 'number'), col('amount', 'Amount INR', 'money')];
const LEDGER_COLUMNS: DocColumn[] = [
  col('invoiceDate', 'Invoice date', 'date'),
  col('client', 'Client'),
  col('invoiceNo', 'Invoice no.'),
  col('due', 'Due date', 'date'),
  col('amount', 'Amount INR', 'money'),
  col('receivedOn', 'Received on', 'date'),
  col('receivedInr', 'Received INR', 'money'),
  col('closingInr', 'Closing INR', 'money'),
  col('days', 'Days overdue', 'number'),
];
const RECEIPT_COLUMNS: DocColumn[] = [
  col('receivedOn', 'Received on', 'date'),
  col('client', 'Client'),
  col('invoiceNo', 'Invoice no.'),
  col('cleared', 'Balance cleared INR', 'money'),
  col('credited', 'INR credited', 'money'),
];

const NOTE = 'Part payments are already netted off each balance. Received INR is the balance a receipt cleared; the Receipts sheet shows the INR credited.';

function summaryRows(st: Statement): DocCells[] {
  return [
    { label: `Opening balance on ${date(st.from)}`, count: st.opening.count, amount: st.opening.inr },
    { label: 'Invoiced in the period', count: st.invoiced.count, amount: st.invoiced.inr },
    { label: 'Received in the period', count: st.received.count, amount: -st.received.inr },
    { label: `Closing balance on ${date(st.to)}`, count: st.closing.count, amount: st.closing.inr },
  ];
}

function ledgerRow(l: Statement['lines'][number]): DocCells {
  return {
    invoiceDate: l.invoiceDate,
    client: l.kind === 'opening' ? `${l.clientName} (brought forward)` : l.clientName,
    invoiceNo: l.invoiceNo ?? '',
    due: l.dueDate,
    amount: l.amountInr,
    receivedOn: l.receivedOn ?? '',
    receivedInr: l.receivedInr || '',
    closingInr: l.closingInr || '',
    days: l.daysOverdue ?? '',
  };
}

function writeSummary(ws: ExcelJS.Worksheet, start: number, st: Statement): number {
  addHeaderRow(ws, start, SUMMARY_COLUMNS);
  ws.mergeCells(start, 1, start, 2);
  const rows = summaryRows(st);
  const paise = paiseColumns(SUMMARY_COLUMNS, rows);
  rows.forEach((cells, i) => {
    const r = start + 1 + i;
    const last = i === rows.length - 1;
    if (last) addTotalRow(ws, r, SUMMARY_COLUMNS, cells, paise);
    else addDataRow(ws, r, SUMMARY_COLUMNS, cells, { paise });
    ws.mergeCells(r, 1, r, 2);
  });
  return start + rows.length + 2;
}

function writeLedger(ws: ExcelJS.Worksheet, start: number, st: Statement): number {
  addHeaderRow(ws, start, LEDGER_COLUMNS);
  const rows = st.lines.map(ledgerRow);
  const totals: DocCells = { invoiceDate: 'Total', amount: st.opening.inr + st.invoiced.inr, receivedInr: st.received.inr, closingInr: st.closing.inr };
  const paise = paiseColumns(LEDGER_COLUMNS, [...rows, totals]);
  st.lines.forEach((l, i) => {
    const row = addDataRow(ws, start + 1 + i, LEDGER_COLUMNS, rows[i], { paise });
    if (l.receivedOn) row.eachCell({ includeEmpty: true }, (c, n) => n <= LEDGER_COLUMNS.length && (c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(COLOR.positiveSoft) } }));
    if (l.daysOverdue) row.getCell(9).font = { name: XLSX_FONT, size: 10, bold: true, color: { argb: argb(COLOR.danger) } };
  });
  const totalRow = start + 1 + rows.length;
  addTotalRow(ws, totalRow, LEDGER_COLUMNS, totals, paise);
  return totalRow;
}

export async function statementWorkbook(st: Statement, orgName: string): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'VCFO Suite';
  const ws = wb.addWorksheet('Statement', { views: [{ showGridLines: false }] });
  const period = `${date(st.from)} to ${date(st.to)}`;
  const head = addTitleBlock(ws, { title: 'Statement of account', client: `${st.client ?? 'All clients'}   ·   ${orgName}`, period });
  const ledgerStart = writeSummary(ws, head, st);
  const totalRow = writeLedger(ws, ledgerStart, st);
  const note = ws.getCell(totalRow + 2, 1);
  note.value = NOTE;
  note.font = { name: XLSX_FONT, size: 9, italic: true, color: { argb: argb(COLOR.muted) } };
  ws.views = [{ showGridLines: false }];
  autoWidth(ws, LEDGER_COLUMNS, { fromRow: head });
  ws.getColumn(2).width = Math.max(ws.getColumn(2).width ?? 0, 26);
  ws.getColumn(1).width = Math.max(ws.getColumn(1).width ?? 0, 14);
  // Column D also holds the summary amounts, including the red negative "Received" figure.
  ws.getColumn(4).width = Math.max(ws.getColumn(4).width ?? 0, 18);
  applyPrintSetup(ws, { orientation: 'landscape' });

  const rc = wb.addWorksheet('Receipts', { views: [{ showGridLines: false }] });
  const rcHead = addTitleBlock(rc, { title: 'Receipts in the period', client: st.client ?? 'All clients', period });
  addHeaderRow(rc, rcHead, RECEIPT_COLUMNS);
  const receipts = st.receipts.map((l): DocCells => ({ receivedOn: l.receivedOn, client: l.clientName, invoiceNo: l.invoiceNo ?? '', cleared: l.receivedInr, credited: l.creditedInr ?? '' }));
  const paise = paiseColumns(RECEIPT_COLUMNS, receipts);
  receipts.forEach((cells, i) => addDataRow(rc, rcHead + 1 + i, RECEIPT_COLUMNS, cells, { zebra: i % 2 === 1, paise }));
  autoWidth(rc, RECEIPT_COLUMNS, { fromRow: rcHead });
  applyPrintSetup(rc, { headerRow: rcHead });

  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}
