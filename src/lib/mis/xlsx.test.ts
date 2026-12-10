import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import type { SalarySplit } from './model';
import { salariesWorkbook } from './xlsx';

async function read(bytes: Uint8Array) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  return wb;
}
/** The row's cells, an empty cell as '' (the kit leaves empty cells unwritten). */
const values = (ws: ExcelJS.Worksheet, row: number) => Array.from({ length: ws.columnCount }, (_, i) => ws.getRow(row).getCell(i + 1).value ?? '');

describe('salaries sheet', () => {
  it('is one row per person: an hours block, then a cost block, then what is on no client, with FTE or Consultant after the name', async () => {
    const splits: SalarySplit[] = [
      {
        rowId: 'r1',
        kind: 'fte',
        edited: false,
        employeeId: 'e1',
        name: 'Person One',
        serviceLineId: 'ta',
        gross: 6000,
        timesheetHours: 10,
        bookedHours: 10,
        costPerHour: 600,
        cost: { 'Client A': 3600, Internal: 2400 },
        unallocated: 0,
        flags: [],
      },
      {
        rowId: null,
        kind: 'consultant',
        edited: false,
        employeeId: 'e2',
        name: 'Person Two',
        serviceLineId: null,
        gross: 5000,
        timesheetHours: 0,
        bookedHours: 0,
        costPerHour: null,
        cost: {},
        unallocated: 5000,
        flags: ['hours_mismatch'],
      },
    ];
    const ws = (await read(await salariesWorkbook(splits, (id) => (id === 'ta' ? 'TA' : '–'), '2026-04'))).worksheets[0];
    expect(ws.name).toBe('Salaries Apr-26');
    expect(values(ws, 1)).toEqual([
      'Employee',
      'Type',
      'Service line',
      'Gross (₹)',
      'Timesheet hours',
      '₹ per hour',
      'Client A (h)',
      'Internal (h)',
      'Client A (₹)',
      'Internal (₹)',
      'Not on a client (₹)',
      'Flags',
    ]);
    expect(values(ws, 2)).toEqual(['Person One', 'FTE', 'TA', 6000, 10, 600, 6, 4, 3600, 2400, '', '']);
    expect(values(ws, 3)).toEqual(['Person Two', 'Consultant', '–', 5000, 0, '', '', '', '', '', 5000, 'hours_mismatch']);
  });
});
