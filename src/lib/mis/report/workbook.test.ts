import ExcelJS from 'exceljs';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { MisSnapshot, SalarySplit } from '../model';
import { misReportWorkbook, reportFileName } from './workbook';

const snap = (over: Partial<MisSnapshot> = {}) =>
  ({
    orgName: 'Acme Advisory',
    month: '2026-11',
    periodText: '1-Nov-26 to 30-Nov-26',
    currency: 'INR',
    serviceLines: [],
    statement: {
      revenue: 4500000, direct: 1300000, directOverheads: 0, corporateOverheads: 600000, unallocatedOverheads: 0, ebitda: 2600000, ebitdaPct: 0.578,
      otherIncome: 40000, depreciation: 40000, interest: 20000, pbt: 2580000, tax: 650000, pat: 1930000, cashClosing: 19000000, heads: [], unmapped: [],
      lines: [
        { serviceLineId: 'ta', code: 'TA', name: 'Talent Acquisition', revenue: 2500000, direct: 700000, directOverheads: 0, allocatedOverheads: 300000, ebitda: 1500000, ebitdaPct: 0.6 },
        { serviceLineId: 'adv', code: 'ADV', name: 'Advisory', revenue: 2000000, direct: 600000, directOverheads: 0, allocatedOverheads: 300000, ebitda: 1100000, ebitdaPct: 0.55 },
      ],
    },
    kpis: { revenue: 4500000, ebitda: 2600000, ebitdaPct: 0.578, pat: 1930000, cashClosing: 19000000, previous: { revenue: 4000000, ebitda: 2600000, ebitdaPct: 0.65, pat: 2000000, cashClosing: 19000000 } },
    salary: { employees: 3, gross: 900000, hours: 500, billableHours: 400, unallocated: 0, byLine: {}, customers: [
      { customer: 'Client One', kind: 'customer', hours: 200, cost: 300000, byLine: {} },
      { customer: 'Internal', kind: 'internal', hours: 100, cost: 100000, byLine: {} },
    ] },
    checks: [],
    notes: [
      { category: 'cash', flag: 'info', text: 'Cash is steady.' },
      { category: 'margin', flag: 'needs_decision', text: 'Reprice Advisory.' },
    ],
    ...over,
  }) as unknown as MisSnapshot;

async function open(bytes: Uint8Array) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  return wb;
}

describe('misReportWorkbook', () => {
  it('is one MIS sheet with the title, KPI tiles against last month, the decision box, tables and notes', async () => {
    const wb = await open(await misReportWorkbook(snap()));
    expect(wb.worksheets.map((w) => [w.name, w.state])).toEqual([['MIS', 'visible']]);
    expect(wb.getWorksheet('MIS')!.getColumn(15).hidden).toBe(true);
    const ws = wb.getWorksheet('MIS')!;
    expect(ws.getCell('A1').value).toBe('ACME ADVISORY · MIS · NOV 2026');
    expect(ws.getCell('A5').value).toBe('₹45.0 L');
    expect(ws.getCell('A6').value).toBe('▲ 13% vs Oct-26');
    expect(ws.getCell('E6').value).toBe('▼ 7.2 pts vs Oct-26');
    expect(ws.getCell('C6').value).toBe('Same as last month');
    expect(ws.getCell('K4').value).toBe('1 decision needed');
    expect(ws.getCell('K5').value).toBe('Reprice Advisory.');
    expect(ws.getCell('A21').value).toBe('Talent Acquisition');
    expect(ws.getCell('C21').value).toBe(25);
    expect(ws.getCell('F21').value).toBe(0.6);
    expect(ws.getCell('A23').value).toBe('Total');
    expect(ws.getCell('H21').value).toBe('Client One');
    expect(ws.getCell('H22').value).toBeNull();
    // Decisions first in the notes.
    const notes = [26, 27].map((r) => ws.getCell(r, 3).value);
    expect(notes).toEqual(['Reprice Advisory.', 'Cash is steady.']);
  });

  it('carries two native charts and two in-cell bars, and never a salary sheet by default', async () => {
    const bytes = await misReportWorkbook(snap());
    const files = unzipSync(bytes);
    expect(Object.keys(files).filter((f) => /^xl\/charts\/chart\d+\.xml$/.test(f))).toHaveLength(2);
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(sheet.match(/<dataBar/g)?.length).toBeGreaterThanOrEqual(2);
    expect(strFromU8(files['xl/charts/chart1.xml'])).toContain('&apos;MIS&apos;!$P$2:$P$9');
    expect(strFromU8(files['xl/charts/chart1.xml'])).toContain('<c:plotVisOnly val="0"/>');
    expect((await open(bytes)).getWorksheet('Salary detail')).toBeUndefined();
  });

  it('adds Salary detail only when given the split, and handles a quiet month', async () => {
    const splits: SalarySplit[] = [{ employeeId: 'e1', name: 'Person One', serviceLineId: 'ta', gross: 6000, timesheetHours: 10, bookedHours: 10, costPerHour: 600, cost: { 'Client One': 6000 }, unallocated: 0, flags: [] }];
    const wb = await open(await misReportWorkbook(snap(), { splits, lineName: () => 'Talent Acquisition' }));
    expect(wb.getWorksheet('Salary detail')!.getCell('A2').value).toBe('Person One');
    const quiet = await open(await misReportWorkbook(snap({ notes: [], salary: null, kpis: { ...snap().kpis, previous: null } } as Partial<MisSnapshot>)));
    const ws = quiet.getWorksheet('MIS')!;
    expect(ws.getCell('K4').value).toBe('No decisions needed');
    expect(ws.getCell('A6').value).toBe('No earlier month');
  });

  it('names the file after the firm and month', () => {
    expect(reportFileName(snap())).toBe('MIS Report Acme Advisory Nov-26.xlsx');
  });
});
