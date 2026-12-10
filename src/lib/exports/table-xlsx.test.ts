// @vitest-environment node
import ExcelJS from 'exceljs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COLOR } from '@/lib/doc-kit';
import { columnKind, tablesWorkbook, toListSheet } from './table-xlsx';

const argb = (hex: string) => `FF${hex.replace('#', '')}`;
const fillOf = (c: ExcelJS.Cell) => (c.fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb;

async function load(bytes: Uint8Array) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  return wb;
}

describe('tablesWorkbook', () => {
  const table = {
    sheet: 'Compliance calendar',
    columns: ['Due date', 'Filing', 'Client', 'Status'],
    rows: [
      ['2026-11-20', 'GSTR-3B', 'Ember Technologies Private Limited', 'Overdue'],
      ['2026-11-30', 'TDS return', 'Ember Technologies Private Limited', 'Filed'],
    ],
  };

  it('writes the title block, orange head, and keeps columns and rows in order', async () => {
    const wb = await load(await tablesWorkbook([table], { title: 'Compliance calendar', client: 'Ember Technologies Private Limited' }));
    const ws = wb.getWorksheet('Compliance calendar')!;
    expect(ws.getCell('A2').value).toBe('Compliance calendar');
    expect(String(ws.getCell('A3').value)).toMatch(/^Ember Technologies Private Limited {3}·.*Prepared on \d{2}-[A-Z][a-z]{2}-\d{4}$/);
    expect([1, 2, 3, 4].map((c) => ws.getCell(5, c).value)).toEqual(table.columns);
    expect(fillOf(ws.getCell('A5'))).toBe(argb(COLOR.orange));
    expect(ws.getCell('B6').value).toBe('GSTR-3B');
    expect(ws.getCell('B7').value).toBe('TDS return');
    expect(ws.pageSetup.orientation).toBe('landscape');
    expect(ws.pageSetup.fitToWidth).toBe(1);
  });

  it('writes ISO dates as real dates and colours statuses', async () => {
    const ws = (await load(await tablesWorkbook([table]))).getWorksheet('Compliance calendar')!;
    expect(ws.getCell('A6').numFmt).toBe('dd-mmm-yyyy');
    expect((ws.getCell('A6').value as Date).toISOString().slice(0, 10)).toBe('2026-11-20');
    expect(fillOf(ws.getCell('D6'))).toBe(argb(COLOR.dangerSoft));
    expect(fillOf(ws.getCell('D7'))).toBe(argb(COLOR.positiveSoft));
  });

  it('uses the sheet name as the title when none is given and keeps sheet names unique', async () => {
    const wb = await load(await tablesWorkbook([{ ...table, sheet: 'A/B' }, { ...table, sheet: 'A B' }]));
    expect(wb.worksheets.map((w) => w.name)).toEqual(['A B', 'A B 2']);
    expect(wb.worksheets[0]!.getCell('A2').value).toBe('A/B');
  });
});

describe('columnKind', () => {
  it('honours an explicit kind', () => {
    expect(columnKind('Anything', ['x'], 'date')).toBe('date');
  });
  it('reads status headings and ISO date columns', () => {
    expect(columnKind('Status', ['Done'])).toBe('status');
    expect(columnKind('Next due', ['2026-11-20', '2026-12-01'])).toBe('date');
    expect(columnKind('Next due', ['2026-11-20', '11 Nov 2026'])).toBe('text');
  });
  it('reads numbers and money', () => {
    expect(columnKind('Amount', [100, 2500.5])).toBe('money');
    expect(columnKind('Days', [3, 4])).toBe('number');
    expect(columnKind('Days', [3, 'x'])).toBe('text');
  });
  it('keeps columns with the same heading apart', () => {
    const { columns, rows } = toListSheet({ sheet: 'S', columns: ['Note', 'Note'], rows: [['a', 'b']] });
    expect(columns.map((c) => c.key)).toEqual(['c0', 'c1']);
    expect(rows[0]).toEqual({ c0: 'a', c1: 'b' });
  });
});

describe('tablesWorkbook without a title block', () => {
  it('puts the orange head at row 1 and the first row at row 2', async () => {
    const t = { sheet: 'Salaries', columns: ['Employee', 'Gross (₹)'], rows: [['A', 52000.5], ['B', 40000]] };
    const ws = (await load(await tablesWorkbook([t], { titleBlock: false }))).getWorksheet('Salaries')!;
    expect(ws.getCell('A1').value).toBe('Employee');
    expect(fillOf(ws.getCell('A1'))).toBe(argb(COLOR.orange));
    expect(ws.getCell('B2').value).toBe(52000.5);
    expect(ws.getCell('B3').value).toBe(40000);
  });
});

describe('tablesWorkbook Prepared on date', () => {
  afterEach(() => vi.useRealTimers());
  it('uses the India day when the server clock is 20:00 UTC', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-09T20:00:00Z'));
    const wb = await load(await tablesWorkbook([{ sheet: 'S', columns: ['A'], rows: [['x']] }], { title: 'T', client: 'C' }));
    expect(String(wb.getWorksheet('S')!.getCell('A3').value)).toContain('Prepared on 10-Dec-2026');
  });
});
