// @vitest-environment node
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { INVOICE_COLUMNS, invoiceRows } from '../samples';
import { COLOR } from '../tokens';
import { addDataRow, addHeaderRow, addTitleBlock, addTotalRow, applyPrintSetup, autoWidth, buildListWorkbook, moneyFormat, paiseColumns, styleStatusCell } from './index';

const argbOf = (hex: string) => `FF${hex.replace('#', '')}`;
const fillOf = (c: ExcelJS.Cell) => (c.fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb;

function sheet() {
  const wb = new ExcelJS.Workbook();
  return wb.addWorksheet('S');
}

describe('doc-kit xlsx helpers', () => {
  it('writes the title block: logo, navy 16pt title, muted details', () => {
    const ws = sheet();
    const next = addTitleBlock(ws, { title: 'Receivables', client: 'Acme', period: 'Nov 2026', preparedOn: '10-Dec-2026' });
    expect(next).toBe(5);
    expect(ws.getCell('A2').value).toBe('Receivables');
    expect(ws.getCell('A2').font).toMatchObject({ size: 16, bold: true, color: { argb: argbOf(COLOR.navy) } });
    expect(ws.getCell('A3').value).toBe('Acme   ·   Nov 2026   ·   Prepared on 10-Dec-2026');
    expect(ws.getImages()).toHaveLength(1);
  });

  it('leaves the logo out when asked', () => {
    const ws = sheet();
    addTitleBlock(ws, { title: 'T', logo: false });
    expect(ws.getImages()).toHaveLength(0);
  });

  it('writes an orange head row with filter and frozen panes', () => {
    const ws = sheet();
    addHeaderRow(ws, 5, INVOICE_COLUMNS);
    const c = ws.getCell('A5');
    expect(c.value).toBe('Client');
    expect(fillOf(c)).toBe(argbOf(COLOR.orange));
    expect(c.font).toMatchObject({ bold: true, color: { argb: argbOf(COLOR.white) } });
    expect(ws.getCell('D5').alignment?.horizontal).toBe('right');
    expect(ws.autoFilter).toMatchObject({ from: { row: 5, column: 1 }, to: { row: 5, column: 5 } });
    expect(ws.views[0]).toMatchObject({ state: 'frozen', ySplit: 5, showGridLines: false });
  });

  it('formats money with lakh grouping, red negatives and dates as dd-mmm-yyyy', () => {
    const ws = sheet();
    addDataRow(ws, 6, INVOICE_COLUMNS, { client: 'A', due: '2026-11-05', amount: 4526384, status: 'Overdue' });
    addDataRow(ws, 7, INVOICE_COLUMNS, { client: 'B', due: new Date(Date.UTC(2026, 0, 9)), amount: -37280 });
    expect(ws.getCell('D6').numFmt).toBe('"₹"##\\,##\\,##0;[Red]"−""₹"##\\,##\\,##0');
    expect(ws.getCell('D7').numFmt).toContain('[Red]');
    expect(ws.getCell('D7').font).toMatchObject({ color: { argb: argbOf(COLOR.danger) } });
    expect(ws.getCell('C6').numFmt).toBe('dd-mmm-yyyy');
    expect((ws.getCell('C6').value as Date).toISOString().slice(0, 10)).toBe('2026-11-05');
  });

  it('chooses the money format by size and shows paise only when asked', () => {
    expect(moneyFormat(500)).toBe('"₹"#,##0;[Red]"−""₹"#,##0');
    expect(moneyFormat(12345678)).toContain('##\\,##\\,##\\,##0');
    expect(moneyFormat(500.5, true)).toContain('.00');
  });

  it('finds the money columns that need paise', () => {
    expect([...paiseColumns(INVOICE_COLUMNS, [{ amount: 10 }])]).toEqual([]);
    expect([...paiseColumns(INVOICE_COLUMNS, [{ amount: 10.5 }])]).toEqual(['amount']);
  });

  it('shades alternate rows and colours status cells from the shared map', () => {
    const ws = sheet();
    addDataRow(ws, 6, INVOICE_COLUMNS, { client: 'A', status: 'Overdue' }, { zebra: true });
    expect(fillOf(ws.getCell('A6'))).toBe(argbOf(COLOR.rowAlt));
    expect(ws.getCell('E6').font).toMatchObject({ bold: true, color: { argb: argbOf(COLOR.danger) } });
    expect(fillOf(ws.getCell('E6'))).toBe(argbOf(COLOR.dangerSoft));
    styleStatusCell(ws.getCell('E7'), 'Received');
    expect(ws.getCell('E7').font).toMatchObject({ color: { argb: argbOf(COLOR.positive) } });
  });

  it('writes a bold total row under a navy rule', () => {
    const ws = sheet();
    addTotalRow(ws, 9, INVOICE_COLUMNS, { client: 'Total', amount: 100 });
    expect(ws.getCell('A9').font).toMatchObject({ bold: true });
    expect(ws.getCell('D9').border?.top).toMatchObject({ style: 'medium', color: { argb: argbOf(COLOR.navy) } });
  });

  it('sets widths from content and the print setup', () => {
    const ws = sheet();
    addHeaderRow(ws, 5, INVOICE_COLUMNS);
    addDataRow(ws, 6, INVOICE_COLUMNS, { client: 'A very long client name indeed, longer than most', amount: 1 });
    autoWidth(ws, INVOICE_COLUMNS, { fromRow: 5 });
    expect(ws.getColumn(1).width).toBeGreaterThan(40);
    expect(ws.getColumn(3).width).toBe(13);
    applyPrintSetup(ws, { headerRow: 5 });
    expect(ws.pageSetup).toMatchObject({ orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '5:5' });
    expect(ws.headerFooter.oddFooter).toBe('&L&8Prepared with VCFO Suite by SBC&R&8Page &P of &N');
  });
});

describe('buildListWorkbook', () => {
  it('builds a branded workbook with a sheet per list', async () => {
    const rows = invoiceRows(20);
    const buf = await buildListWorkbook({
      title: 'Receivables',
      client: 'Acme',
      period: 'Nov 2026',
      sheets: [
        { name: 'Open invoices', columns: INVOICE_COLUMNS, rows, totals: { amount: 1000 } },
        { name: 'Open invoices', columns: INVOICE_COLUMNS, rows: [] },
        { name: 'Bad/name:with*chars?that is far too long for excel', columns: INVOICE_COLUMNS, rows: [] },
      ],
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ExcelJS.Buffer);
    const names = wb.worksheets.map((w) => w.name);
    expect(names.slice(0, 2)).toEqual(['Open invoices', 'Open invoices 2']);
    expect(names[2].length).toBeLessThanOrEqual(31);
    expect(names[2]).toMatch(/^Bad name with chars/);
    const ws = wb.getWorksheet('Open invoices')!;
    expect(ws.getCell('A2').value).toBe('Receivables');
    expect(ws.getCell('A5').value).toBe('Client');
    expect(ws.getCell('A6').value).toBe(rows[0].client);
    expect(ws.getCell('A26').value).toBe('Total');
    expect(ws.getCell('D26').value).toBe(1000);
    expect(ws.getCell('D26').font).toMatchObject({ bold: true });
    expect(ws.pageSetup.printTitlesRow).toBe('5:5');
    expect(ws.autoFilter).toBeTruthy();
  });

  it('builds an empty list without failing', async () => {
    const buf = await buildListWorkbook({ title: 'Empty', sheets: [{ name: 'None', columns: INVOICE_COLUMNS, rows: [] }] });
    expect(buf.length).toBeGreaterThan(1000);
  });
});
