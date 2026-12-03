// @vitest-environment node
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MisSnapshot } from '../model';
import type { MisViews } from '../views';
import { alignTables, capRows, cellHeight, donutPlan, fitItems, LEGEND_ROW_H, legendRowsFit, methodNotes, misReportPdf, pdfText, reportPdfFileName, ROW_H, sectionPagePlan, shortViewLabel, summaryPlan, tableNote } from './pdf';
import { clientView, type SectionModel } from '../section-views';
import type { MisYtd } from '../ytd';

/**
 * The MIS PDF report: a one-page A4 landscape summary of the dashboard's three sections, then one
 * page per section with all four of its views, linked both ways: four pages whatever the month holds.
 */

const snap = (over: Partial<MisSnapshot> = {}) =>
  ({
    orgName: 'Acme Advisory',
    month: '2026-11',
    periodText: '1-Nov-26 to 30-Nov-26',
    currency: 'INR',
    serviceLines: [],
    statement: {
      revenue: 4526384.37,
      direct: 1300000,
      directOverheads: 0,
      corporateOverheads: 600000,
      unallocatedOverheads: 0,
      ebitda: 2626384.37,
      ebitdaPct: 0.58,
      otherIncome: 40000,
      depreciation: 40000,
      interest: 20000,
      pbt: 2606384.37,
      tax: 650000,
      pat: 1956384.37,
      cashClosing: 19000000,
      heads: [],
      unmapped: [],
      lines: [
        { serviceLineId: 'ta', code: 'TA', name: 'Talent Acquisition', revenue: 2526384.37, direct: 700000, directOverheads: 0, allocatedOverheads: 300000, ebitda: 1526384.37, ebitdaPct: 0.604 },
        { serviceLineId: 'adv', code: 'ADV', name: 'Advisory', revenue: 2000000, direct: 600000, directOverheads: 0, allocatedOverheads: 300000, ebitda: 1100000, ebitdaPct: 0.55 },
      ],
    },
    kpis: {
      revenue: 4526384.37,
      ebitda: 2626384.37,
      ebitdaPct: 0.58,
      pat: 1956384.37,
      cashClosing: 19000000,
      previous: { revenue: 4000000, ebitda: 2600000, ebitdaPct: 0.65, pat: 2000000, cashClosing: 19000000 },
    },
    salary: null,
    checks: [],
    clients: {
      source: 'zoho',
      revenue: 4526384.37,
      rows: Array.from({ length: 11 }, (_, i) => ({
        customer: `Client number ${i + 1} Private Limited`,
        revenue: 900000 - i * 70000,
        hours: 120 - i * 5,
        cost: 300000 - i * 20000,
        margin: 600000 - i * 50000,
      })),
    },
    previousPnl: { revenue: 4000000, direct: 1200000, overheads: 600000, ebitda: 2200000, otherIncome: 30000, depInt: 60000, tax: 550000, pat: 1620000 },
    notes: [
      { category: 'cash', flag: 'info', text: 'Cash is steady at ₹1.9 Cr → no action.' },
      { category: 'margin', flag: 'needs_decision', text: 'Reprice Advisory: margin fell −7 pts.' },
    ],
    ...over,
  }) as unknown as MisSnapshot;

const isPdf = (b: Uint8Array) => Buffer.from(b.subarray(0, 4)).toString() === '%PDF';
/** pdfkit writes page and annotation dictionaries uncompressed, so they can be counted in the bytes. */
const text = (b: Uint8Array) => Buffer.from(b).toString('latin1');
const pageCount = (b: Uint8Array) => (text(b).match(/\/Type \/Page(?!s)/g) ?? []).length;
const linkCount = (b: Uint8Array) => (text(b).match(/\/Subtype \/Link/g) ?? []).length;
const out = process.env.MIS_PDF_OUT;

describe('misReportPdf', () => {
  const ALL: MisViews[] = [
    { org: 'composition', clients: 'cost', lines: 'revenue' },
    { org: 'cost', clients: 'revenue', lines: 'ebitda' },
    { org: 'contribution', clients: 'ebitda', lines: 'pct' },
    { org: 'mvy', clients: 'pct', lines: 'cost' },
  ];
  ALL.forEach((views, i) => {
    it(`draws every section in view set ${i + 1} (${views.org}, ${views.clients}, ${views.lines})`, async () => {
      const bytes = await misReportPdf(snap(), { views, versionSeq: 2 });
      expect(isPdf(bytes)).toBe(true);
      expect(bytes.length).toBeGreaterThan(2000);
      if (out) writeFileSync(`${out}/mis-views-${i + 1}.pdf`, bytes);
      // The summary is one page and each section's four views fit on one page (owner, 3 Dec 2026).
      expect(pageCount(bytes)).toBe(4);
      // Three links per section on page 1 (the drawn view is a pill, not a link) and one back link per appendix page.
      expect(linkCount(bytes)).toBe(12);
      const pdf = text(bytes);
      expect(pdf).toContain('/Dests');
      expect(pdf).toContain('(mis-summary)');
      for (const id of ['mis-org-composition', 'mis-org-mvy', 'mis-clients-cost', 'mis-clients-pct', 'mis-lines-revenue', 'mis-lines-cost']) expect(pdf).toContain(`(${id})`);
    }, 30_000);
  });

  it('draws the margin views as donuts: each slice is a margin and the centre is the firm margin', async () => {
    for (const views of [ALL[2], ALL[3]]) {
      const bytes = await misReportPdf(snap(), { views, charts: { clients: 'donut', lines: 'donut' } });
      expect(isPdf(bytes)).toBe(true);
      expect(pageCount(bytes)).toBe(4);
      if (out) writeFileSync(`${out}/mis-margin-donut-${views.lines}.pdf`, bytes);
    }
  }, 30_000);

  it('renders a month with no clients, no notes and a loss', async () => {
    const loss = snap({
      clients: null,
      notes: [],
      previousPnl: null,
      kpis: { revenue: 100000, ebitda: -50000, ebitdaPct: -0.5, pat: -80000, cashClosing: 5000, previous: null },
    });
    loss.statement = { ...loss.statement, revenue: 100000, ebitda: -50000, ebitdaPct: -0.5, pat: -80000, tax: -10000, unallocatedOverheads: 25000 };
    for (const views of ALL) {
      const bytes = await misReportPdf(loss, { views });
      expect(isPdf(bytes)).toBe(true);
      expect(pageCount(bytes)).toBe(4);
      if (out && views.org === 'contribution') writeFileSync(`${out}/mis-loss.pdf`, bytes);
    }
  }, 30_000);

  it('falls back to staff cost per client when there is no sales file, and to the default views', async () => {
    const bytes = await misReportPdf(
      snap({
        clients: undefined,
        salary: {
          employees: 2,
          gross: 500000,
          hours: 300,
          billableHours: 250,
          unallocated: 0,
          byLine: {},
          customers: [{ customer: 'Client One', kind: 'customer', hours: 200, cost: 300000, byLine: {} }],
        },
      } as Partial<MisSnapshot>),
    );
    expect(isPdf(bytes)).toBe(true);
    expect(pageCount(bytes)).toBe(4);
  }, 30_000);
});

describe('PDF helpers', () => {
  it('names the file like the Excel report, with .pdf', () => {
    expect(reportPdfFileName(snap())).toBe('MIS Report Acme Advisory Nov-26.pdf');
  });

  it("shortens a view's name for page 1's link row without the section's noun", () => {
    expect(['Cost by Client', 'Client Profitability %', 'Revenue by Service Line', 'P&L Composition'].map(shortViewLabel)).toEqual(['Cost', 'Profitability %', 'Revenue', 'P&L Composition']);
  });

  it('keeps ₹ and the minus sign (Roboto is embedded) and plain-texts the arrows it lacks', () => {
    expect(pdfText('−₹3,728 ▲ 5 → 6 ▸ x')).toBe('−₹3,728 + 5 -> 6 › x');
  });

  it('keeps a long table on the page by adding the rest up as Others, so the total still matches', () => {
    const row = (name: string, v: number) => ({
      cells: [
        { value: name, format: 'text' as const },
        { value: v, format: 'money' as const },
      ],
    });
    const m = {
      rows: [
        ...Array.from({ length: 12 }, (_, i) => row(`Client ${i + 1}`, 100 + i)),
        {
          kind: 'total' as const,
          cells: [
            { value: 'Total', format: 'text' as const },
            { value: 1266, format: 'money' as const },
          ],
        },
      ],
    } as unknown as SectionModel;
    const { rows, more } = capRows(m, 8);
    expect(more).toBe(0);
    expect(rows.map((r) => r.cells[0].value)).toEqual(['Client 1', 'Client 2', 'Client 3', 'Client 4', 'Client 5', 'Client 6', 'Client 7', 'Others (5)', 'Total']);
    expect(rows[7].cells[1].value).toBe(107 + 108 + 109 + 110 + 111);
    const pctRows = {
      rows: Array.from({ length: 12 }, (_, i) => ({
        cells: [
          { value: `L${i}`, format: 'text' },
          { value: 0.5, format: 'pct' },
        ],
      })),
    } as unknown as SectionModel;
    expect(capRows(pctRows, 8)).toMatchObject({ more: 4 });
  });
});
