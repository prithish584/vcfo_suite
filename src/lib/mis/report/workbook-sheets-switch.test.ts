// @vitest-environment node
import ExcelJS from 'exceljs';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { ClientRevenue, MisSnapshot } from '../model';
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

type FormulaValue = { formula: string; result?: unknown };
const isFormula = (v: ExcelJS.CellValue): v is FormulaValue => !!v && typeof v === 'object' && 'formula' in v;
const shown = (v: ExcelJS.CellValue) => (isFormula(v) ? v.result : v);

type View = { heading: number; text: string; formula: string; dropdown: ExcelJS.Cell };

/** Every view on a section sheet that has a chart: its heading row, the heading's text and formula, and its dropdown cell. */
function viewsOf(ws: ExcelJS.Worksheet): View[] {
  const out: View[] = [];
  for (let r = 1; r <= ws.rowCount; r++)
    for (let c = 2; c <= 12; c++) {
      const cell = ws.getCell(r, c);
      if (cell.dataValidation?.type !== 'list') continue;
      const h = ws.getCell(r, 1).value;
      out.push({ heading: r, text: String(shown(h)), formula: isFormula(h) ? h.formula : '', dropdown: cell });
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

const SHEETS = ['Organisation', 'Clients', 'Service lines'];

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
        expect(v.dropdown.numFmt).toBe('@"   ▾"');
        // The words "Chart type" sit just before the box, in the heading row.
        expect(ws.getCell(v.heading, Number(v.dropdown.col) - 1).value).toBe('Chart type');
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

  it('stacks six layers per view in one box, from the row under the dropdown', async () => {
    const { bytes, wb } = await build(snap());
    const all = placements(bytes);
    for (const name of SHEETS) {
      const ws = wb.getWorksheet(name)!;
      const views = viewsOf(ws);
      const mine = all.filter((p) => p.name.startsWith(`${name} · `));
      expect(mine).toHaveLength(views.length * SWITCH_TYPES.length);
      for (const v of views) {
        const label = /^(.*?)(?: · .*)?$/.exec(v.text)![1];
        const layers = mine.filter((p) => p.name.startsWith(`${name} · ${label} · `));
        expect(layers.map((p) => p.name.slice(`${name} · ${label} · `.length)).sort()).toEqual([...SWITCH_TYPES].sort());
        for (const p of layers) {
          expect(p.from).toEqual(layers[0].from);
          expect(p.to).toEqual(layers[0].to);
        }
        // The chart starts on the row under the heading (0-based row = the heading's 1-based row), at the "Chart type" column.
        expect(layers[0].from).toEqual([Number(v.dropdown.col) - 2, v.heading]);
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

  it('says in the heading what a picked type leaves out: items below zero for Donut and Pie, the YTD average for Pie on Monthly vs YTD', async () => {
    const { wb } = await build(snap());
    const org = viewsOf(wb.getWorksheet('Organisation')!);
    const [mvy, composition] = org;
    const t = (v: View) => `$${v.dropdown.address.replace(/(\d+)$/, '$$$1')}`;
    // Monthly vs YTD names the month that Pie draws, from the hidden series name.
    const month = String(wb.getWorksheet('Organisation')!.getCell(2, 19).value);
    expect(mvy.text).toBe('Monthly vs YTD');
    expect(mvy.formula).toContain(`"Monthly vs YTD"&IF(${t(mvy)}="Pie"," · ${month} only","")&`);
    expect(mvy.formula).toContain('" · positive items only"');
    // Nothing is below zero this month, so the donut's heading is the plain text, by formula.
    expect(composition.text).toBe('P&L Composition · Organisation P&L summary');
    expect(composition.formula.startsWith(`"P&L Composition · Organisation P&L summary"&IF(AND(OR(${t(composition)}="Donut",${t(composition)}="Pie"),COUNTIF(`)).toBe(true);
    expect(composition.formula).toContain('"<0")>0)," · positive items only","")');

    // At a loss EBITDA is below zero: the donut leaves it out and says so, while its Bar figures keep it.
    const lossBook = (await build(loss())).wb;
    const ws = lossBook.getWorksheet('Organisation')!;
    const comp = viewsOf(ws)[1];
    expect(comp.dropdown.value).toBe('Donut');
    expect(comp.text).toBe('P&L Composition · Organisation P&L summary · positive items only');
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
