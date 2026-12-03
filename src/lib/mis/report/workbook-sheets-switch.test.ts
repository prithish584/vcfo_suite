// @vitest-environment node
import ExcelJS from 'exceljs';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { ClientRevenue, MisSnapshot } from '../model';
import { REPORT_SERIES } from './brand';
import { SWITCH_TYPES } from './charts';
import { misReportWorkbook, type ReportOptions } from './workbook';

/**
 * The section sheets' switchable charts (owner, 3 Dec 2026): every view's chart has a "Chart type"
 * dropdown in its heading row, helper cells in hidden columns, six stacked chart layers, and a heading
 * that says what the picked type leaves out. The firm and its figures are made up.
 */

const snap = (over: Partial<MisSnapshot> = {}) =>
  ({
    orgName: 'Sample Firm',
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
      heads: [
        { headId: 'h1', name: 'Salaries', type: 'direct', serviceLineId: null, amount: 1300000 },
        { headId: 'h2', name: 'Rent', type: 'overhead', serviceLineId: null, amount: 600000 },
      ],
      unmapped: [],
      lines: [
        { serviceLineId: 'a', code: 'A', name: 'Line A', revenue: 2500000, direct: 700000, directOverheads: 0, allocatedOverheads: 300000, ebitda: 1500000, ebitdaPct: 0.6 },
        { serviceLineId: 'b', code: 'B', name: 'Line B', revenue: 2000000, direct: 600000, directOverheads: 0, allocatedOverheads: 300000, ebitda: 1100000, ebitdaPct: 0.55 },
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
    clients: {
      source: 'tally',
      revenue: 4500000,
      rows: Array.from({ length: 5 }, (_, i) => ({ customer: `Client ${i + 1}`, revenue: 900000 - i * 100000, hours: 100 - i * 5, cost: 300000 - i * 20000, margin: 600000 - i * 80000 })),
    } as ClientRevenue,
    checks: [],
    notes: [],
    ...over,
  }) as unknown as MisSnapshot;

/** A month at a loss: costs above revenue, so EBITDA (a slice of the P&L composition) is negative. */
const loss = () => {
  const s = snap();
  return snap({ statement: { ...s.statement, revenue: 1000000, direct: 1300000, corporateOverheads: 600000, ebitda: -900000, ebitdaPct: -0.9, pbt: -920000, tax: 0, pat: -920000 } });
};

const isFormula = (v: ExcelJS.CellValue): v is ExcelJS.CellFormulaValue => !!v && typeof v === 'object' && 'formula' in v;
const shown = (v: ExcelJS.CellValue) => (isFormula(v) ? v.result : v);

type View = { heading: number; head: string; text: string; formula: string; dropdown: ExcelJS.Cell; card: number };

/**
 * Every view on a section sheet that has a chart: its heading row and the heading's text (column A),
 * its chart card's first column, the card title's text and formula, and its Chart type picker (the
 * card's last column, on the heading row).
 */
function viewsOf(ws: ExcelJS.Worksheet): View[] {
  const out: View[] = [];
  for (let r = 1; r <= ws.rowCount; r++)
    for (let c = 2; c <= 17; c++) {
      const cell = ws.getCell(r, c);
      if (cell.dataValidation?.type !== 'list') continue;
      const card = c - 4;
      const t = ws.getCell(r, card).value;
      out.push({ heading: r, head: String(shown(ws.getCell(r, 1).value)), text: String(shown(t)), formula: isFormula(t) ? t.formula : '', dropdown: cell, card });
    }
  return out;
}

async function build(s: MisSnapshot, opts: ReportOptions = {}) {
  const bytes = await misReportWorkbook(s, opts);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  return { bytes, wb };
}

/** Each chart placed on a section sheet, by its name in the drawing: where it starts and ends (0-based columns and rows). */
function placements(bytes: Uint8Array): Array<{ name: string; from: [number, number]; to: [number, number] }> {
  const files = unzipSync(bytes);
  const out: Array<{ name: string; from: [number, number]; to: [number, number] }> = [];
  for (const k of Object.keys(files).filter((f) => /^xl\/drawings\/drawing\d+\.xml$/.test(f))) {
    const xml = strFromU8(files[k]);
    for (const a of xml.split('<xdr:twoCellAnchor').slice(1)) {
      const raw = /<xdr:cNvPr [^>]*name="([^"]+)"/.exec(a)?.[1];
      const name = raw
        ?.replace(/&apos;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
      const from = /<xdr:from><xdr:col>(\d+)<\/xdr:col><xdr:colOff>-?\d+<\/xdr:colOff><xdr:row>(\d+)<\/xdr:row>/.exec(a);
      const to = /<xdr:to><xdr:col>(\d+)<\/xdr:col><xdr:colOff>-?\d+<\/xdr:colOff><xdr:row>(\d+)<\/xdr:row>/.exec(a);
      if (name && from && to) out.push({ name, from: [Number(from[1]), Number(from[2])], to: [Number(to[1]), Number(to[2])] });
    }
  }
  return out;
}

/**
 * The Organisation sheet's profit walk (its fourth view): its heading and dropdown, and what the
 * helper cells of a type read (their labels, or their figures, in row order).
 */
async function walkOf(s: MisSnapshot, opts: ReportOptions = {}) {
  const { bytes, wb } = await build(s, opts);
  const ws = wb.getWorksheet('Organisation')!;
  const walk = viewsOf(ws)[3];
  const t = absOf(walk.dropdown);
  const reads = (type: string, labels: boolean) => {
    const out: Array<{ row: number; value: ExcelJS.CellValue; result: unknown }> = [];
    ws.eachRow((row) =>
      row.eachCell((cell) => {
        const f = isFormula(cell.value) ? cell.value.formula : '';
        if (!f.startsWith(`IF(${t}="${type}",`) || f.endsWith('&"","")') !== labels) return;
        const ref = /\$([A-Z]+)\$(\d+)/.exec(f.slice(`IF(${t}="${type}",`.length))!;
        out.push({ row: Number(cell.row), value: ws.getCell(`${ref[1]}${ref[2]}`).value, result: shown(cell.value) });
      }),
    );
    return out.sort((a, b) => a.row - b.row);
  };
  return { bytes, ws, walk, reads: (type: string, labels: boolean) => reads(type, labels).map((x) => x.value), cached: (type: string) => reads(type, false).map((x) => x.result) };
}

/** The chart part placed under `name` in the drawings, by following the drawing's relationship to it. */
function chartNamed(bytes: Uint8Array, name: string): string {
  const files = unzipSync(bytes);
  const escaped = name.replace(/&/g, '&amp;');
  for (const k of Object.keys(files).filter((f) => /^xl\/drawings\/drawing\d+\.xml$/.test(f))) {
    const anchor = strFromU8(files[k])
      .split('<xdr:twoCellAnchor')
      .find((a) => a.includes(`name="${escaped}"`));
    if (!anchor) continue;
    const rid = /r:id="(rId\d+)"/.exec(anchor)![1];
    const rels = strFromU8(files[k.replace('drawings/', 'drawings/_rels/') + '.rels']);
    const target = new RegExp(`Id="${rid}"[^>]*Target="\\.\\./charts/(chart\\d+\\.xml)"`).exec(rels) ?? new RegExp(`Target="\\.\\./charts/(chart\\d+\\.xml)"[^>]*Id="${rid}"`).exec(rels);
    return strFromU8(files[`xl/charts/${target![1]}`]);
  }
  throw new Error(`No chart named ${name}`);
}

const SHEETS = ['Organisation', 'Clients', 'Service lines'];

/** A cell's address as the formulas write it, `$E$15`. */
const absOf = (cell: ExcelJS.Cell) => cell.address.replace(/^([A-Z]+)(\d+)$/, '$$$1$$$2');
const formulaOf = (cell: ExcelJS.Cell) => (isFormula(cell.value) ? cell.value.formula : '');

/** A view's cell legend of slices: the rows whose name cell (the column before the picker's) lists a slice, with the figure cell beside it (under the picker). */
function legendOf(ws: ExcelJS.Worksheet, v: View): Array<{ name: ExcelJS.Cell; figure: ExcelJS.Cell }> {
  const col = Number(v.dropdown.col) - 1;
  const rows: Array<{ name: ExcelJS.Cell; figure: ExcelJS.Cell }> = [];
  // The view's rows end at the next view's heading.
  const end = Math.min(...viewsOf(ws).map((x) => (x.heading > v.heading ? x.heading : Infinity)), v.heading + 40);
  for (let r = v.heading + 1; r < end; r++) {
    const name = ws.getCell(r, col);
    if (formulaOf(name).startsWith('IF(AND(OR(') && formulaOf(name).includes('"● "&')) rows.push({ name, figure: ws.getCell(r, col + 1) });
  }
  return rows;
}

describe('section sheets: switchable charts', () => {
  it('gives every view a Chart type dropdown of the six types, opening in the type the export was asked for', async () => {
    const { wb } = await build(snap());
    const defaults = (name: string) => viewsOf(wb.getWorksheet(name)!).map((v) => v.dropdown.value);
    // The paired Monthly vs YTD chart opens as columns; the other views in their natural type.
    expect(defaults('Organisation')).toEqual(['Column', 'Donut', 'Donut', 'Line']);
    expect(defaults('Clients')).toEqual(['Donut', 'Donut', 'Bar', 'Bar']);
    expect(defaults('Service lines')).toEqual(['Donut', 'Bar', 'Bar', 'Donut']);
    for (const name of SHEETS) {
      const ws = wb.getWorksheet(name)!;
      for (const v of viewsOf(ws)) {
        expect(v.dropdown.dataValidation.formulae).toEqual([`"${SWITCH_TYPES.join(',')}"`]);
        expect(v.dropdown.dataValidation.prompt).toBe('Pick how this chart is drawn: Donut, Pie, Bar, Column, Line or Area.');
        expect(v.dropdown.numFmt).toBe('@" ▾"');
        // The picker sits at the right of the chart card's title bar, after "▸ Change chart", on the heading row.
        expect(ws.getCell(v.heading, Number(v.dropdown.col) - 1).value).toBe('▸ Change chart');
        expect((ws.getCell(v.heading, v.card).fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FFEEF1F6');
      }
    }

    // A chart type chosen in the app is the default where it suits the view; Monthly vs YTD stays Column.
    const chosen = await build(snap(), { charts: { org: 'bar', clients: 'line', lines: 'donut' } });
    const picked = (name: string) => viewsOf(chosen.wb.getWorksheet(name)!).map((v) => v.dropdown.value);
    expect(picked('Organisation')).toEqual(['Column', 'Bar', 'Bar', 'Bar']);
    expect(picked('Clients')).toEqual(['Line', 'Line', 'Line', 'Line']);
    expect(picked('Service lines')).toEqual(['Donut', 'Donut', 'Donut', 'Donut']);
  });

  it('writes the helper formulas of every type over the dropdown, in hidden columns after the views’ figures', async () => {
    const { wb } = await build(snap());
    for (const name of SHEETS) {
      const ws = wb.getWorksheet(name)!;
      const formulas: string[] = [];
      ws.eachRow((row) =>
        row.eachCell((cell) => {
          if (Number(cell.col) >= 30 && isFormula(cell.value)) {
            formulas.push(cell.value.formula);
            expect(ws.getColumn(Number(cell.col)).hidden).toBe(true);
          }
        }),
      );
      for (const v of viewsOf(ws)) {
        const ref = `$${v.dropdown.address.replace(/(\d+)$/, '$$$1')}`;
        for (const type of SWITCH_TYPES) {
          expect(formulas.some((f) => f.startsWith(`IF(${ref}="${type}",$`) && f.endsWith('&"","")'))).toBe(true);
          expect(formulas.some((f) => f.startsWith(`IF(${ref}="${type}",`) && f.endsWith('NA())'))).toBe(true);
        }
        expect(formulas.some((f) => f.startsWith(`IF(${ref}="Donut",IF(AND(ISNUMBER(`))).toBe(true);
      }
    }
    // Monthly vs YTD has two series: Pie draws the month only, so the YTD column of its Pie block is #N/A.
    expect(
      (() => {
        const org = wb.getWorksheet('Organisation')!;
        let na = 0;
        org.eachRow((row) => row.eachCell((cell) => (isFormula(cell.value) && cell.value.formula === 'NA()' ? na++ : 0)));
        return na;
      })(),
    ).toBeGreaterThan(0);
  });

  it('stacks six layers per view in its card, from the row under the title bar: Donut and Pie beside the legend, the others across the card', async () => {
    const { bytes, wb } = await build(snap());
    const all = placements(bytes);
    for (const name of SHEETS) {
      const ws = wb.getWorksheet(name)!;
      const views = viewsOf(ws);
      const mine = all.filter((p) => p.name.startsWith(`${name} · `));
      expect(mine).toHaveLength(views.length * SWITCH_TYPES.length);
      for (const v of views) {
        const label = /^(.*?)(?: · .*)?$/.exec(v.head)![1];
        const layers = mine.filter((p) => p.name.startsWith(`${name} · ${label} · `));
        expect(layers.map((p) => p.name.slice(`${name} · ${label} · `.length)).sort()).toEqual([...SWITCH_TYPES].sort());
        // Every layer starts on the row under the title bar (0-based row = the heading's 1-based row), in
        // the card's first column, and all end on one row.
        for (const p of layers) {
          expect(p.from).toEqual([v.card - 1, v.heading]);
          expect(p.to[1]).toBe(layers[0].to[1]);
        }
        // The legend's name column is the one before the picker's; Donut and Pie stop where it starts. The
        // others take the full card, except on Monthly vs YTD, whose legend names its series for every type.
        const legendCol = Number(v.dropdown.col) - 1;
        const round = layers.filter((p) => /· (Donut|Pie)$/.test(p.name));
        const flat = layers.filter((p) => !round.includes(p));
        expect(round).toHaveLength(2);
        for (const p of round) expect(p.to[0]).toBe(legendCol - 1);
        for (const p of flat) expect(p.to[0]).toBe(label === 'Monthly vs YTD' ? legendCol - 1 : legendCol + 1);
        // The slices are placed last, on top.
        expect(Math.min(...round.map((p) => mine.indexOf(p)))).toBeGreaterThan(Math.max(...flat.map((p) => mine.indexOf(p))));
      }
      // No chart covers any dropdown.
      for (const v of views)
        for (const p of mine) {
          const col = Number(v.dropdown.col) - 1;
          const row = v.heading - 1;
          expect(col >= p.from[0] && col <= p.to[0] && row >= p.from[1] && row < p.to[1]).toBe(false);
        }
    }
  });

  it('lists each slice beside Donut and Pie in its colour with its share (a margin’s own value), only while one of them is picked', async () => {
    const { wb } = await build(snap());
    const org = wb.getWorksheet('Organisation')!;
    const composition = viewsOf(org)[1];
    const t = absOf(composition.dropdown);
    const rows = legendOf(org, composition);
    // Opened as a Donut: the three slices, each name in its slice's colour, each share of the three.
    expect(rows.map((x) => shown(x.name.value))).toEqual(['● Direct costs', '● Overheads', '● EBITDA']);
    expect(rows.map((x) => x.name.font.color?.argb)).toEqual([`FF${REPORT_SERIES[3]}`, `FF${REPORT_SERIES[1]}`, `FF${REPORT_SERIES[0]}`]);
    const shares = rows.map((x) => shown(x.figure.value) as number);
    expect(shares[0]).toBeCloseTo(1300000 / 4500000, 6);
    expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(rows[0].figure.numFmt).toBe('0.00%');
    for (const x of rows) {
      expect(formulaOf(x.name)).toContain(`OR(${t}="Donut",${t}="Pie")`);
      expect(formulaOf(x.figure)).toContain('SUMIF(');
    }
    // A view opened as bars has the same legend, showing nothing until Donut or Pie is picked.
    const clients = wb.getWorksheet('Clients')!;
    const ebitda = viewsOf(clients)[2];
    expect(ebitda.dropdown.value).toBe('Bar');
    const quiet = legendOf(clients, ebitda);
    expect(quiet.length).toBeGreaterThan(0);
    for (const x of quiet) expect(shown(x.name.value) ?? '').toBe('');

    // Margins as a donut: each slice is labelled with its own margin, not a share.
    const margins = await build(snap(), { charts: { lines: 'donut' } });
    const lines = margins.wb.getWorksheet('Service lines')!;
    const marginRows = viewsOf(lines)
      .map((v) => legendOf(lines, v))
      .find((r) => r.some((x) => x.figure.numFmt === '0.00"%"'))!;
    expect(marginRows.map((x) => x.figure.numFmt)).toEqual(marginRows.map(() => '0.00"%"'));
    expect(marginRows.map((x) => shown(x.figure.value))).toEqual(expect.arrayContaining([60, 55]));
  });

  it('names Monthly vs YTD’s rings beside its Donut with each figure, and its two series beside the other types', async () => {
    const { wb } = await build(snap());
    const org = wb.getWorksheet('Organisation')!;
    const mvy = viewsOf(org)[0];
    const t = absOf(mvy.dropdown);
    const month = String(org.getCell(2, 19).value);
    const col = Number(mvy.dropdown.col) - 1;
    const cells: ExcelJS.Cell[] = [];
    for (let r = mvy.heading + 1; r <= mvy.heading + 12; r++) if (isFormula(org.getCell(r, col).value)) cells.push(org.getCell(r, col));
    const [inner, outer] = cells;
    // Opened as columns: the two series on two lines, in their colours.
    expect([shown(inner.value), shown(outer.value)]).toEqual([`■ ${month}`, '■ YTD avg']);
    expect([inner.font.color?.argb, outer.font.color?.argb]).toEqual([`FF${REPORT_SERIES[1]}`, `FF${REPORT_SERIES[2]}`]);
    expect(Number(outer.row)).toBe(Number(inner.row) + 1);
    // As a Donut the same two lines name the rings; as a Pie, the month only.
    expect(formulaOf(inner)).toBe(`IF(${t}="Donut","● Inner ring: ${month}",IF(${t}="Pie","● ${month}","■ ${month}"))`);
    expect(formulaOf(outer)).toContain(`IF(${t}="Donut",IF(COUNTIF(`);
    expect(formulaOf(outer)).toContain('"● Outer ring: YTD avg"');
    // Each item follows: its name with the month's figure beside it (Donut and Pie), and the YTD average's under that (Donut only).
    const first = Number(inner.row) + 2;
    expect(formulaOf(org.getCell(first, col))).toContain('"● "&');
    expect(formulaOf(org.getCell(first, col + 1)).startsWith(`IF(AND(OR(${t}="Donut",${t}="Pie"),`)).toBe(true);
    expect(formulaOf(org.getCell(first + 1, col + 1)).startsWith(`IF(AND(${t}="Donut",`)).toBe(true);
    expect(org.getCell(first, col + 1).font.color?.argb).toBe(`FF${REPORT_SERIES[1]}`);
    expect(org.getCell(first + 1, col + 1).font.color?.argb).toBe(`FF${REPORT_SERIES[2]}`);
  });

  it('draws how revenue and other income were used as the profit walk’s Donut and Pie, and leaves a loss out', async () => {
    const { walk, reads } = await walkOf(snap());
    expect(walk.head.startsWith('Profit Contribution')).toBe(true);
    for (const type of ['Donut', 'Pie']) {
      expect(reads(type, true)).toEqual(['Direct costs', 'Overheads', 'Depreciation + Interest', 'Tax', 'PAT']);
      // Direct costs, overheads, depreciation and interest, tax and PAT add up to revenue and other income.
      expect(reads(type, false)).toEqual([1300000, 600000, 60000, 650000, 1930000]);
    }
    // Bar, Column, Line and Area keep the walk's eight steps.
    for (const type of ['Bar', 'Column', 'Line', 'Area']) expect(reads(type, true)).toEqual(['Revenue', 'Direct', 'Overheads', 'EBITDA', 'Other income', 'Dep + Int', 'Tax', 'PAT']);

    // At a loss PAT is below zero, and the heading's check reads the slices, so Donut and Pie say "positive items only".
    const lossy = await walkOf(loss());
    expect(lossy.reads('Donut', false)).toEqual([1300000, 600000, 60000, 0, -920000]);
    const [, c1, r1, , r2] = /COUNTIF\(\$([A-Z]+)\$(\d+):\$([A-Z]+)\$(\d+),"<0"\)/.exec(lossy.walk.formula)!;
    const checked = Array.from({ length: Number(r2) - Number(r1) + 1 }, (_, i) => lossy.ws.getCell(`${c1}${Number(r1) + i}`).value);
    expect(checked).toEqual([1300000, 600000, 60000, 0, -920000]);
  });

  it('draws the profit walk as the app does: Bar and Column of each step’s signed amount, Line and Area of the running figure', async () => {
    const signed = [4500000, -1300000, -600000, 2600000, 40000, -60000, -650000, 1930000];
    const running = [4500000, 3200000, 2600000, 2600000, 2640000, 2580000, 1930000, 1930000];
    // Opened as a line (its natural type).
    const asLine = await walkOf(snap());
    expect(asLine.walk.dropdown.value).toBe('Line');
    for (const type of ['Bar', 'Column']) expect(asLine.reads(type, false)).toEqual(signed);
    for (const type of ['Line', 'Area']) expect(asLine.reads(type, false)).toEqual(running);
    expect(asLine.cached('Line')).toEqual(running);
    // Opened as bars: the same cells, and Bar caches the signed amounts, each in its own format, minus-safe.
    const asBar = await walkOf(snap(), { charts: { org: 'bar' } });
    expect(asBar.walk.dropdown.value).toBe('Bar');
    for (const type of ['Bar', 'Column']) expect(asBar.reads(type, false)).toEqual(signed);
    for (const type of ['Line', 'Area']) expect(asBar.reads(type, false)).toEqual(running);
    expect(asBar.cached('Bar')).toEqual(signed);
    // The negative bars (Direct, Overheads, Dep + Int, Tax) have their labels inside the bar, near zero.
    const bar = chartNamed(asBar.bytes, 'Organisation · Profit Contribution · Bar');
    const inside = [...bar.matchAll(/<c:dLbl><c:idx val="(\d+)"\/>((?:(?!<\/c:dLbl>).)*)<\/c:dLbl>/g)].filter((x) => x[2].includes('<c:dLblPos val="inBase"/>')).map((x) => Number(x[1]));
    expect(inside).toEqual([1, 2, 5, 6]);
    expect(bar).toContain('<c:pt idx="1"><c:v>-1300000</c:v></c:pt>');
  });

  it('says in the chart card’s title what a picked type leaves out: items below zero for Donut and Pie, the YTD average for Pie on Monthly vs YTD', async () => {
    const { wb } = await build(snap());
    const org = viewsOf(wb.getWorksheet('Organisation')!);
    const [mvy, composition] = org;
    const t = (v: View) => `$${v.dropdown.address.replace(/(\d+)$/, '$$$1')}`;
    // Monthly vs YTD names the month that Pie draws, from the hidden series name.
    const month = String(wb.getWorksheet('Organisation')!.getCell(2, 19).value);
    expect(mvy.head).toBe('Monthly vs YTD');
    expect(mvy.text).toBe(`${month} against the year`);
    expect(mvy.formula).toContain(`"${month} against the year"&IF(${t(mvy)}="Pie"," · ${month} only","")&`);
    expect(mvy.formula).toContain('" · positive items only"');
    // Nothing is below zero this month, so the donut's heading is the plain text, by formula.
    expect(composition.head).toBe('P&L Composition · Organisation P&L summary');
    expect(composition.text).toBe('Where the revenue went');
    expect(composition.formula.startsWith(`"Where the revenue went"&IF(AND(OR(${t(composition)}="Donut",${t(composition)}="Pie"),COUNTIF(`)).toBe(true);
    expect(composition.formula).toContain('"<0")>0)," · positive items only","")');

    // At a loss EBITDA is below zero: the donut leaves it out and says so, while its Bar figures keep it.
    const lossBook = (await build(loss())).wb;
    const ws = lossBook.getWorksheet('Organisation')!;
    const comp = viewsOf(ws)[1];
    expect(comp.dropdown.value).toBe('Donut');
    expect(comp.text).toBe('Where the revenue went · positive items only');
    const ref = t(comp);
    const results = (type: string) => {
      const out: unknown[] = [];
      ws.eachRow((row) =>
        row.eachCell((cell) => (isFormula(cell.value) && cell.value.formula.startsWith(`IF(${ref}="${type}",`) && !cell.value.formula.endsWith('&"","")') ? out.push(cell.value.result) : 0)),
      );
      return out;
    };
    expect(results('Donut')).toContainEqual({ error: '#N/A' });
    expect(results('Donut').filter((x) => typeof x === 'number' && x < 0)).toEqual([]);
    // Bar is not picked, so it caches #N/A, but its formulas read the signed figures, which include the loss.
    const figures: number[] = [];
    ws.eachRow((row) => row.eachCell((cell) => (Number(cell.col) >= 18 && Number(cell.col) < 30 && typeof cell.value === 'number' ? figures.push(cell.value) : 0)));
    expect(figures).toContain(-900000);
  });
});
