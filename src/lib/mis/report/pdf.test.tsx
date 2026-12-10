// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { MisSnapshot } from '../model';
import type { MisViews } from '../views';
import {
  alignTables,
  averageOnScale,
  bandKeyPlan,
  bandKeyText,
  capRows,
  cellHeight,
  donutPlan,
  fitItems,
  LEGEND_NOTE_H,
  LEGEND_ROW_H,
  legendRowsFit,
  methodNotes,
  misReportPdf,
  pdfText,
  reportPdfFileName,
  ringTextColour,
  ROW_H,
  sectionPagePlan,
  shortViewLabel,
  summaryPlan,
  tableNote,
} from './pdf';
import { clientView, sectionModel, type SectionModel } from '../section-views';
import type { BandRule } from '../bands';
import type { MisYtd } from '../ytd';

/**
 * The MIS PDF report: a one-page A4 landscape summary of the dashboard's three sections, then one
 * page per section with every view it shows, linked both ways: four pages whatever the month holds.
 * The Organisation level shows two views (P&L Composition and Monthly vs YTD, owner, 10 Dec 2026);
 * the Client and Service line levels show four each.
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
  // Sets 2 and 3 ask for an Organisation view that is no longer shown, so they also check the fallback to P&L Composition.
  ALL.forEach((views, i) => {
    it(`draws every section in view set ${i + 1} (${views.org}, ${views.clients}, ${views.lines})`, async () => {
      const bytes = await misReportPdf(snap(), { views, versionSeq: 2 });
      expect(isPdf(bytes)).toBe(true);
      expect(bytes.length).toBeGreaterThan(2000);
      if (out) writeFileSync(`${out}/mis-views-${i + 1}.pdf`, bytes);
      // The summary is one page and each section's views fit on one page (owner, 3 Dec 2026).
      expect(pageCount(bytes)).toBe(4);
      // Page 1 links each section's other views (the drawn view is a pill, not a link): one for the
      // Organisation level's two views and three each for the other sections. Each appendix page adds a back link.
      expect(linkCount(bytes)).toBe(1 + 3 + 3 + 3);
      const pdf = text(bytes);
      expect(pdf).toContain('/Dests');
      expect(pdf).toContain('(mis-summary)');
      for (const id of ['mis-org-composition', 'mis-org-mvy', 'mis-clients-cost', 'mis-clients-pct', 'mis-lines-revenue', 'mis-lines-cost']) expect(pdf).toContain(`(${id})`);
      // Cost Structure and Profit Contribution are drawn nowhere in the report.
      for (const id of ['mis-org-cost', 'mis-org-contribution']) expect(pdf).not.toContain(`(${id})`);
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

/**
 * A crowded month (made-up figures): thirty clients with long names, five service lines, the year to
 * date with every column filled. Every section must still fit on its one page.
 */
const crowded = (): MisSnapshot => {
  const base = snap();
  const names = Array.from({ length: 30 }, (_, i) => `Client number ${i + 1} with a long registered name Private Limited`);
  const rows = names.map((customer, i) => {
    const revenue = 1450000 - i * 41000 + 0.37;
    const cost = 520000 - i * 14000 + 0.55;
    return { customer, revenue, hours: 310 - i * 7.5, cost, margin: revenue - cost };
  });
  const revenue = rows.reduce((t, r) => t + r.revenue, 0) + 250000;
  const lineRow = (id: string, name: string, share: number, ytd = 1) => ({
    serviceLineId: id,
    code: id.toUpperCase(),
    name,
    revenue: revenue * share * ytd,
    direct: revenue * share * 0.3 * ytd,
    directOverheads: revenue * share * 0.05 * ytd,
    allocatedOverheads: revenue * share * 0.08 * ytd,
    ebitda: revenue * share * 0.57 * ytd,
    ebitdaPct: 0.57,
  });
  const LINES: Array<[string, string, number]> = [
    ['bss', 'Business Support Services', 0.34],
    ['ta', 'Talent Acquisition', 0.28],
    ['re', 'Real Estate', 0.14],
    ['con', 'Consulting', 0.2],
    ['adv', 'Advisory and transaction support', 0.04],
  ];
  const lines = LINES.map(([id, name, share]) => lineRow(id, name, share));
  const direct = revenue * 0.3;
  const overheads = revenue * 0.13;
  const ebitda = revenue - direct - overheads;
  const ytd: MisYtd = {
    from: '2026-04',
    to: '2026-11',
    months: ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'],
    missing: ['2026-06'],
    pnl: { revenue: revenue * 7.6, direct: direct * 7.6, overheads: overheads * 7.6, ebitda: ebitda * 7.6, otherIncome: 310000, depInt: 450000, tax: ebitda * 1.9, pat: ebitda * 5.6 },
    ebitdaPct: ebitda / revenue,
    unallocatedOverheads: 0,
    heads: [
      { headId: 'sal', name: 'Staff salaries', type: 'direct', serviceLineId: null, amount: direct * 7.6 },
      { headId: 'rent', name: 'Rent', type: 'overhead', serviceLineId: null, amount: overheads * 7.6 },
    ],
    lines: LINES.map(([id, name, share]) => lineRow(id, name, share, 7.6)),
    clients: rows.map((r) => ({ ...r, revenue: r.revenue * 7.6, cost: r.cost * 7.6, hours: r.hours * 7.6, margin: r.margin * 7.6 })),
    hasClientRevenue: true,
  } as unknown as MisYtd;
  return {
    ...base,
    serviceLines: LINES.map(([id, name], i) => ({ id, code: id.toUpperCase(), name, kind: 'line', sort: i })),
    statement: {
      ...base.statement,
      revenue,
      direct,
      directOverheads: revenue * 0.05,
      corporateOverheads: revenue * 0.08,
      ebitda,
      ebitdaPct: ebitda / revenue,
      heads: [
        { headId: 'sal', name: 'Staff salaries', type: 'direct', serviceLineId: null, amount: direct },
        { headId: 'rent', name: 'Rent', type: 'overhead', serviceLineId: null, amount: overheads },
      ],
      lines,
    },
    clients: { source: 'zoho', revenue: revenue - 250000, rows },
    ytd,
  } as unknown as MisSnapshot;
};

describe('every section on one page', () => {
  const SETS: MisViews[] = [
    { org: 'composition', clients: 'cost', lines: 'revenue' },
    { org: 'cost', clients: 'revenue', lines: 'ebitda' },
    { org: 'contribution', clients: 'ebitda', lines: 'pct' },
    { org: 'mvy', clients: 'pct', lines: 'cost' },
  ];
  it('keeps a crowded month to four pages in every view set and chart type', async () => {
    for (const [i, views] of SETS.entries())
      for (const kind of ['donut', 'bar', 'line'] as const) {
        const bytes = await misReportPdf(crowded(), { views, charts: { org: kind, clients: kind, lines: kind }, versionSeq: 3 });
        expect(pageCount(bytes)).toBe(4);
        if (out && kind !== 'line') writeFileSync(`${out}/mis-crowded-${i + 1}-${kind}.pdf`, bytes);
      }
  }, 60_000);

  it("plans each section page's tables to fit their view block", () => {
    const c = crowded();
    SECTION_KEYS_ALL.forEach((section, i) => {
      const last = i === 2;
      const { plans, height, chartH, models, stacked, cellW } = sectionPagePlan(c, section, {}, last);
      for (const [j, p] of plans.entries()) {
        if (!p) continue;
        // A banded view's key sits between its chart and its table, except in a wide block, where it is inside the chart.
        const key = stacked ? 0 : (bandKeyPlan(models[j], cellW - 11.6, chartH)?.height ?? 0);
        const used = 13 + chartH + key + 3 + (p.headLines * 5.3 * 1.2 + 4) + p.rows.length * ROW_H + 17;
        expect(used).toBeLessThanOrEqual(height - 11.6);
      }
    });
    expect(cellHeight(true)).toBeLessThan(cellHeight(false));
  });
});

const SECTION_KEYS_ALL = ['org', 'clients', 'lines'] as const;
const totalAt = (rows: Array<{ kind?: string } | null>) => rows.findIndex((r) => r?.kind === 'total');

describe('totals of tables side by side sit on one line', () => {
  it('pads the three page-1 tables to one length, totals last, with one head height', () => {
    for (const views of [
      { org: 'composition', clients: 'cost', lines: 'revenue' },
      { org: 'mvy', clients: 'ebitda', lines: 'cost' },
    ] as MisViews[]) {
      const { plans } = summaryPlan(crowded(), views, {});
      const lengths = plans.map((p) => p!.rows.length);
      expect(new Set(lengths).size).toBe(1);
      expect(new Set(plans.map((p) => p!.headLines)).size).toBe(1);
      for (const p of plans) {
        const t = totalAt(p!.rows);
        if (t >= 0) expect(t).toBe(p!.rows.length - 1);
      }
      // A shorter table has blank ruled rows above its total.
      expect(plans.some((p) => p!.rows.includes(null))).toBe(true);
    }
  });

  it('pads each pair of views side by side on a section page to one length, totals on the same row', () => {
    for (const book of [crowded(), { ...crowded(), dashboardStyle: 'standard' } as MisSnapshot])
      for (const section of SECTION_KEYS_ALL) {
        const { plans, stacked } = sectionPagePlan(book, section, {}, section === 'lines');
        // A stacked section draws one view per row at full width, so there is no pair to line up.
        for (const pair of stacked ? [] : [plans.slice(0, 2), plans.slice(2, 4)]) {
          const [a, b] = pair;
          if (!a || !b) continue;
          expect(a.rows.length).toBe(b.rows.length);
          expect(a.headLines).toBe(b.headLines);
          if (totalAt(a.rows) >= 0 && totalAt(b.rows) >= 0) expect(totalAt(a.rows)).toBe(totalAt(b.rows));
        }
      }
  });

  it('stacks the Organisation level’s two views at full width in the trial look, side by side in the standard look', () => {
    const trial = sectionPagePlan(crowded(), 'org', {}, false);
    expect(trial.models.map((m) => m.view)).toEqual(['composition', 'mvy']);
    expect(trial).toMatchObject({ stacked: true });
    expect(trial.plans).toHaveLength(2);
    for (const p of trial.plans) {
      const t = totalAt(p!.rows);
      if (t >= 0) expect(t).toBe(p!.rows.length - 1);
    }
    const standard = sectionPagePlan({ ...crowded(), dashboardStyle: 'standard' } as MisSnapshot, 'org', {}, false);
    expect(standard).toMatchObject({ stacked: false });
    expect(standard.plans).toHaveLength(2);
    expect(standard.plans[0]!.rows.length).toBe(standard.plans[1]!.rows.length);
  });

  it('keeps every figure: the capped rows still add up to the total', () => {
    const m = clientView(crowded(), 'revenue');
    const [plan] = alignTables([m], [380], () => 6);
    const body = plan!.rows.filter((r) => r && r.kind !== 'total') as Array<{ cells: Array<{ value: unknown }> }>;
    const sum = body.reduce((t, r) => t + (r.cells[1].value as number), 0);
    const total = plan!.rows.find((r) => r?.kind === 'total')!.cells[1].value as number;
    expect(Math.abs(sum - total)).toBeLessThan(0.005);
    const others = plan!.rows.find((r) => r && /^Others \(\d+\)$/.test(String(r.cells[0].value)))!;
    // The share of the rows added up is not a share anyone can read, so it is a dash.
    expect(others.cells[2].value).toBeNull();
  });
});

describe('legends and labels stay inside their box', () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ label: `Client ${i + 1}`, value: 1000 - i * 10 }));

  it('caps a donut legend to the rows that fit, the rest added up as Others (n)', () => {
    for (const h of [80, 96, 138]) {
      const { slices } = donutPlan(many, h, false);
      expect(slices.length).toBe(legendRowsFit(h));
      expect(slices.length * LEGEND_ROW_H).toBeLessThanOrEqual(h);
      const fitted = slices.length - 1;
      expect(slices[fitted].label).toBe(`Others (${20 - fitted})`);
      expect(slices.reduce((t, x) => t + x.value, 0)).toBe(many.reduce((t, x) => t + x.value, 0));
    }
  });

  it('caps a margin donut too, and leaves the merged slice without a margin', () => {
    const { slices } = donutPlan(
      many.map((i) => ({ ...i, value: i.value / 2000 })),
      80,
      true,
    );
    expect(slices.length * LEGEND_ROW_H).toBeLessThanOrEqual(80);
    expect(slices[slices.length - 1].figure).toBe('');
  });

  it('counts an Others item already in the chart when it caps again', () => {
    const items = [...many.slice(0, 7), { label: 'Others (13)', value: 500 }];
    expect(fitItems(items, 5, true).items[4].label).toBe('Others (16)');
    expect(fitItems(items, 5, false)).toMatchObject({ more: 16 });
  });

  it('labels a slice on the ring only from 5%: a 2.8% slice has none and keeps its share in the legend', () => {
    const { slices } = donutPlan(
      [
        { label: 'Big', value: 972 },
        { label: 'Small', value: 28 },
      ],
      96,
      false,
    );
    expect(slices[0]).toMatchObject({ ring: '97.2%', figure: '97.2%' });
    expect(slices[1]).toMatchObject({ ring: null, figure: '2.8%' });
    const edge = donutPlan(
      [
        { label: 'A', value: 95 },
        { label: 'B', value: 5 },
      ],
      96,
      false,
    ).slices;
    expect(edge[1].ring).toBe('5.0%');
  });
});

describe('short notes', () => {
  it("keeps a table's note to its first sentence, without the YTD line said in the header", () => {
    const m = clientView(crowded(), 'ebitda');
    const ytd = 'YTD excludes Jun-26: no figures uploaded yet.';
    expect(m.note!.startsWith(ytd)).toBe(true);
    const note = tableNote(m, ytd)!;
    expect(note.startsWith('Client EBITDA = ')).toBe(true);
    expect(note.split('. ').length).toBe(1);
    expect(tableNote(m, ytd, 3)!.startsWith('3 more rows in the Excel report.')).toBe(true);
  });

  it('says the full method once on the last page, each sentence once', () => {
    const c = crowded();
    const models = (['cost', 'revenue', 'ebitda', 'pct'] as const).map((v) => clientView(c, v));
    const method = methodNotes(models, 'YTD excludes Jun-26: no figures uploaded yet.');
    expect(new Set(method).size).toBe(method.length);
    expect(method.some((x) => x.startsWith('Client EBITDA = '))).toBe(true);
    expect(method.some((x) => x.startsWith('Note:'))).toBe(false);
    expect(method.some((x) => x.startsWith('YTD'))).toBe(false);
  });
});

/**
 * Performance bands (owner, 10 Dec 2026): the Client and Service line sections colour each slice,
 * bar and table dot by band, and say under each banded chart how the bands were set this month.
 */
describe('performance bands', () => {
  const rule: BandRule = { average: 0.2427, good: 0.2427, floor: 0.12135, over: 'clients' };

  it('builds banded Client and Service line models from the fixture', () => {
    for (const [section, view] of [
      ['clients', 'revenue'],
      ['clients', 'pct'],
      ['lines', 'revenue'],
      ['lines', 'pct'],
    ] as const) {
      const m = sectionModel(snap(), section, view);
      expect(m.bands).toBeDefined();
      expect(m.rows.some((r) => r.band)).toBe(true);
    }
  });

  it('colours a banded slice by its band and keeps the palette for the rest', () => {
    const { slices, notes } = donutPlan(
      [
        { label: 'Good · 6 clients', value: 600, band: 'good', note: 'Northwind, Contoso +4 more' },
        { label: 'Average · 3 clients', value: 300, band: 'average', note: 'Tailspin, Fabrikam, Litware' },
        { label: 'Bad · 1 client', value: 80, band: 'bad', note: 'Adventure Works' },
        { label: 'Not judged · 1 client', value: 20, band: 'none', note: 'Others' },
      ],
      96,
      false,
    );
    expect(slices.map((x) => x.colour)).toEqual(['#0B2A5B', '#F58220', '#C0182F', '#B8BFCC']);
    // Four rows and their notes fit in 96 points, so each row shows its second line.
    expect(notes).toBe(true);
    expect(ringTextColour(slices[3])).toBe('#1D2433');
    expect(ringTextColour(slices[0])).toBe('#ffffff');
    const plain = donutPlan([{ label: 'A', value: 1 }], 96, false).slices[0];
    expect(plain.colour).not.toBe('#B8BFCC');
  });

  it('drops the legend notes when they would not fit, so the legend stays in its box', () => {
    const items = Array.from({ length: 7 }, (_, i) => ({ label: `Line ${i + 1}`, value: 100 - i, band: 'good' as const, note: 'Good · EBITDA 31.0%' }));
    const tall = donutPlan(items, 120, false);
    expect(tall.notes).toBe(true);
    expect(tall.slices.length * (LEGEND_ROW_H + LEGEND_NOTE_H)).toBeLessThanOrEqual(120);
    expect(donutPlan(items, 68, false).notes).toBe(false);
    expect(donutPlan([{ label: 'A', value: 1 }], 96, false).notes).toBe(false);
  });

  it('words the band key like the dashboard, in text the embedded font can draw', () => {
    const key = bandKeyText(rule, false);
    expect(key.startsWith('Bands this month: Good >= 24.27% (the average across clients)')).toBe(true);
    expect(key).not.toContain('≥');
    expect(bandKeyText(rule, true).endsWith(' · The dashed line is the average.')).toBe(true);
  });

  it('gives the band key one line in a section-page block and two in a page-1 column, and none without bands or under a donut', () => {
    const m = sectionModel(snap(), 'clients', 'ebitda', 'bar');
    const wide = bandKeyPlan(m, 384, 96)!;
    const narrow = bandKeyPlan(m, 247, 138)!;
    expect(wide.lines).toBe(1);
    expect(narrow.lines).toBe(2);
    expect(narrow.height).toBeGreaterThan(wide.height);
    expect(bandKeyPlan(sectionModel(snap(), 'org', 'composition'), 384, 96)).toBeNull();
    // A margin bar chart says the dashed line is the average; a donut carries no band colours, so no key (owner, 10 Dec 2026).
    expect(bandKeyPlan(sectionModel(snap(), 'clients', 'pct', 'bar'), 384, 96)!.text).toContain('The dashed line is the average.');
    expect(bandKeyPlan(sectionModel(snap(), 'clients', 'pct', 'donut'), 384, 96)).toBeNull();
    expect(bandKeyPlan(sectionModel(snap(), 'clients', 'revenue'), 384, 96)).toBeNull();
  });

  it('draws the dashed average line only on banded margin bars whose scale reaches the average', () => {
    const items = [
      { label: 'A', value: 0.4 },
      { label: 'B', value: 0.1 },
    ];
    expect(averageOnScale(items, 'pct', rule)).toBe(true);
    expect(averageOnScale(items, 'money', rule)).toBe(false);
    expect(averageOnScale(items, 'pct', undefined)).toBe(false);
    expect(averageOnScale([{ label: 'A', value: 0.1 }], 'pct', rule)).toBe(false);
    expect(averageOnScale(items, 'pct', { ...rule, average: -0.1, good: 0, floor: -0.1 })).toBe(false);
  });

  const hasPdftotext = spawnSync('pdftotext', ['-v']).status === 0;
  /** The text of a PDF by poppler's pdftotext; pdfkit compresses page content, so the bytes cannot be searched. */
  const pdfTextOf = (bytes: Uint8Array) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'mis-pdf-'));
    try {
      const file = path.join(dir, 'report.pdf');
      writeFileSync(file, bytes);
      return execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('renders banded sections in both looks, still four pages', async () => {
    const books: Array<[string, MisSnapshot]> = [
      ['small', snap()],
      ['crowded', crowded()],
      ['standard', { ...crowded(), dashboardStyle: 'standard' } as MisSnapshot],
    ];
    for (const [name, book] of books) {
      for (const views of [
        { org: 'composition', clients: 'revenue', lines: 'pct' },
        { org: 'composition', clients: 'pct', lines: 'revenue' },
      ] as MisViews[]) {
        const bytes = await misReportPdf(book, { views, charts: { clients: views.clients === 'pct' ? 'bar' : undefined, lines: views.lines === 'pct' ? 'bar' : undefined } });
        expect(isPdf(bytes)).toBe(true);
        expect(pageCount(bytes)).toBe(4);
        if (out) writeFileSync(`${out}/mis-bands-${name}-${views.clients}.pdf`, bytes);
      }
    }
  }, 60_000);

  it('draws the trial look’s donuts by the donut rules: EBITDA as shares of the profit, Profitability % as margin ranges', async () => {
    const book = crowded();
    const plan = sectionPagePlan(book, 'clients', {}, false).models;
    const e = plan.find((x) => x.view === 'ebitda')!.chart as Extract<SectionModel['chart'], { kind: 'donut' }>;
    expect(e).toMatchObject({ kind: 'donut', centreLabel: 'Clients in profit' });
    expect(e.items.filter((i) => i.value > 0).length).toBeLessThanOrEqual(7);
    const r = plan.find((x) => x.view === 'pct')!.chart as Extract<SectionModel['chart'], { kind: 'donut' }>;
    expect(r).toMatchObject({ kind: 'donut', format: 'count', centreFormat: 'pct' });
    expect(r.items.every((i) => i.band && Number.isInteger(i.value))).toBe(true);
    // The legend shows each range's share of the clients, never an amount.
    const { slices } = donutPlan(r.items, 96, false);
    expect(slices.every((x) => /^\d+\.\d%$/.test(x.figure))).toBe(true);
    const bytes = await misReportPdf(book, { views: { org: 'composition', clients: 'ebitda', lines: 'pct' } });
    expect(pageCount(bytes)).toBe(4);
  }, 30_000);

  it.skipIf(!hasPdftotext)('prints the band key under the banded charts, and the dashed-line note on margin bars', async () => {
    const book = { ...crowded(), dashboardStyle: 'standard' } as MisSnapshot;
    const bytes = await misReportPdf(book, { views: { org: 'composition', clients: 'pct', lines: 'revenue' }, charts: { clients: 'bar' } });
    const t = pdfTextOf(bytes).replace(/\s+/g, ' ');
    expect(t).toContain('Bands this month');
    expect(t).toContain('The dashed line is the average.');
  }, 30_000);
});
