import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { buildStatement } from './statement';
import { statementWorkbook } from './statement-xlsx';

describe('statementWorkbook', () => {
  it('writes the summary, the lines and the receipts', async () => {
    const st = buildStatement(
      [
        { id: 'a', clientName: 'Duravant', invoiceNo: 'SC/1', invoiceMonth: '2026-08-01', dueDate: '2026-08-20', amountInr: 500, status: 'open', paidOn: null, paidAmount: null, partPaid: 0 },
        { id: 'b', clientName: 'Duravant', invoiceNo: 'SC/2', invoiceMonth: '2026-09-01', dueDate: '2026-09-20', amountInr: 300, status: 'received', paidOn: '2026-09-15', paidAmount: 290, partPaid: 0 },
      ],
      { client: 'Duravant', from: '2026-09-01', to: '2026-09-30' },
    );
    const bytes = await statementWorkbook(st, 'Demo Summit');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
    const ws = wb.getWorksheet('Statement')!;
    expect(String(ws.getCell('A2').value)).toBe('Statement of account');
    expect(String(ws.getCell('A3').value)).toContain('Duravant   ·   Demo Summit   ·   01-Sep-2026 to 30-Sep-2026');
    const values = ws.getSheetValues().flat().map(String);
    expect(values).toContain('Closing balance on 30-Sep-2026');
    expect(values).toContain('Duravant (brought forward)');
    const rc = wb.getWorksheet('Receipts')!;
    expect(rc.rowCount).toBe(6);
    expect(rc.getRow(5).getCell(1).value).toBe('Received on');
    expect(rc.getRow(6).getCell(5).value).toBe(290);
    expect(rc.getRow(6).getCell(4).numFmt).toContain('₹');
    const fill = (c: ExcelJS.Cell) => (c.fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb;
    expect(fill(ws.getCell('A5'))).toBe('FFEC6A1F');
  });
});
