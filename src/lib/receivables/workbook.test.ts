import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { amountsOf, parseReceivablesWorkbook, type WorkbookInput } from './import-workbook';
import { isPublicKeyShape, partnerSlug, publicPageUrl } from './links';
import { newPublicKey } from './public-key';
import type { SnapshotRow } from './model';
import { receivablesWorkbook, receivablesWorkbookName } from './xlsx';

/** A workbook shaped like "Receivables Summary Week 1 November.xlsx" (columns E to I). */
async function financeSheet(): Promise<WorkbookInput> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  const put = (r: number, values: ExcelJS.CellValue[]) => values.forEach((v, n) => (ws.getCell(r, 5 + n).value = v));
  const due = (iso: string) => new Date(`${iso}T00:00:00Z`);
  put(5, ['August -26 -Receivables']);
  put(6, ['Client', 'Due Date', 'Invoice Amount INR', 'No of Days Over Due ', 'Remarks']);
  put(7, ['Bupa ', due('2026-11-02'), 2010500, { formula: 'IF(TODAY()-F7<0,"-",TODAY()-F7)', result: 0 }]);
  put(8, ["Aug'26- Receivables", null, { formula: 'SUM(G7)', result: 2010500 }]);
  put(10, ['September -26 -Receivables']);
  put(11, ['Client', 'Due Date', 'Invoice Amount INR', 'No of Days Over Due ', 'Remarks']);
  put(12, ['Emburse', due('2026-10-30'), 22757764, 3, 'Received']);
  put(13, ['Bupa', 46340, { formula: '1976259+1643932', result: 3620191 }, '-']);
  put(14, ['Duravant', due('2026-10-16'), 6456984, 17]);
  put(15, ['Broken', null, 100]);
  put(16, ["Sep'26- Receivables", null, { formula: 'SUM(G12:G15)-G12', result: 1 }]);
  put(17, ['Total Receivables', null, { formula: 'G8+G16', result: 1 }]);
  const prev = wb.addWorksheet('Sheet2');
  prev.getCell('D8').value = 'Emburse';
  return wb.xlsx.writeBuffer();
}

describe('parseReceivablesWorkbook', () => {
  it('reads month blocks, splits summed cells and marks received rows', async () => {
    const r = await parseReceivablesWorkbook(await financeSheet(), { receivedOn: '2026-11-01' });
    expect(r.sheetName).toBe('Sheet1');
    expect(r.invoices.map((i) => [i.invoiceMonth, i.clientName, i.dueDate, i.amountInr, i.status, i.part])).toEqual([
      ['2026-08-01', 'Bupa', '2026-11-02', 2010500, 'open', null],
      ['2026-09-01', 'Emburse', '2026-10-30', 22757764, 'received', null],
      ['2026-09-01', 'Bupa', '2026-11-14', 1976259, 'open', '1 of 2'],
      ['2026-09-01', 'Bupa', '2026-11-14', 1643932, 'open', '2 of 2'],
      ['2026-09-01', 'Duravant', '2026-10-16', 6456984, 'open', null],
    ]);
    expect(r.invoices[1].paidOn).toBe('2026-11-01');
    expect(r.warnings).toEqual(['Row 15 (Broken): no due date, skipped.']);
  });

  it('falls back to the cached result for other formulas', () => {
    expect(amountsOf({ formula: 'G7*2', result: 40 } as ExcelJS.CellValue)).toEqual([40]);
    expect(amountsOf('20,10,500')).toEqual([2010500]);
  });
});

describe('receivablesWorkbook', () => {
  it('writes the summary and a flat invoice sheet that read back', async () => {
    const rows: SnapshotRow[] = [
      { id: 'a', invoiceMonth: '2026-09-01', clientName: 'Duravant', invoiceNo: 'SC/09/03', partnerId: null, partnerSlug: 'yash', partnerName: 'Yash Babbar', dueDate: '2026-10-16', amountInr: 6456984, status: 'open', paidOn: null, paidAmount: null, paidVia: null, partPaid: 0, remindersPausedUntil: null, pauseReason: null },
    ];
    const bytes = await receivablesWorkbook(rows, '2026-11-03');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes as unknown as WorkbookInput);
    const summary = wb.getWorksheet('Summary')!;
    expect(summary.getCell('A5').value).toBe('September-26 Receivables');
    expect(summary.getCell('A7').value).toBe('Duravant');
    expect(summary.getCell('D7').value).toBe(18);
    const flat = wb.getWorksheet('Invoices')!;
    expect(flat.getCell('C6').value).toBe('SC/09/03');
    expect(flat.getCell('D6').value).toBe('Yash Babbar');
  });
});

describe('receivablesWorkbook with a foreign row', () => {
  const base = { partnerId: null, partnerSlug: 'yash', partnerName: 'Yash Babbar', paidOn: null, paidAmount: null, paidVia: null, partPaid: 0, remindersPausedUntil: null, pauseReason: null, status: 'open' as const };
  it('adds Currency and USD columns only when a row is foreign', async () => {
    const rows: SnapshotRow[] = [
      { ...base, id: 'a', invoiceMonth: '2026-09-01', clientName: 'Duravant', invoiceNo: 'SC/09/03', dueDate: '2026-10-16', amountInr: 6456984 },
      { ...base, id: 'b', invoiceMonth: '2026-09-01', clientName: 'Vena US', invoiceNo: 'SC/09/04', dueDate: '2026-10-20', amountInr: 999000, currency: 'USD', fcAmount: 12000, fxRate: 83.25 },
    ];
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await receivablesWorkbook(rows, '2026-11-03')) as unknown as WorkbookInput);
    const summary = wb.getWorksheet('Summary')!;
    expect(summary.getRow(6).values).toEqual([undefined, 'Client', 'Due Date', 'Currency', 'USD Amount', 'Invoice Amount INR', 'No of Days Over Due', 'Remarks']);
    expect(summary.getCell('C7').value).toBe('INR');
    expect(summary.getCell('D8').value).toBe(12000);
    expect(summary.getCell('E8').value).toBe(999000);
    const flat = wb.getWorksheet('Invoices')!;
    expect(flat.getCell('G5').value).toBe('Currency');
    expect(flat.getCell('H7').value).toBe(12000);
    expect(flat.getCell('I7').value).toBe(83.25);
    expect(flat.getCell('K5').value).toBe('Status');
  });
});

describe('receivablesWorkbook on the document kit', () => {
  const base = { partnerId: null, partnerSlug: 'yash', partnerName: 'Yash Babbar', paidOn: null, paidAmount: null, paidVia: null, partPaid: 0, remindersPausedUntil: null, pauseReason: null, status: 'open' as const, invoiceMonth: '2026-09-01' };
  const rows: SnapshotRow[] = [
    { ...base, id: 'a', clientName: 'Duravant', invoiceNo: 'SC/09/03', dueDate: '2026-10-16', amountInr: 6456984.5 },
    { ...base, id: 'b', clientName: 'Bupa', invoiceNo: 'SC/09/04', dueDate: '2026-11-03', amountInr: 100000 },
    { ...base, id: 'c', clientName: 'Emburse', invoiceNo: 'SC/09/05', dueDate: '2026-11-20', amountInr: 50000 },
    { ...base, id: 'd', clientName: 'Paid Co', invoiceNo: 'SC/09/06', dueDate: '2026-10-30', amountInr: 70000, status: 'received' as const, paidOn: '2026-11-01', paidAmount: 70000 },
  ];
  const load = async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await receivablesWorkbook(rows, '2026-11-03', { client: 'Demo Summit' })) as unknown as WorkbookInput);
    return wb;
  };
  const fill = (c: ExcelJS.Cell) => (c.fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb;
  const fontColor = (c: ExcelJS.Cell) => c.font?.color?.argb;

  it('puts a kit title block on both sheets and keeps no black bars', async () => {
    const wb = await load();
    for (const name of ['Summary', 'Invoices']) {
      const ws = wb.getWorksheet(name)!;
      expect(String(ws.getCell('A2').value)).toContain('Receivables');
      expect(String(ws.getCell('A3').value)).toBe('Demo Summit   ·   As of 03-Nov-2026   ·   Prepared on 03-Nov-2026');
      expect(ws.pageSetup.fitToWidth).toBe(1);
    }
    const summary = wb.getWorksheet('Summary')!;
    expect(fill(summary.getCell('A5'))).toBe('FFFDEEDD');
    expect(fill(summary.getCell('A6'))).toBe('FFEC6A1F');
  });

  it('colours status cells overdue red, due today amber, received green, due later muted', async () => {
    const wb = await load();
    const s = wb.getWorksheet('Summary')!;
    // Rows by due date: Duravant (overdue 18 days), Paid Co (received), Bupa (due today), Emburse (later).
    expect(s.getCell('A7').value).toBe('Duravant');
    expect(fontColor(s.getCell('D7'))).toBe('FFC0182F');
    expect(s.getCell('A8').value).toBe('Paid Co');
    expect(fill(s.getCell('E8'))).toBe('FFE6F4EA');
    expect(fontColor(s.getCell('E8'))).toBe('FF15803D');
    expect(s.getCell('A9').value).toBe('Bupa');
    expect(fontColor(s.getCell('D9'))).toBe('FFB26A00');
    expect(fontColor(s.getCell('D10'))).toBe('FF5E6E85');
    const flat = wb.getWorksheet('Invoices')!;
    expect(flat.getCell('H6').value).toBe('Open');
    expect(fontColor(flat.getCell('H6'))).toBe('FFC0182F');
  });

  it('shows rupee formats and a total row with a navy rule', async () => {
    const wb = await load();
    const s = wb.getWorksheet('Summary')!;
    expect(s.getCell('C7').numFmt).toContain('₹');
    expect(s.getCell('C7').numFmt).toContain('.00');
    const total = s.getRow(13);
    expect(total.getCell(1).value).toBe('Total Receivables');
    expect(total.getCell(3).value).toBe(6606984.5);
    expect(total.getCell(3).border?.top?.style).toBe('medium');
  });
});

describe('links', () => {
  it('makes 12-character keys and the plain page link', () => {
    const k = newPublicKey();
    expect(isPublicKeyShape(k)).toBe(true);
    // Phase 8: the key link is retired; every partner signs in at the plain address.
    expect(publicPageUrl('https://vcfosuite.com/', { publicKey: 'abcdefghijkl', requireKey: true }, 'yash')).toBe('https://vcfosuite.com/receivables');
    expect(publicPageUrl('https://vcfosuite.com', { publicKey: 'abcdefghijkl', requireKey: false })).toBe('https://vcfosuite.com/receivables');
  });

  it('makes free partner slugs', () => {
    expect(partnerSlug('Sandeep Sharma', [])).toBe('sandeep');
    expect(partnerSlug('Sandeep Rao', ['sandeep'])).toBe('sandeep-2');
  });
});

describe('receivablesWorkbookName (GL-08)', () => {
  it('follows the standard name, with the IST day it was made', () => {
    expect(receivablesWorkbookName('duravant india private limited', '2026-11-11')).toBe('Receivables_Duravant-India-Private-Limited_11-11-2026.xlsx');
    expect(receivablesWorkbookName('Duravant', '2026-11-11', 'Overdue view')).toBe('Receivables-Overdue-view_Duravant_11-11-2026.xlsx');
  });
});
