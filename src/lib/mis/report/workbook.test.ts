import ExcelJS from 'exceljs';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { ClientRevenue, MisSnapshot, SalarySplit } from '../model';
import type { MisViews } from '../views';
import { misReportWorkbook, moneyFormat, reportFileName } from './workbook';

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
    previousPnl: { revenue: 4000000, direct: 1200000, overheads: 600000, ebitda: 2200000, otherIncome: 10000, depInt: 50000, tax: 500000, pat: 1660000 },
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

/** Seven clients with revenue from a Tally sales file, more than the chart's top list. */
const withSales: ClientRevenue = {
  source: 'tally',
  revenue: 4500000,
  rows: Array.from({ length: 7 }, (_, i) => ({ customer: `Client ${i + 1}`, revenue: 900000 - i * 100000 + 0.37, hours: 100 - i * 5.5, cost: 300000 - i * 20000, margin: 600000 - i * 80000 + 0.37 })),
};

async function open(bytes: Uint8Array) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  return wb;
}

/** The first row whose cell in `col` holds exactly `text`. */
function rowOf(ws: ExcelJS.Worksheet, col: number, text: string): number {
  for (let r = 1; r <= ws.rowCount; r++) if (ws.getCell(r, col).value === text) return r;
  throw new Error(`No row with ${text}`);
}

/** The chart parts in the order they were placed, as `c:lineChart`, `c:barChart` or `c:doughnutChart`. */
function chartKinds(bytes: Uint8Array): string[] {
  const files = unzipSync(bytes);
  return Object.keys(files)
    .filter((f) => /^xl\/charts\/chart\d+\.xml$/.test(f))
    .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)![1]) - Number(/(\d+)\.xml$/.exec(b)![1]))
    .map((f) => /<c:(lineChart|barChart|doughnutChart)>/.exec(strFromU8(files[f]))![1]);
}

describe('misReportWorkbook', () => {
  it('is the MIS sheet (title band, KPI tiles, decision box, three sections, notes) and one sheet per section', async () => {
    const wb = await open(await misReportWorkbook(snap({ clients: withSales }), { version: 'Version 3 · published 1 Dec 2026' }));
    expect(wb.worksheets.map((w) => [w.name, w.state])).toEqual([
      ['MIS', 'visible'],
      ['Organisation', 'visible'],
      ['Clients', 'visible'],
      ['Service lines', 'visible'],
    ]);
    const ws = wb.getWorksheet('MIS')!;
    for (let c = 17; c <= 25; c++) expect(ws.getColumn(c).hidden).toBe(true);
    expect(ws.getCell('A1').value).toBe('Acme Advisory');
    expect(ws.getCell('A2').value).toBe('MIS · November 2026');
    expect(ws.getCell('I1').value).toBe('Version 3 · published 1 Dec 2026');
    expect(ws.getCell('A5').value).toBe(4500000);
    expect(ws.getCell('A5').numFmt).toContain('"₹"');
    expect(ws.getCell('A6').value).toBe('▲ ₹5,00,000 (12.50%) vs Oct-26');
    expect(ws.getCell('C6').value).toBe('Same as last month');
    expect(ws.getCell('E5').value).toBe(0.578);
    expect(ws.getCell('E6').value).toBe('▼ 7.20 pts vs Oct-26');
    expect(ws.getCell('J4').value).toBe('1 decision needed');
    expect(ws.getCell('J5').value).toBe('Reprice Advisory.');

    // The three sections, in order, each naming its view.
    const org = rowOf(ws, 1, 'Organisation level');
    const clients = rowOf(ws, 1, 'Client level');
    const lines = rowOf(ws, 1, 'Service line level');
    expect(org).toBeLessThan(clients);
    expect(clients).toBeLessThan(lines);
    expect(ws.getCell(org, 9).value).toBe('Chart view: P&L Composition');
    expect(ws.getCell(clients, 9).value).toBe('Chart view: Cost by Client');
    expect(ws.getCell(lines, 9).value).toBe('Chart view: Revenue by Service Line');

    // Organisation P&L: this month and YTD (a dash: this snapshot has no YTD).
    const head = rowOf(ws, 9, 'Particulars');
    expect([10, 11].map((c) => ws.getCell(head, c).value)).toEqual(['Nov-26', 'YTD']);
    const pat = rowOf(ws, 9, 'PAT');
    expect(ws.getCell(pat, 10).value).toBe(1930000);
    expect(ws.getCell(pat, 11).value).toBe('–');

    // Service lines, with the statement's total.
    const ta = rowOf(ws, 9, 'Talent Acquisition');
    expect([10, 11, 12].map((c) => ws.getCell(ta, c).value)).toEqual([2500000, 1500000, 0.6]);
    expect(ws.getCell(ta + 2, 9).value).toBe('Total');
    expect(ws.getCell(ta + 2, 10).value).toBe(4500000);

    // Each section sheet holds the tables of all four views.
    const sheet = wb.getWorksheet('Clients')!;
    for (const t of ['Cost by Client · Client cost analysis', 'Revenue by Client · Client revenue analysis', 'EBITDA by Client · Client EBITDA analysis', 'Client Profitability % · Client profitability']) {
      expect(rowOf(sheet, 1, t)).toBeGreaterThan(1);
    }
    expect(rowOf(wb.getWorksheet('Organisation')!, 1, 'Monthly vs YTD · Monthly vs YTD')).toBeGreaterThan(1);

    // Decisions first in the notes.
    const notes = rowOf(ws, 1, 'CFO notes');
    expect([notes + 1, notes + 2].map((r) => ws.getCell(r, 3).value)).toEqual(['Reprice Advisory.', 'Cash is steady.']);
  });

  it('draws each section in the view chosen on screen, in section order', async () => {
    const cases: Array<[MisViews, string[]]> = [
      [{ org: 'composition', clients: 'cost', lines: 'revenue' }, ['doughnutChart', 'doughnutChart', 'doughnutChart']],
      [{ org: 'contribution', clients: 'ebitda', lines: 'pct' }, ['lineChart', 'barChart', 'barChart']],
      [{ org: 'mvy', clients: 'revenue', lines: 'ebitda' }, ['barChart', 'doughnutChart', 'barChart']],
    ];
    for (const [views, kinds] of cases) {
      const bytes = await misReportWorkbook(snap({ clients: withSales }), { views });
      expect(chartKinds(bytes)).toEqual(kinds);
      const files = unzipSync(bytes);
      // Each chart plots its own hidden columns: R, U and X.
      expect(strFromU8(files['xl/charts/chart1.xml'])).toContain('&apos;MIS&apos;!$R$2:');
      expect(strFromU8(files['xl/charts/chart2.xml'])).toContain('&apos;MIS&apos;!$U$2:');
      expect(strFromU8(files['xl/charts/chart3.xml'])).toContain('&apos;MIS&apos;!$X$2:');
      expect(strFromU8(files['xl/charts/chart1.xml'])).toContain('<c:plotVisOnly val="0"/>');
    }
    // Monthly vs YTD plots two series, the second from its own column.
    const mvy = strFromU8(unzipSync(await misReportWorkbook(snap(), { views: { org: 'mvy', clients: 'cost', lines: 'revenue' } }))['xl/charts/chart1.xml']);
    expect(mvy).toContain('&apos;MIS&apos;!$S$2:');
    expect(mvy.match(/<c:ser>/g)).toHaveLength(2);
    // Without a choice the dashboard's defaults apply.
    expect(chartKinds(await misReportWorkbook(snap()))).toEqual(['doughnutChart', 'doughnutChart', 'doughnutChart']);
  });

  it('keeps every amount exact, in rupees and paise with Indian grouping, in cells and chart labels', async () => {
    const s = snap();
    const exactSnap = snap({
      statement: { ...s.statement, revenue: 4526384.37, ebitda: 2626384.37, pat: -12345.67 },
      kpis: { ...s.kpis, revenue: 4526384.37 },
    });
    const bytes = await misReportWorkbook(exactSnap, { views: { org: 'contribution', clients: 'cost', lines: 'ebitda' } });
    const ws = (await open(bytes)).getWorksheet('MIS')!;
    expect(ws.getCell('A5').value).toBe(4526384.37);
    const rev = rowOf(ws, 9, 'Revenue');
    expect(ws.getCell(rev, 10).value).toBe(4526384.37);
    // exceljs drops the backslashes when it reads a format back, so the file's own styles are checked too.
    expect(ws.getCell(rev, 10).numFmt).toBe(moneyFormat(1).replace(/\\/g, ''));
    expect(strFromU8(unzipSync(bytes)['xl/styles.xml'])).toContain('formatCode="[&gt;=10000000]##\\,##\\,##\\,##0.00;[&gt;=100000]##\\,##\\,##0.00;#,##0.00"');
    const pat = rowOf(ws, 9, 'PAT');
    expect(ws.getCell(pat, 10).value).toBe(-12345.67);
    expect(ws.getCell(pat, 10).numFmt).toBe('#,##0.00');
    // The lines now fall short of the statement's EBITDA, so a row makes up the difference.
    const rest = rowOf(ws, 9, 'Unallocated corporate OH / not on a line');
    expect(ws.getCell(rest, 10).value).toBe(26384.37);
    const chart = strFromU8(unzipSync(bytes)['xl/charts/chart1.xml']);
    expect(chart).toContain('<c:v>4526384.37</c:v>');
    expect(chart).toContain('formatCode="[&gt;=10000000]##\\,##\\,##\\,##0.00;[&gt;=100000]##\\,##\\,##0.00;#,##0.00"');
    // The negative PAT point gets its own label format, so its minus sign shows.
    expect(chart).toMatch(/<c:dLbl><c:idx val="7"\/><c:numFmt formatCode="#,##0.00"/);
    expect(chart).not.toContain('0.0"');
  });

  it('picks the Indian grouping by size, with a plain one-section format for negatives', () => {
    expect(moneyFormat(4526384.37)).toBe('[>=10000000]##\\,##\\,##\\,##0.00;[>=100000]##\\,##\\,##0.00;#,##0.00');
    expect(moneyFormat(5, '₹')).toBe('[>=10000000]"₹"##\\,##\\,##\\,##0.00;[>=100000]"₹"##\\,##\\,##0.00;"₹"#,##0.00');
    expect(moneyFormat(-52416884.5)).toBe('##\\,##\\,##\\,##0.00');
    expect(moneyFormat(-452638.37)).toBe('##\\,##\\,##0.00');
    expect(moneyFormat(-99.5)).toBe('#,##0.00');
  });

  it('shows client EBITDA with every client, the costs no client carries and the firm total', async () => {
    const ws = (await open(await misReportWorkbook(snap({ clients: withSales }), { views: { org: 'composition', clients: 'ebitda', lines: 'revenue' } }))).getWorksheet('MIS')!;
    const head = rowOf(ws, 9, 'Client');
    expect([9, 10, 11, 12, 13].map((c) => ws.getCell(head, c).value)).toEqual(['Client', 'Revenue', 'Staff cost', 'EBITDA Nov-26', 'EBITDA YTD']);
    expect(ws.getCell(head + 1, 10).value).toBe(900000.37);
    expect(ws.getCell(head + 7, 9).value).toBe('Client 7');
    const total = rowOf(ws, 9, 'Total = firm EBITDA');
    expect(ws.getCell(total, 12).value).toBe(2600000);
  });

  it('says what to upload instead of drawing a client view it has no figures for', async () => {
    const bytes = await misReportWorkbook(snap({ salary: null, clients: null }));
    const ws = (await open(bytes)).getWorksheet('MIS')!;
    const sec = rowOf(ws, 1, 'Client level');
    expect(String(ws.getCell(sec + 2, 1).value)).toMatch(/entomo timesheet/);
    expect(chartKinds(bytes)).toEqual(['doughnutChart', 'doughnutChart']);
  });

  it('adds Salary detail only when given the split, and handles a quiet month', async () => {
    expect((await open(await misReportWorkbook(snap()))).getWorksheet('Salary detail')).toBeUndefined();
    const splits: SalarySplit[] = [{ employeeId: 'e1', name: 'Person One', serviceLineId: 'ta', gross: 6000, timesheetHours: 10, bookedHours: 10, costPerHour: 600, cost: { 'Client One': 6000 }, unallocated: 0, flags: [] }];
    const wb = await open(await misReportWorkbook(snap(), { splits, lineName: () => 'Talent Acquisition' }));
    expect(wb.worksheets.map((w) => w.name)).toEqual(['MIS', 'Organisation', 'Clients', 'Service lines', 'Salary detail']);
    expect(wb.getWorksheet('Salary detail')!.getCell('A2').value).toBe('Person One');
    const quiet = await open(await misReportWorkbook(snap({ notes: [], salary: null, previousPnl: null, kpis: { ...snap().kpis, previous: null } } as Partial<MisSnapshot>)));
    const ws = quiet.getWorksheet('MIS')!;
    expect(ws.getCell('J4').value).toBe('No decisions needed');
    expect(ws.getCell('A6').value).toBe('No earlier month');
    expect(ws.getCell(rowOf(ws, 9, 'Revenue'), 11).value).toBe('–'); // No YTD on this snapshot.
  });

  it('names the file after the firm and month', () => {
    expect(reportFileName(snap())).toBe('MIS Report Acme Advisory Nov-26.xlsx');
  });
});
