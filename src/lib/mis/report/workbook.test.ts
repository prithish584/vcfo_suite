// @vitest-environment node
import ExcelJS from 'exceljs';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { ClientRevenue, MisSnapshot, SalarySplit } from '../model';
import { misReportWorkbook, moneyFormat, reportFileName } from './workbook';

const snap = (over: Partial<MisSnapshot> = {}) =>
  ({
    orgName: 'Acme Advisory',
    month: '2026-11',
    periodText: '1-Nov-26 to 30-Nov-26',
    currency: 'INR',
    serviceLines: [],
    statement: {
      revenue: 4500000,
      direct: 1300000,
      directOverheads: 0,
      corporateOverheads: 600000,
      unallocatedOverheads: 0,
      ebitda: 2600000,
      ebitdaPct: 0.578,
      otherIncome: 40000,
      depreciation: 40000,
      interest: 20000,
      pbt: 2580000,
      tax: 650000,
      pat: 1930000,
      cashClosing: 19000000,
      heads: [],
      unmapped: [],
      lines: [
        { serviceLineId: 'ta', code: 'TA', name: 'Talent Acquisition', revenue: 2500000, direct: 700000, directOverheads: 0, allocatedOverheads: 300000, ebitda: 1500000, ebitdaPct: 0.6 },
        { serviceLineId: 'adv', code: 'ADV', name: 'Advisory', revenue: 2000000, direct: 600000, directOverheads: 0, allocatedOverheads: 300000, ebitda: 1100000, ebitdaPct: 0.55 },
      ],
    },
    kpis: {
      revenue: 4500000,
      ebitda: 2600000,
      ebitdaPct: 0.578,
      pat: 1930000,
      cashClosing: 19000000,
      previous: { revenue: 4000000, ebitda: 2600000, ebitdaPct: 0.65, pat: 2000000, cashClosing: 19000000 },
    },
    previousPnl: { revenue: 4000000, direct: 1200000, overheads: 600000, ebitda: 2200000, otherIncome: 10000, depInt: 50000, tax: 500000, pat: 1660000 },
    salary: {
      employees: 3,
      gross: 900000,
      hours: 500,
      billableHours: 400,
      unallocated: 0,
      byLine: {},
      customers: [
        { customer: 'Client One', kind: 'customer', hours: 200, cost: 300000, byLine: {} },
        { customer: 'Internal', kind: 'internal', hours: 100, cost: 100000, byLine: {} },
      ],
    },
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

/**
 * A cell's text as it reads: a formula's result, or rich text's runs joined without a banded row's
 * leading dot ("● Client 1" is the row of Client 1).
 */
function plain(v: ExcelJS.CellValue): unknown {
  if (v && typeof v === 'object' && 'formula' in v) return v.result;
  if (v && typeof v === 'object' && 'richText' in v) return v.richText
    .map((r) => r.text)
    .join('')
    .replace(/^● /, '');
  return v;
}

/** The first row whose cell in `col` holds exactly `text`, or a formula that gives it (a section sheet's view heading). */
function rowOf(ws: ExcelJS.Worksheet, col: number, text: string): number {
  const shows = plain;
  for (let r = 1; r <= ws.rowCount; r++) if (shows(ws.getCell(r, col).value) === text) return r;
  throw new Error(`No row with ${text}`);
}

/** The chart parts in the order they were placed, as `c:lineChart`, `c:barChart`, `c:doughnutChart`, `c:pieChart` or `c:areaChart`. */
function chartKinds(bytes: Uint8Array): string[] {
  const files = unzipSync(bytes);
  return Object.keys(files)
    .filter((f) => /^xl\/charts\/chart\d+\.xml$/.test(f))
    .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)![1]) - Number(/(\d+)\.xml$/.exec(b)![1]))
    .map((f) => /<c:(lineChart|barChart|doughnutChart|pieChart|areaChart)>/.exec(strFromU8(files[f]))![1]);
}

describe('misReportWorkbook', () => {
  /** A switched cell's cached value (exceljs reads a formula cell back as { formula, result }). */
  const shown = (ws: ExcelJS.Worksheet, ref: string) => {
    const v = ws.getCell(ref).value as { formula?: string; result?: unknown } | string | number | null;
    return v && typeof v === 'object' && 'formula' in v ? v.result : v;
  };
  /** The first row at or below `from` whose cell in `col` shows exactly `text`. */
  const rowShowing = (ws: ExcelJS.Worksheet, col: string, text: string, from = 1) => {
    for (let r = from; r <= ws.rowCount; r++) if (shown(ws, `${col}${r}`) === text) return r;
    throw new Error(`No row showing ${text}`);
  };

  it('is laid out as the reference: logos, title, KPI tiles, three sections side by side, notes, and one sheet per section', async () => {
    const bytes = await misReportWorkbook(snap({ clients: withSales }), { version: 'Version 3 · published 1 Dec 2026' });
    const wb = await open(bytes);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['MIS', 'Organisation', 'Clients', 'Service lines']);
    const ws = wb.getWorksheet('MIS')!;
    expect(ws.getCell('F2').value).toBe('Monthly MIS Dashboard');
    expect(ws.getCell('F3').value).toBe('Acme Advisory');
    expect(ws.getCell('F4').value).toBe('Version 3 · published 1 Dec 2026');
    // The month block on the right, behind its orange rule.
    expect(ws.getCell('AH2').value).toBe('November 2026');
    expect(ws.getCell('AH3').value).toBe('Period: 1-Nov-2026 to 30-Nov-2026');
    expect(ws.getCell('AH4').value).toBe('Currency: INR (₹)');
    expect(ws.getCell('AH2').border.left?.color?.argb).toBe('FFEC6A1F');
    // Five KPI tiles, each with its orange icon cell, the label, the value and the change.
    expect(['B8', 'H8', 'Q8', 'X8', 'AF8'].map((c) => ws.getCell(c).value)).toEqual(['₹', 'E', '%', 'P', 'B']);
    expect((ws.getCell('B8').fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FFEC6A1F');
    expect(['C7', 'I7', 'R7', 'Y7', 'AG7'].map((c) => ws.getCell(c).value)).toEqual(['Revenue', 'EBITDA', 'EBITDA %', 'PAT', 'Cash & Bank']);
    expect(ws.getCell('C8').value).toBe('₹45,00,000');
    expect(ws.getCell('C9').value).toBe('▲ +₹5,00,000 (+12.5%) vs Oct-26');
    expect(ws.getCell('R9').value).toBe('▼ −7.20 pts vs Oct-26');
    // The three sections side by side under navy bands, each with its orange icon cell.
    expect(['C11', 'O11', 'AC11'].map((c) => ws.getCell(c).value)).toEqual(['Profitability – Organisation Level', 'Profitability – Client Level', 'Profitability – Service line Level']);
    expect(['B11', 'N11', 'AB11'].map((c) => (ws.getCell(c).fill as ExcelJS.FillPattern).fgColor?.argb)).toEqual(['FFEC6A1F', 'FFEC6A1F', 'FFEC6A1F']);
    // One A4 landscape page without gridlines.
    expect(ws.pageSetup).toMatchObject({ orientation: 'landscape', paperSize: 9, fitToWidth: 1, fitToHeight: 1 });
    expect(ws.views[0].showGridLines).toBe(false);
    // The logos sit in the same drawing as the charts.
    const files = unzipSync(bytes);
    expect(Object.keys(files).filter((f) => f.startsWith('xl/media/'))).toHaveLength(2);
    expect(strFromU8(files['xl/drawings/drawing1.xml']).match(/<xdr:pic>/g)).toHaveLength(2);
    expect(strFromU8(files['[Content_Types].xml'])).toContain('Extension="png"');
    // Decisions first in the notes strip.
    const notes = rowShowing(ws, 'C', 'CFO Management Notes & Action Items');
    expect(ws.getCell(`F${notes}`).value).toBe('Needs Decision');
    expect(ws.getCell(`F${notes + 1}`).value).toBe('Reprice Advisory.');
    expect(ws.getCell(`F${notes}`).font.color?.argb).toBe('FFC0182F');
  });

  it('ends the three tables side by side on one row: the totals line up, blank ruled rows above a short one, nothing after', async () => {
    const bytes = await misReportWorkbook(snap({ clients: withSales }), { views: { org: 'composition', clients: 'revenue', lines: 'revenue' } });
    const ws = (await open(bytes)).getWorksheet('MIS')!;
    const rowOfText = (col: string, text: string) => rowShowing(ws, col, text, 33);
    // P&L Composition ends at PAT, its total row.
    const org = rowOfText('C', 'PAT');
    expect(rowOfText('O', 'Total revenue')).toBe(org);
    expect(rowOfText('AC', 'Total')).toBe(org);
    // The short Organisation table keeps empty rows, ruled like the rest, above its total.
    expect(shown(ws, `C${org - 1}`) ?? '').toBe('');
    expect((ws.getCell(`C${org - 1}`).border?.bottom?.style)).toBe('thin');
    // No table row follows the totals: the next row is the card's thin bottom edge.
    expect(shown(ws, `C${org + 1}`) ?? '').toBe('');
    expect(ws.getRow(org + 1).height).toBe(8);
    // Every table cell shrinks its text to fit, so a long amount is never cut off.
    expect(ws.getCell(`J${org}`).alignment?.shrinkToFit).toBe(true);
  });

  it('draws the donut’s legend in cells beside it, with no blank entries, following the dropdown', async () => {
    const bytes = await misReportWorkbook(snap({ clients: withSales }), { views: { org: 'composition', clients: 'revenue', lines: 'revenue' }, charts: { org: 'donut' } });
    const ws = (await open(bytes)).getWorksheet('MIS')!;
    const legend: string[] = [];
    // The legend sits in the card's fifth table column (I), beside the chart (rows 14 to 30; row 13 is the chart's title).
    for (let r = 14; r <= 30; r++) {
      const v = ws.getCell(`I${r}`).value as { formula?: string; result?: string } | null;
      if (v && typeof v === 'object' && v.formula) legend.push(String(v.result ?? ''));
    }
    // The P&L composition has three slices; the other views' longer lists leave no blank entries.
    expect(legend.filter(Boolean)).toEqual(['● Direct costs', '● Overheads', '● EBITDA']);
    expect(legend.length).toBeGreaterThan(3);
    expect(legend.slice(3).every((t) => t === '')).toBe(true);
    // The Donut layer that draws these slices has no legend of its own.
    const files = unzipSync(bytes);
    const chart = Object.keys(files)
      .filter((f) => /^xl\/charts\/chart\d+\.xml$/.test(f))
      .map((f) => strFromU8(files[f]))
      .find((x) => x.includes('<c:doughnutChart>') && x.includes('<c:v>Direct costs</c:v>'))!;
    expect(chart).toBeTruthy();
    expect(chart).not.toContain('<c:legend>');
  });

  it('makes each section’s view name its dropdown, whose pick switches the table and the chart through formulas', async () => {
    const ws = (await open(await misReportWorkbook(snap({ clients: withSales }), { views: { org: 'composition', clients: 'ebitda', lines: 'revenue' } }))).getWorksheet('MIS')!;
    // Under the band, as in the app: the words "Chart view", then the box that holds the view's name and is the dropdown.
    expect(['C12', 'O12', 'AC12'].map((c) => ws.getCell(c).value)).toEqual(['Chart view', 'Chart view', 'Chart view']);
    expect(['D12', 'R12', 'AD12'].map((c) => ws.getCell(c).value)).toEqual(['P&L Composition', 'EBITDA by Client', 'Revenue by Service Line']);
    // The ▾ after the name comes from the number format, so the value stays the label.
    expect(ws.getCell('R12').numFmt).toBe('@"   ▾"');
    expect((ws.getCell('R12').fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FFFFFFFF');
    expect(ws.getCell('B12').value).toBeNull();
    const dv = ws.getCell('R12').dataValidation;
    expect(dv.prompt).toMatch(/pick another view/);
    expect(dv.type).toBe('list');
    expect(dv.formulae[0]).toMatch(/^\$[A-Z]+\$2:\$[A-Z]+\$5$/);
    // The list holds the section's four views.
    const listCol = /^\$([A-Z]+)\$2/.exec(dv.formulae[0])![1];
    expect([2, 3, 4, 5].map((r) => ws.getCell(`${listCol}${r}`).value)).toEqual(['Cost by Client', 'Revenue by Client', 'EBITDA by Client', 'Client Profitability %']);
    // The table's title, head and rows are CHOOSE formulas, cached at the picked view.
    // The MATCH that turns the pick into a number reads the dropdown cell.
    const match = ws.getCell(`${listCol}1`).value as { formula: string; result: number };
    expect(match.formula).toBe(`MATCH($R$12,$${listCol}$2:$${listCol}$5,0)`);
    expect(match.result).toBe(3);
    // The table's title, head and rows are CHOOSE formulas, cached at the picked view. A table
    // narrower than seven columns keeps its first column on the left and the rest on the right.
    const title = ws.getCell('O31').value as { formula: string; result: string };
    expect(title.formula).toMatch(/^CHOOSE\(\$[A-Z]+\$1,/);
    expect(title.result).toBe('Client EBITDA analysis');
    expect(shown(ws, 'O32')).toBe('Client');
    expect(shown(ws, 'R32')).toBe('Revenue');
    expect(shown(ws, 'T32')).toBe('Other overheads (allocated by revenue)');
    expect(shown(ws, 'U32')).toBe('Total cost');
    expect((ws.getCell('O32').fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FF14305E');
    const total = rowShowing(ws, 'O', 'Total = firm EBITDA', 33);
    expect(shown(ws, `V${total}`)).toBe('₹26,00,000');
    expect(shown(ws, 'R33')).toBe('₹9,00,000.37');
    expect(shown(ws, `U${total}`)).toBe('₹19,00,000');
    // The figures behind the switch sit in hidden columns, outside the print area.
    expect(ws.getColumn(listCol).hidden).toBe(true);
    expect(ws.getColumn('AM').hidden).toBe(false);
    expect(ws.pageSetup.printArea).toMatch(/^A1:AM\d+$/);
  });

  it('offers only the Organisation level’s two views, and draws an asked-for Cost Structure or Profit Contribution as P&L Composition', async () => {
    // Owner, 10 Dec 2026: Cost Structure and Profit Contribution are hidden for every book.
    for (const org of ['cost', 'contribution'] as const) {
      const wb = await open(await misReportWorkbook(snap({ clients: withSales }), { views: { org, clients: 'revenue', lines: 'revenue' } }));
      const ws = wb.getWorksheet('MIS')!;
      expect(ws.getCell('D12').value).toBe('P&L Composition');
      const dv = ws.getCell('D12').dataValidation;
      const [, listCol, last] = /^\$([A-Z]+)\$2:\$[A-Z]+\$(\d+)$/.exec(dv.formulae[0])!;
      // The list holds the two views and no blank entries, and the MATCH behind the switch reads the same list.
      expect(last).toBe('3');
      expect(Array.from({ length: Number(last) - 1 }, (_, i) => ws.getCell(`${listCol}${i + 2}`).value)).toEqual(['P&L Composition', 'Monthly vs YTD']);
      expect(ws.getCell(`${listCol}1`).value).toEqual({ formula: `MATCH($D$12,$${listCol}$2:$${listCol}$3,0)`, result: 1 });
      expect(shown(ws, 'C31')).toBe('Organisation P&L summary');
      // The Organisation sheet holds the two views' tables, Monthly vs YTD first, and nothing of the hidden ones.
      const sheet = wb.getWorksheet('Organisation')!;
      expect(rowOf(sheet, 1, 'Monthly vs YTD')).toBeLessThan(rowOf(sheet, 1, 'P&L Composition · Organisation P&L summary'));
      const firsts: string[] = [];
      for (let r = 1; r <= sheet.rowCount; r++) firsts.push(String(sheet.getCell(r, 1).value ?? ''));
      expect(firsts.filter((t) => /^(Cost Structure|Profit Contribution)/.test(t))).toEqual([]);
    }
  });

  it('opens each card’s Chart type box in the type chosen in the app, or the view’s natural type', async () => {
    /** The three cards' Chart type pickers in their title bars on row 13, left to right. */
    const types = async (bytes: Uint8Array) => {
      const ws = (await open(bytes)).getWorksheet('MIS')!;
      const out: unknown[] = [];
      ws.getRow(13).eachCell((c) => {
        if (c.dataValidation?.promptTitle === 'Chart type' && !out.includes(c.address)) out.push(c.address);
      });
      return out.map((a) => ws.getCell(a as string).value);
    };
    expect(await types(await misReportWorkbook(snap({ clients: withSales })))).toEqual(['Donut', 'Donut', 'Donut']);
    // Monthly vs YTD has only paired bars in the app, so a donut asked for opens as its columns; a margin view may open as a donut.
    const chosen = await misReportWorkbook(snap({ clients: withSales }), { views: { org: 'mvy', clients: 'revenue', lines: 'pct' }, charts: { org: 'donut', clients: 'bar', lines: 'donut' } });
    expect(await types(chosen)).toEqual(['Column', 'Bar', 'Donut']);
    // Every layer has plot area and chart area without fill, so the layers under it show through.
    const files = unzipSync(chosen);
    const parts = Object.keys(files).filter((f) => /^xl\/charts\/chart\d+\.xml$/.test(f));
    expect(chartKinds(chosen).filter((k) => k === 'pieChart').length).toBeGreaterThanOrEqual(3);
    for (const f of parts) expect(strFromU8(files[f])).toContain('<c:autoTitleDeleted val="1"/>');
  });

  it('keeps every amount exact: text as the app shows it on the MIS sheet, numbers on the section sheets', async () => {
    const s = snap();
    const exactSnap = snap({ statement: { ...s.statement, revenue: 4526384.37, ebitda: 2626384.37, pat: -12345.67 }, kpis: { ...s.kpis, revenue: 4526384.37 } });
    // P&L Composition, the Organisation level's default view, has a PAT row.
    const wb = await open(await misReportWorkbook(exactSnap, { views: { org: 'composition', clients: 'cost', lines: 'cost' } }));
    const ws = wb.getWorksheet('MIS')!;
    expect(ws.getCell('C8').value).toBe('₹45,26,384.37');
    const pat = rowShowing(ws, 'C', 'PAT', 33);
    expect(shown(ws, `J${pat}`)).toBe('−₹12,345.67');
    const org = wb.getWorksheet('Organisation')!;
    // Every table on the sheet is four columns wide (Monthly vs YTD's), so Monthly vs YTD's figures start in B.
    const row = rowOf(org, 1, 'PAT');
    expect(org.getCell(row, 2).value).toBe(-12345.67);
    expect(org.getCell(row, 2).numFmt).toBe('#,##0.00');
    const rev = rowOf(org, 1, 'Revenue');
    expect(org.getCell(rev, 2).value).toBe(4526384.37);
    expect(org.getCell(rev, 2).numFmt).toBe(moneyFormat(1).replace(/\\/g, ''));
  });

  it("draws a chart beside every view on each section sheet, from that sheet's hidden columns", async () => {
    const heads = [
      { headId: 'h1', name: 'Salaries', type: 'direct', serviceLineId: null, amount: 1300000 },
      { headId: 'h2', name: 'Rent', type: 'overhead', serviceLineId: null, amount: 600000 },
    ];
    const bytes = await misReportWorkbook(snap({ clients: withSales, statement: { ...snap().statement, heads } as MisSnapshot['statement'] }));
    const files = unzipSync(bytes);
    const wb = await open(bytes);
    // Which sheet part each sheet name is, and which drawing each sheet part points at.
    const workbookXml = strFromU8(files['xl/workbook.xml']);
    const rels = strFromU8(files['xl/_rels/workbook.xml.rels']);
    const partOf = (name: string) => {
      const rid = new RegExp(`<sheet [^>]*name="${name}"[^>]*r:id="(rId\\d+)"`).exec(workbookXml)![1];
      return `xl/${new RegExp(`Id="${rid}"[^>]*Target="([^"]+)"`).exec(rels)?.[1] ?? new RegExp(`Target="([^"]+)"[^>]*Id="${rid}"`).exec(rels)![1]}`.replace('xl//xl/', 'xl/');
    };
    const chartsOf = (name: string) => {
      const part = partOf(name);
      const sheetRels = strFromU8(files[part.replace(/worksheets\/(sheet\d+\.xml)$/, 'worksheets/_rels/$1.rels')]);
      const drawing = /Target="\.\.\/drawings\/(drawing\d+\.xml)"/.exec(sheetRels)![1];
      const dRels = strFromU8(files[`xl/drawings/_rels/${drawing}.rels`]);
      return [...dRels.matchAll(/Target="\.\.\/charts\/(chart\d+\.xml)"/g)].map((x) => strFromU8(files[`xl/charts/${x[1]}`]));
    };
    // The Organisation level shows two views (owner, 10 Dec 2026); the other sections show four.
    for (const [name, views] of [
      ['Organisation', 2],
      ['Clients', 4],
      ['Service lines', 4],
    ] as const) {
      const list = chartsOf(name);
      // Each view's chart is six stacked layers, one per type in its Chart type dropdown.
      expect(list).toHaveLength(views * 6);
      const sh = wb.getWorksheet(name)!;
      // Every layer plots the switch helpers, which sit in hidden columns after the views' figures (from AD).
      for (const xml of list) {
        const col = new RegExp(`<c:cat><c:strRef><c:f>&apos;${name}&apos;!\\$([A-Z]+)\\$3:`).exec(xml)![1];
        expect(sh.getColumn(col).number).toBeGreaterThanOrEqual(30);
        expect(sh.getColumn(col).hidden).toBe(true);
      }
      for (let c = 18; c < 30; c++) expect(sh.getColumn(c).hidden).toBe(true);
      expect(sh.getColumn(1).hidden).toBe(false);
    }
    // P&L Composition (the Organisation sheet's second table, in columns U to W) holds the donut's
    // slices in its hidden figures: direct costs, overheads and EBITDA, which add up to revenue.
    const org = wb.getWorksheet('Organisation')!;
    expect(chartsOf('Organisation').some((x) => x.includes('<c:doughnutChart>'))).toBe(true);
    expect([3, 4, 5].map((r) => org.getCell(r, 21).value)).toEqual(['Direct costs', 'Overheads', 'EBITDA']);
    expect([3, 4, 5].map((r) => org.getCell(r, 22).value)).toEqual([1300000, 600000, 2600000]);
  });

  it('lays every view out as its table on the left, all of one width, and its chart card on the right, in the same columns', async () => {
    const heads = [
      { headId: 'h1', name: 'Salaries', type: 'direct', serviceLineId: null, amount: 1300000 },
      { headId: 'h2', name: 'Rent', type: 'overhead', serviceLineId: null, amount: 600000 },
    ];
    const bytes = await misReportWorkbook(snap({ clients: withSales, statement: { ...snap().statement, heads } as MisSnapshot['statement'] }));
    const wb = await open(bytes);
    const org = wb.getWorksheet('Organisation')!;
    expect(shown(org, 'A4')).toBe('Monthly vs YTD');
    expect(rowOf(org, 1, 'P&L Composition · Organisation P&L summary')).toBeGreaterThan(4);
    const files = unzipSync(bytes);
    const anchors = Object.keys(files)
      .filter((k) => /^xl\/drawings\/drawing\d+\.xml$/.test(k))
      .flatMap((k) =>
        strFromU8(files[k])
          .split('<xdr:twoCellAnchor')
          .slice(1)
          .map((a) => ({
            name: /name="([^"]+)"/.exec(a)![1].replace(/&amp;/g, '&'),
            from: /<xdr:from><xdr:col>(\d+)<\/xdr:col><xdr:colOff>(\d+)<\/xdr:colOff><xdr:row>(\d+)<\/xdr:row>/.exec(a)!.slice(1).map(Number),
            to: Number(/<xdr:to><xdr:col>(\d+)<\/xdr:col>/.exec(a)![1]),
          })),
      );
    // Per sheet: every table is as wide as its widest (Organisation four columns, Clients seven,
    // Service lines seven), and every chart starts in the card's first column after a narrow gap,
    // whichever view it draws; its bars and lines end in the card's last column.
    for (const [name, width] of [
      ['Organisation', 4],
      ['Clients', 7],
      ['Service lines', 7],
    ] as const) {
      const sh = wb.getWorksheet(name)!;
      const mine = anchors.filter((a) => a.name.startsWith(`${name} · `));
      // Six layers per view, and at least two views on every sheet.
      expect(mine.length).toBeGreaterThanOrEqual(2 * 6);
      expect(new Set(mine.map((a) => a.from[0]))).toEqual(new Set([width + 1]));
      expect(new Set(mine.map((a) => a.from[1]))).toEqual(new Set([0]));
      expect(new Set(mine.filter((a) => /· (Bar|Column|Line|Area)$/.test(a.name) && !a.name.includes('Monthly vs YTD')).map((a) => a.to))).toEqual(new Set([width + 6]));
      // The gap column is narrow and every figure column has one width.
      expect(sh.getColumn(width + 1).width).toBeLessThan(4);
      expect(new Set(Array.from({ length: width - 1 }, (_, i) => sh.getColumn(i + 2).width)).size).toBe(1);
      // Each chart starts on its table's head row (navy), right under its card's title bar on the heading row.
      for (const a of mine) {
        const head = sh.getCell(a.from[2] + 1, 1);
        expect((head.fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FF14305E');
        expect((sh.getCell(a.from[2], width + 2).fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FFEEF1F6');
      }
      // Every table's head row runs to the same last column: a narrower table's first column is merged across the room.
      for (let r = 1; r <= sh.rowCount; r++) {
        if ((sh.getCell(r, 1).fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb !== 'FF14305E') continue;
        expect((sh.getCell(r, width).fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FF14305E');
        expect(sh.getCell(r, width + 1).fill).toBeUndefined();
      }
    }
    // The P&L summary has three columns: its first spans A and B, its figures sit in C and D.
    const comp = rowOf(org, 1, 'P&L Composition · Organisation P&L summary') + 1;
    expect(org.getCell(comp, 3).value).toBe('Nov-26');
    expect(org.getCell(comp + 1, 2).isMerged).toBe(true);
  });

  it('bands the rows and rules light lines between rows and columns, the head navy and the total soft orange under a dark rule', async () => {
    const wb = await open(await misReportWorkbook(snap({ clients: withSales })));
    const cl = wb.getWorksheet('Clients')!;
    const total = rowOf(cl, 1, 'Total = firm EBITDA');
    const fill = (r: number, c: number) => (cl.getCell(r, c).fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb;
    const first = rowOf(cl, 1, 'Client 1');
    expect(fill(first + 1, 3)).toBe('FFF6F8FB');
    expect(fill(first + 2, 3)).toBeUndefined();
    const line = { style: 'thin', color: { argb: 'FFE6EAF0' } };
    expect(cl.getCell(first, 3).border).toMatchObject({ bottom: line, left: line, right: line });
    expect(fill(total, 3)).toBe('FFFDEEDD');
    expect(cl.getCell(total, 3).border.top).toEqual({ style: 'thin', color: { argb: 'FF14305E' } });
    // On the MIS sheet the rows are banded too, and the lines between the columns follow the view's head.
    const ws = wb.getWorksheet('MIS')!;
    expect((ws.getCell('C34').fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FFF6F8FB');
    expect(ws.getCell('C33').border.bottom).toEqual(line);
    const rules = (ws as unknown as { conditionalFormattings: Array<{ ref: string; rules: ExcelJS.ConditionalFormattingRule[] }> }).conditionalFormattings.flatMap((cf) => cf.rules.map((r) => ({ ref: cf.ref, rule: r as ExcelJS.ConditionalFormattingRule & { formulae: string[] } })));
    expect(rules.some((x) => x.rule.formulae[0] === 'LEN(C$32)>0' && x.rule.style?.border?.left?.color?.argb === 'FFE6EAF0')).toBe(true);
  });

  it('holds a formula in every figure that follows from its table, and says how each figure is worked out', async () => {
    const wb = await open(await misReportWorkbook(snap({ clients: withSales })));
    const org = wb.getWorksheet('Organisation')!;
    const top = rowOf(org, 1, 'P&L Composition · Organisation P&L summary');
    const at = (label: string) => {
      for (let r = top; r <= top + 12; r++) if (org.getCell(r, 1).value === label) return r;
      throw new Error(label);
    };
    const [rev, direct, oh, ebitda, other, dep, tax, pat] = ['Revenue', 'Direct costs', 'Overheads', 'EBITDA', 'Other income', 'Depreciation + Interest', 'Tax', 'PAT'].map(at);
    // The P&L summary is three columns in a four-column table, so its month figures sit in C.
    expect(org.getCell(ebitda, 3).value).toEqual({ formula: `C${rev}-C${direct}-C${oh}`, result: 2600000 });
    expect(org.getCell(pat, 3).value).toEqual({ formula: `C${ebitda}+C${other}-C${dep}-C${tax}`, result: 1930000 });
    // Clicking a figure says how it is worked out: an input message titled with the column and the row,
    // with the formula on its own line; the figure's cell takes any value.
    const dv = org.getCell(ebitda, 3).dataValidation;
    expect(dv).toMatchObject({ type: 'any', showInputMessage: true, promptTitle: 'Nov-26 · EBITDA' });
    expect(dv.prompt).toBe(`EBITDA = Revenue − Direct costs − Overheads.\n= C${rev}-C${direct}-C${oh}`);
    expect(org.getCell(rev, 3).value).toBe(4500000);
    expect(org.getCell(rev, 3).dataValidation.prompt).toMatch(/trial balance/);
    expect(org.getCell(rev, 3).dataValidation.prompt).not.toContain('\n');
    expect(org.getCell(ebitda, 3).note).toBeUndefined();
    expect(org.getCell('A2').value).toMatch(/Click a figure to see how it is worked out/);
    // Client EBITDA is revenue less staff cost less its share of other overheads, cell by cell, and the total adds the clients up.
    const cl = wb.getWorksheet('Clients')!;
    const totalRow = rowOf(cl, 1, 'Total = firm EBITDA');
    expect(cl.getCell(totalRow, 5).value).toEqual({ formula: `C${totalRow}+D${totalRow}`, result: 1900000 });
    expect(cl.getCell(totalRow, 6).value).toEqual({ formula: `B${totalRow}-E${totalRow}`, result: 2600000 });
    const prompts: string[] = [];
    cl.eachRow((row) => row.eachCell((c) => (c.dataValidation?.prompt ? prompts.push(c.dataValidation.prompt) : 0)));
    expect(prompts.some((n) => /not related to any specific client/.test(n))).toBe(true);
    // A KPI tile on the MIS sheet says how its figure is worked out too.
    expect(wb.getWorksheet('MIS')!.getCell('C8').dataValidation).toMatchObject({ promptTitle: 'Revenue', prompt: 'Revenue: income from operations for the month, from the trial balance.' });
  });

  it('labels only the slices of 5% or more on every client donut, the MIS sheet’s and the Clients sheet’s', async () => {
    // The client donut is each client's share, biggest first (owner, 10 Dec 2026). Client 8 brings in
    // about 1% of revenue, so its slice, the last of six, has no label on the ring, and its share stays
    // in the legend.
    const small: ClientRevenue = { ...withSales, rows: [...withSales.rows.slice(0, 5), { customer: 'Client 8', revenue: 45000, hours: 10, cost: 200000, margin: -155000 }] };
    const bytes = await misReportWorkbook(snap({ clients: { ...small, revenue: small.rows.reduce((t, r) => t + (r.revenue ?? 0), 0) } }), { views: { org: 'composition', clients: 'revenue', lines: 'revenue' } });
    const files = unzipSync(bytes);
    const donuts = Object.keys(files)
      .filter((f) => /^xl\/charts\/chart\d+\.xml$/.test(f))
      .map((f) => strFromU8(files[f]))
      .filter((x) => /<c:(doughnut|pie)Chart>/.test(x) && x.includes('<c:v>Client 8</c:v>') && x.includes('<c:v>45000</c:v>'));
    expect(donuts.length).toBeGreaterThanOrEqual(2);
    for (const x of donuts) {
      expect(x).toContain('<c:dLbl><c:idx val="5"/><c:delete val="1"/></c:dLbl>');
      expect(x).not.toMatch(/<c:idx val="[0-4]"\/><c:delete val="1"\/>/);
    }
  });

  it('colours a banded section by performance band: slices, bars, legend, row dots and the rule line (owner, 10 Dec 2026)', async () => {
    const bad: ClientRevenue = { ...withSales, rows: [...withSales.rows, { customer: 'Client 8', revenue: 400000, hours: 10, cost: 600000, margin: -200000 }] };
    const s = snap({ clients: { ...bad, revenue: bad.rows.reduce((t, r) => t + (r.revenue ?? 0), 0) } });
    const bytes = await misReportWorkbook(s, { views: { org: 'composition', clients: 'revenue', lines: 'revenue' } });
    const files = unzipSync(bytes);
    const charts = Object.keys(files)
      .filter((f) => /^xl\/charts\/chart\d+\.xml$/.test(f))
      .map((f) => strFromU8(files[f]));
    const fillOf = (x: string, idx: number) => new RegExp(`<c:dPt><c:idx val="${idx}"/>(?:<c:invertIfNegative val="0"/>)?<c:bubble3D val="0"/><c:spPr><a:solidFill><a:srgbClr val="([0-9A-F]{6})"/>`).exec(x)?.[1];
    // Client Revenue's donut has no band colours (owner, 10 Dec 2026): the six biggest clients in the
    // palette, then the two smallest as one grey "Others (2)" slice.
    const shareDonuts = charts.filter((x) => /<c:(doughnut|pie)Chart>/.test(x) && x.includes('<c:v>Others (2)</c:v>'));
    expect(shareDonuts.length).toBeGreaterThanOrEqual(2);
    for (const x of shareDonuts) {
      expect(fillOf(x, 0)).not.toBe('0B2A5B');
      expect(fillOf(x, 6)).toBe('B8BFCC');
    }
    // EBITDA by client: every bar in its client's band colour, the loss-making Client 8 in red.
    const ebitdaBars = charts.filter((x) => x.includes('<c:barChart>') && x.includes('<c:v>Client 8</c:v>') && x.includes('<c:v>Client 1</c:v>') && x.includes('<c:dPt>'));
    expect(ebitdaBars.length).toBeGreaterThan(0);
    for (const x of ebitdaBars) {
      expect(fillOf(x, 0)).toBe('0B2A5B');
      expect(fillOf(x, 7)).toBe('C0182F');
      expect(x).not.toContain('18A57F');
    }

    const wb = await open(bytes);
    const cl = wb.getWorksheet('Clients')!;
    const texts: string[] = [];
    // A merged run is read once, from its first cell.
    cl.eachRow((row) => row.eachCell((c) => (c.master.address === c.address ? texts.push(String(plain(c.value) ?? '')) : 0)));
    // Under each banded chart, how this month's bands were set.
    const rules = texts.filter((t) => t.includes('Bands this month: Good ≥') && t.includes('(the average across clients)'));
    expect(rules.length).toBe(4);
    // A banded row's name starts with a dot in its band's colour; its figures stay numbers.
    const row8 = rowOf(cl, 1, 'Client 8');
    const name = cl.getCell(row8, 1).value as ExcelJS.CellRichTextValue;
    expect(name.richText[0]).toMatchObject({ text: '● ', font: { color: { argb: 'FFC0182F' } } });
    expect(name.richText[1].text).toBe('Client 8');
    expect(typeof plain(cl.getCell(row8, 5).value)).toBe('number');
    const name1 = cl.getCell(rowOf(cl, 1, 'Client 1'), 1).value as ExcelJS.CellRichTextValue;
    expect(name1.richText[0].font?.color?.argb).toBe('FF0B2A5B');

    // The MIS sheet: the rule line under the Clients card follows the view on screen, a dot before each
    // banded row's name sits in the pad column, and both the dots and the legend take the band colours.
    const ws = wb.getWorksheet('MIS')!;
    const ruleCells: ExcelJS.Cell[] = [];
    ws.eachRow((row) => row.eachCell((c) => (c.master.address === c.address && !ws.getColumn(c.col).hidden && String(plain(c.value) ?? '').startsWith('Bands this month') ? ruleCells.push(c) : 0)));
    // One under the Clients card and one under the Service lines card, each a formula over the four views.
    expect(ruleCells).toHaveLength(2);
    const [clientRule, lineRule] = ruleCells.map((c) => c.value as { formula: string; result: string });
    expect(clientRule.formula).toMatch(/^CHOOSE\(/);
    expect(clientRule.result).toContain('(the average across clients)');
    expect(lineRule.result).toContain('(the average across service lines)');
    const dots: string[] = [];
    ws.eachRow((row) => row.eachCell((c) => (plain(c.value) === '●' ? dots.push(c.address) : 0)));
    expect(dots.length).toBeGreaterThanOrEqual(8);
    const cfs = (ws as unknown as { conditionalFormattings: Array<{ ref: string; rules: Array<{ formulae: string[]; style?: { font?: { color?: { argb?: string } } } }> }> }).conditionalFormattings;
    const banded = cfs.filter((cf) => cf.rules.some((r) => /="bad"$/.test(r.formulae[0])));
    // Per banded section: the row dots and the legend.
    expect(banded.length).toBe(4);
    for (const cf of banded) expect(cf.rules.find((r) => r.formulae[0].endsWith('="bad"'))?.style?.font?.color?.argb).toBe('FFC0182F');

    // Asked for as donuts (owner, 10 Dec 2026), EBITDA by client draws each client's share of the
    // profit in the palette, and Profitability % the margin ranges in their navy-to-red colours.
    const asDonut = unzipSync(await misReportWorkbook(s, { views: { org: 'composition', clients: 'ebitda', lines: 'pct' }, charts: { clients: 'donut', lines: 'donut' } }));
    const parts = Object.keys(asDonut)
      .filter((f) => /^xl\/charts\/chart\d+\.xml$/.test(f))
      .map((f) => strFromU8(asDonut[f]));
    expect(parts.some((x) => /<c:v>(Good|Average|Bad) · \d+ clients?<\/c:v>/.test(x))).toBe(false);
    const clientDonuts = parts.filter((x) => x.includes('<c:doughnutChart>') && x.includes('<c:v>Client 1</c:v>'));
    expect(clientDonuts.length).toBeGreaterThan(0);
    for (const x of clientDonuts) expect(fillOf(x, 0)).not.toBe('0B2A5B');
    const rangeDonuts = parts.filter((x) => x.includes('<c:doughnutChart>') && /<c:v>(50% and above|\d+% – \d+%|Loss) · \d+ (clients?|lines?)<\/c:v>/.test(x));
    expect(rangeDonuts.length).toBeGreaterThan(0);
    const RANGE = ['0B2A5B', '2F5D9E', '4A78B5', '93ADD3', 'C9D6EA', 'C0182F', 'B8BFCC'];
    for (const x of rangeDonuts) expect(RANGE).toContain(fillOf(x, 0));
  });

  it('has no cell notes anywhere, keeps every input message inside Excel’s limits, and keeps the pickers’ lists', async () => {
    const bytes = await misReportWorkbook(snap({ clients: withSales }));
    const files = unzipSync(bytes);
    // No comments part and no VML drawing: no red corners, no yellow boxes.
    expect(Object.keys(files).filter((f) => /comments\d*\.xml$|vmlDrawing/.test(f))).toEqual([]);
    for (const f of Object.keys(files).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))) expect(strFromU8(files[f])).not.toMatch(/<legacyDrawing\b/);
    const wb = await open(bytes);
    let messages = 0;
    let pickers = 0;
    for (const ws of wb.worksheets)
      ws.eachRow((row) =>
        row.eachCell((c) => {
          const dv = c.dataValidation;
          if (!dv) return;
          expect((dv.promptTitle ?? '').length).toBeLessThanOrEqual(32);
          expect((dv.prompt ?? '').length).toBeLessThanOrEqual(255);
          if (dv.type === 'list') pickers++;
          else if (dv.prompt) messages++;
        }),
      );
    // Every section sheet's figures explain themselves; the Chart view and Chart type pickers keep their lists.
    expect(messages).toBeGreaterThan(50);
    // (Three Chart view and three Chart type on the MIS sheet, then one Chart type per charted view: the
    // Organisation sheet's two views, then the four of each other section.)
    expect(pickers).toBe(3 + 3 + 2 + 4 + 4);
  });

  it('says what to upload instead of drawing a client view it has no figures for', async () => {
    const bytes = await misReportWorkbook(snap({ salary: null, clients: null }));
    const ws = (await open(bytes)).getWorksheet('MIS')!;
    expect(String(shown(ws, 'O33'))).toMatch(/entomo timesheet/);
  });

  it('adds Salary detail only when given the split, and handles a quiet month', async () => {
    expect((await open(await misReportWorkbook(snap()))).getWorksheet('Salary detail')).toBeUndefined();
    const splits: SalarySplit[] = [
      { rowId: null, kind: 'fte', edited: false, employeeId: 'e1', name: 'Person One', serviceLineId: 'ta', gross: 6000, timesheetHours: 10, bookedHours: 10, costPerHour: 600, cost: { 'Client One': 6000 }, unallocated: 0, flags: [] },
    ];
    const wb = await open(await misReportWorkbook(snap(), { splits, lineName: () => 'Talent Acquisition' }));
    expect(wb.worksheets.map((w) => w.name)).toEqual(['MIS', 'Organisation', 'Clients', 'Service lines', 'Salary detail']);
    expect(wb.getWorksheet('Salary detail')!.getCell('A2').value).toBe('Person One');
    const quiet = await open(await misReportWorkbook(snap({ notes: [], salary: null, previousPnl: null, kpis: { ...snap().kpis, previous: null } } as Partial<MisSnapshot>)));
    const ws = quiet.getWorksheet('MIS')!;
    const notes = rowShowing(ws, 'C', 'CFO Management Notes & Action Items');
    expect(ws.getCell(`F${notes}`).value).toBe('No CFO notes were accepted for this month.');
    expect(ws.getCell('C9').value).toBe('No earlier month');
  });

  it('picks the Indian grouping by size, with a plain one-section format for negatives', () => {
    expect(moneyFormat(4526384.37)).toBe('[>=10000000]##\\,##\\,##\\,##0.00;[>=100000]##\\,##\\,##0.00;#,##0.00');
    expect(moneyFormat(5, '₹')).toBe('[>=10000000]"₹"##\\,##\\,##\\,##0.00;[>=100000]"₹"##\\,##\\,##0.00;"₹"#,##0.00');
    expect(moneyFormat(-52416884.5)).toBe('##\\,##\\,##\\,##0.00');
    expect(moneyFormat(-452638.37)).toBe('##\\,##\\,##0.00');
    expect(moneyFormat(-99.5)).toBe('#,##0.00');
  });

  it('names the file after the firm and month', () => {
    expect(reportFileName(snap())).toBe('MIS Report Acme Advisory Nov-26.xlsx');
  });
});
