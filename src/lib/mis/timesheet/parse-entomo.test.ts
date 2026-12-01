import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { monthOfSheetName, parseEntomoTimesheet } from './parse-entomo';

type Cell = string | number | null;

/** Sample people and numbers only; the real export holds salaries and is never committed. */
async function workbook(sheets: Array<{ name: string; rows: Cell[][] }>) {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name);
    for (const r of s.rows) ws.addRow(r);
  }
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

// April: the hand-made layout, with Employee ID, Service Line, Sub-Line, Cost Per Hour and the cost block.
const april: Cell[][] = [
  ['Employee ID', 'Employees Name ', 'Service Line', 'Sub-Line', 'Gross Earnings ', 'Timesheet Hours ', 'Cost Per Hour ', 'Client A', 'Client B', 'Internal Co', null, 'Client A', 'Client B', 'Internal Co'],
  ['000101', 'Asha  Rao', 'TA', 'HR', 100000, 160, 625, 80, 60, 20, null, 50000, 37500, 12500],
  ['Not found', 'New Joiner', '#N/A', '#N/A', 20000, 152, 131.6, 0, 0, 152, null, 0, 0, 20000],
  ['000102', 'Ravi Kumar', 'BSS', 'BSS', null, 100, null, 0, 0, 0, null, 0, 0, 0],
];

// May: straight from entomo, no hand-made columns, different client columns.
const may: Cell[][] = [
  ['Employees Name ', 'Gross Earnings ', 'Timesheet Hours ', 'Cost Per Hour ', 'Client A', 'Client C', 'Prospects'],
  ['Asha Rao', 100000, 152, 657.9, 100, 40, 12],
  ['Total', 100000, 152, null, 100, 40, 12],
];

describe('parseEntomoTimesheet', () => {
  it('reads the fixed columns and the client columns, and ignores the hand-made ones', async () => {
    const out = await parseEntomoTimesheet(await workbook([{ name: "APR'26", rows: april }]));
    expect(out.sheetName).toBe("APR'26");
    expect(out.month).toBe('2026-04');
    expect(out.columns).toEqual(['Client A', 'Client B', 'Internal Co']);
    expect(out.rows[0]).toEqual({
      sourceRow: 2,
      rawCode: '000101',
      rawName: 'Asha Rao',
      gross: 100000,
      timesheetHours: 160,
      hours: { 'Client A': 80, 'Client B': 60, 'Internal Co': 20 },
    });
  });

  it('treats "Not found" and #N/A as no code, and a blank gross as null', async () => {
    const out = await parseEntomoTimesheet(await workbook([{ name: "APR'26", rows: april }]));
    expect(out.rows[1]).toMatchObject({ rawCode: null, rawName: 'New Joiner', hours: { 'Internal Co': 152 } });
    expect(out.rows[2]).toMatchObject({ rawCode: '000102', gross: null, hours: {} });
  });

  it('reads a month without an Employee ID column and skips the Total row', async () => {
    const out = await parseEntomoTimesheet(await workbook([{ name: "MAY'26", rows: may }]));
    expect(out.columns).toEqual(['Client A', 'Client C', 'Prospects']);
    expect(out.rows).toHaveLength(1);
    expect(out.rows[0]).toMatchObject({ rawCode: null, rawName: 'Asha Rao', gross: 100000, timesheetHours: 152 });
  });

  it('picks the sheet by month or name, defaults to the latest month, and skips other sheets', async () => {
    const bytes = await workbook([
      { name: "APR'26", rows: april },
      { name: 'Sevice Line Alloc', rows: [['Employee ID', 'Employee Name', 'Department', 'Revised Category']] },
      { name: "MAY'26", rows: may },
    ]);
    const latest = await parseEntomoTimesheet(bytes);
    expect(latest.sheetName).toBe("MAY'26");
    expect(latest.sheets).toEqual([
      { name: "APR'26", month: '2026-04' },
      { name: "MAY'26", month: '2026-05' },
    ]);
    expect((await parseEntomoTimesheet(bytes, { month: '2026-04' })).sheetName).toBe("APR'26");
    expect((await parseEntomoTimesheet(bytes, { sheet: "may'26" })).sheetName).toBe("MAY'26");
    await expect(parseEntomoTimesheet(bytes, { month: '2026-09' })).rejects.toMatchObject({ code: 'sheet_not_found' });
  });

  it('finds the heading row below a title block', async () => {
    const out = await parseEntomoTimesheet(await workbook([{ name: 'Report', rows: [['Timesheet Comprehensive'], ['Period: Apr 2026'], ...may] }]));
    expect(out.rows[0].rawName).toBe('Asha Rao');
    expect(out.month).toBeNull();
  });

  it('refuses a non-xlsx file and a workbook with no timesheet', async () => {
    await expect(parseEntomoTimesheet(new TextEncoder().encode('a,b'))).rejects.toMatchObject({ code: 'not_xlsx' });
    await expect(parseEntomoTimesheet(await workbook([{ name: 'Sheet1', rows: [['Hello']] }]))).rejects.toMatchObject({ code: 'no_timesheet' });
  });
});

describe('monthOfSheetName', () => {
  it('reads the usual sheet names', () => {
    expect(monthOfSheetName("APR'26")).toBe('2026-04');
    expect(monthOfSheetName('Aug 26')).toBe('2026-08');
    expect(monthOfSheetName('December-2026')).toBe('2026-12');
    expect(monthOfSheetName('Sevice Line Alloc')).toBeNull();
  });
});
