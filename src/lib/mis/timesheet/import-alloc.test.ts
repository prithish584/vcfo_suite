import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { parseServiceLineAlloc, splitCategory } from './import-alloc';

async function workbook(sheets: Array<{ name: string; rows: Array<Array<string | number | null>> }>) {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name);
    for (const r of s.rows) ws.addRow(r);
  }
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

describe('parseServiceLineAlloc', () => {
  it('reads the master rows, tidying spaces, and skips the timesheet sheets', async () => {
    const bytes = await workbook([
      { name: "APR'26", rows: [['Employee ID', 'Employees Name ', 'Service Line', 'Gross Earnings ', 'Timesheet Hours ']] },
      {
        name: 'Sevice Line Alloc',
        rows: [
          ['Employee ID', 'Employee Name', 'Department', 'Revised Category'],
          ['000101', 'Asha  Rao', 'HR', 'TA'],
          ['000102', 'Ravi Kumar', 'Operations', 'BSS -  IT and Admin'],
          ['000103', 'No Category', 'HR', '#N/A'],
          [null, null, null, null],
        ],
      },
    ]);
    expect(await parseServiceLineAlloc(bytes)).toEqual([
      { code: '000101', name: 'Asha Rao', department: 'HR', category: 'TA', sourceRow: 2 },
      { code: '000102', name: 'Ravi Kumar', department: 'Operations', category: 'BSS - IT and Admin', sourceRow: 3 },
    ]);
  });

  it('refuses a workbook without the master sheet', async () => {
    await expect(parseServiceLineAlloc(await workbook([{ name: 'S', rows: [['Hello']] }]))).rejects.toMatchObject({ code: 'no_alloc_sheet' });
    await expect(parseServiceLineAlloc(new TextEncoder().encode('x'))).rejects.toMatchObject({ code: 'not_xlsx' });
  });
});

describe('splitCategory', () => {
  it('splits a line and its sub-line', () => {
    expect(splitCategory('BSS -  HR Ops')).toEqual({ line: 'BSS', subLine: 'HR Ops' });
    expect(splitCategory('TA')).toEqual({ line: 'TA', subLine: null });
    expect(splitCategory('Client management')).toEqual({ line: 'Client management', subLine: null });
  });
});
