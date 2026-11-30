import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import type { MisSnapshot, SalarySplit } from './model';
import { misPackWorkbook, salariesWorkbook } from './xlsx';

const snap = {
  month: '2026-04',
  serviceLines: [{ id: 'ta', code: 'TA', name: 'TA', kind: 'line', sort: 0 }],
  statement: {
    revenue: 1000, direct: 600, grossContribution: 400, directOverheads: 50, corporateOverheads: 100, unallocatedOverheads: 100, ebitda: 250, ebitdaPct: 0.25,
    otherIncome: 0, depreciation: 10, interest: 5, pbt: 235, tax: 0, pat: 235, cashClosing: 9000,
    heads: [{ headId: 'h1', name: 'TA Service Revenue', type: 'revenue', serviceLineId: 'ta', amount: 1000 }],
    lines: [{ serviceLineId: 'ta', name: 'TA', revenue: 1000, direct: 600, directOverheads: 50, allocatedOverheads: 0, ebitda: 350, ebitdaPct: 0.35 }],
  },
  salary: { customers: [{ customer: 'Client A', kind: 'customer', hours: 6, cost: 3600, byLine: {} }] },
  checks: [{ code: 'tb_tallies', label: 'Trial balance tallies', status: 'ok' }],
  notes: [{ category: 'margin', flag: 'needs_decision', text: 'Reprice.' }],
} as unknown as MisSnapshot;

async function read(bytes: Uint8Array) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  return wb;
}
const values = (ws: ExcelJS.Worksheet, row: number) => (ws.getRow(row).values as unknown[]).slice(1);

describe('MIS pack', () => {
  it('has the summary, P&L, service lines with unallocated OH and total, customers, checks and notes', async () => {
    const wb = await read(await misPackWorkbook(snap));
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Summary', 'P&L by head', 'Service lines', 'Customers', 'Checks', 'CFO notes']);
    const summary = wb.getWorksheet('Summary')!;
    expect(values(summary, 1)).toEqual(['Figure', 'Apr-26 (₹)']);
    expect(values(summary, 7)).toEqual(['EBITDA', 250]);
    expect(values(summary, 8)).toEqual(['EBITDA %', 25]);
    const lines = wb.getWorksheet('Service lines')!;
    expect(values(lines, 3)).toEqual(['Corporate OH (not allocated)', '', '', '', 100, -100, '']);
    expect(values(lines, 4)).toEqual(['Total', 1000, 600, 50, 100, 250, 25]);
    expect(values(wb.getWorksheet('CFO notes')!, 2)).toEqual(['margin', 'needs decision', 'Reprice.']);
  });
});

describe('salaries sheet', () => {
  it('is one row per person: an hours block, then a cost block, then what is on no client', async () => {
    const splits: SalarySplit[] = [
      { employeeId: 'e1', name: 'Person One', serviceLineId: 'ta', gross: 6000, timesheetHours: 10, bookedHours: 10, costPerHour: 600, cost: { 'Client A': 3600, Internal: 2400 }, unallocated: 0, flags: [] },
      { employeeId: 'e2', name: 'Person Two', serviceLineId: null, gross: 5000, timesheetHours: 0, bookedHours: 0, costPerHour: null, cost: {}, unallocated: 5000, flags: ['hours_mismatch'] },
    ];
    const ws = (await read(await salariesWorkbook(splits, (id) => (id === 'ta' ? 'TA' : '–'), '2026-04'))).worksheets[0];
    expect(ws.name).toBe('Salaries Apr-26');
    expect(values(ws, 1)).toEqual(['Employee', 'Service line', 'Gross (₹)', 'Timesheet hours', '₹ per hour', 'Client A (h)', 'Internal (h)', 'Client A (₹)', 'Internal (₹)', 'Not on a client (₹)', 'Flags']);
    expect(values(ws, 2)).toEqual(['Person One', 'TA', 6000, 10, 600, 6, 4, 3600, 2400, '', '']);
    expect(values(ws, 3)).toEqual(['Person Two', '–', 5000, 0, '', '', '', '', '', 5000, 'hours_mismatch']);
  });
});
