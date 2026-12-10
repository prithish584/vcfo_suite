// @vitest-environment node
import ExcelJS from 'exceljs';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { ClientRevenue, MisSnapshot } from '../model';
import { misReportWorkbook } from './workbook';

/**
 * The MIS sheet's switchable charts (owner, 3 Dec 2026): each card has a "Chart type" box beside its
 * "Chart view" box, and its chart is a stack of transparent layers, one per type, fed by helper cells
 * that hold figures only for the picked view and type. Invented figures only.
 */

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
    kpis: { revenue: 4500000, ebitda: 2600000, ebitdaPct: 0.578, pat: 1930000, cashClosing: 19000000, previous: null },
    previousPnl: null,
    salary: null,
    checks: [],
    notes: [],
    ...over,
  }) as unknown as MisSnapshot;

/** Five clients from a sales file; the last one costs more than it brings in. */
const clients: ClientRevenue = {
  source: 'tally',
  revenue: 4500000,
  rows: [
    { customer: 'Client One', revenue: 1500000, hours: 90, cost: 400000, margin: 1100000 },
    { customer: 'Client Two', revenue: 1200000, hours: 80, cost: 350000, margin: 850000 },
    { customer: 'Client Three', revenue: 900000, hours: 70, cost: 300000, margin: 600000 },
    { customer: 'Client Four', revenue: 700000, hours: 60, cost: 250000, margin: 450000 },
    { customer: 'Client Five', revenue: 200000, hours: 120, cost: 500000.5, margin: -300000.5 },
  ],
};

async function open(bytes: Uint8Array) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  return wb;
}

/** A cell's formula and cached result (exceljs reads a formula cell back as { formula, result }). */
const formulaOf = (ws: ExcelJS.Worksheet, ref: string) => ws.getCell(ref).value as { formula: string; result?: unknown };

/** The MIS sheet's chart anchors in drawing order: name, corners (0-based) and the chart part's XML. */
function misLayers(bytes: Uint8Array) {
  const files = unzipSync(bytes);
  const drawing = Object.keys(files)
    .filter((f) => /^xl\/drawings\/drawing\d+\.xml$/.test(f))
    .map((f) => ({ f, xml: strFromU8(files[f]) }))
    .find((d) => d.xml.includes('name="SBC"'))!;
  const rels = strFromU8(files[drawing.f.replace('drawings/', 'drawings/_rels/') + '.rels']);
  const tags: string[] = rels.match(/<Relationship\b[^>]*>/g) ?? [];
  const target = (rid: string) => /Target="\.\.\/charts\/(chart\d+\.xml)"/.exec(tags.find((t) => t.includes(`Id="${rid}"`))!)![1];
  return [...drawing.xml.matchAll(/<xdr:twoCellAnchor[^>]*>([\s\S]*?)<\/xdr:twoCellAnchor>/g)].map((m) => {
    const a = m[1];
    const corner = (tag: string) => {
      const c = new RegExp(`<xdr:${tag}><xdr:col>(\\d+)</xdr:col><xdr:colOff>\\d+</xdr:colOff><xdr:row>(\\d+)</xdr:row>`).exec(a)!;
      return { col: Number(c[1]), row: Number(c[2]) };
    };
    const name = /cNvPr id="\d+" name="([^"]+)"/.exec(a)![1].replace(/&amp;/g, '&');
    const xml = strFromU8(files[`xl/charts/${target(/r:id="(rId\d+)"/.exec(a)![1])}`]);
    return { name, from: corner('from'), to: corner('to'), xml };
  });
}

/** A range such as 'MIS'!$BH$3:$BH$9 as its first cell, BH3. */
const firstCell = (f: string) =>
  /\$([A-Z]+)\$(\d+):/
    .exec(f.replace(/&apos;/g, "'"))!
    .slice(1)
    .join('');
/** The value range of a layer's first series. */
const valuesOf = (xml: string) => firstCell(/<c:val><c:numRef><c:f>([^<]+)<\/c:f>/.exec(xml)![1]);

/** The three cards' "Chart type" pickers in their chart cards' title bars (row 13), left to right. */
function typeBoxes(ws: ExcelJS.Worksheet): string[] {
  const out: string[] = [];
  ws.getRow(13).eachCell((c) => {
    if (c.dataValidation?.promptTitle === 'Chart type' && !out.includes(c.address)) out.push(c.address);
  });
  return out;
}

const TYPES = ['Donut', 'Pie', 'Bar', 'Column', 'Line', 'Area'];

/** A month at a loss: costs above revenue, so EBITDA (a slice of the P&L composition) is negative. */
const loss = () => {
  const s = snap();
  return snap({ statement: { ...s.statement, revenue: 1000000, direct: 1300000, corporateOverheads: 600000, ebitda: -900000, ebitdaPct: -0.9, pbt: -920000, tax: 0, pat: -920000 } });
};

describe('MIS sheet: switchable charts', () => {
  it('puts the Chart type picker in each chart card’s title bar, drawn as a button, opening in the type the export asked for', async () => {
    const bytes = await misReportWorkbook(snap({ clients }), { views: { org: 'mvy', clients: 'revenue', lines: 'pct' }, charts: { clients: 'bar', lines: 'donut' } });
    const ws = (await open(bytes)).getWorksheet('MIS')!;
    const boxes = typeBoxes(ws);
    expect(boxes).toHaveLength(3);
    // Monthly vs YTD opens as columns (its natural type); the others as asked.
    expect(boxes.map((a) => ws.getCell(a).value)).toEqual(['Column', 'Bar', 'Donut']);
    for (const a of boxes) {
      const box = ws.getCell(a);
      // A button: white, a medium brand-blue outline, bold brand-blue "Column ▾", with the six types in the owner's order.
      expect(box.numFmt).toBe('@" ▾"');
      expect((box.fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FFFFFFFF');
      expect(box.border.top).toEqual({ style: 'medium', color: { argb: 'FF625BFF' } });
      expect(box.font).toMatchObject({ bold: true, color: { argb: 'FF625BFF' } });
      expect(box.dataValidation.formulae).toEqual([`"${TYPES.join(',')}"`]);
      expect(box.dataValidation.showInputMessage).toBe(true);
      // "▸ Change chart" sits just left of the box on the title bar's pale fill, and the box stays editable on the protected sheet.
      const label = ws.getCell(Number(box.row), Number(box.col) - 1);
      expect(label.value).toBe('▸ Change chart');
      expect((label.fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FFEEF1F6');
      expect(box.protection?.locked).toBe(false);
    }
    // The title bar starts with the chart's title, on the same pale fill.
    expect((ws.getCell('C13').fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FFEEF1F6');
    expect(String((ws.getCell('C13').value as { result?: string }).result)).toMatch(/^Nov-26 against the year/);
    // Nothing on the Chart view row but the words and the view's box.
    ws.getRow(12).eachCell((c) => expect(c.value).not.toBe('Chart type'));
    // The Chart view boxes stay editable too, and the old hint is gone.
    for (const a of ['D12', 'R12', 'AD12']) expect(ws.getCell(a).protection?.locked).toBe(false);
    ws.eachRow((row) => row.eachCell((c) => expect(c.value).not.toBe('Chart type: right-click the chart')));
    // Protected with no password: the charts are locked in place, every cell can still be selected.
    const sheet = strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']);
    const protection = /<sheetProtection\b[^>]*\/>/.exec(sheet)![0];
    expect(protection).toContain('sheet="1"');
    expect(protection).toContain('objects="1"');
    expect(protection).not.toContain('selectLockedCells="1"');
    expect(protection).not.toContain('hashValue');
  });

  it('stacks each card’s layers in one box: one stack of six per view, the amount views’ Donut and Pie beside the legend', async () => {
    const layers = misLayers(await misReportWorkbook(snap({ clients }), { charts: { org: 'bar' } }));
    const org = layers.filter((l) => l.name.startsWith('Organisation level · '));
    // One stack per view, so each layer's ranges hold exactly that view's points. The Organisation level
    // shows two views (owner, 10 Dec 2026), so Cost Structure and Profit Contribution have no stack.
    const stacks = [...new Set(org.map((l) => l.name.split(' · ')[1]))];
    expect(stacks.sort()).toEqual(['Monthly vs YTD', 'P&L Composition']);
    expect(org).toHaveLength(12);
    for (const st of stacks)
      expect(
        org
          .filter((l) => l.name.split(' · ')[1] === st)
          .map((l) => l.name.split(' · ')[2])
          .sort(),
      ).toEqual([...TYPES].sort());
    // Every layer starts in the same cell, under the card's title bar, and ends on the same row.
    expect(new Set(org.map((l) => `${l.from.col},${l.from.row},${l.to.row}`)).size).toBe(1);
    expect(org[0].from).toEqual({ col: 2, row: 13 });
    // Donut and Pie stop before the legend's columns; every other layer spans the card.
    const narrow = org.filter((l) => /· (Donut|Pie)$/.test(l.name));
    // (0-based edges: the legend starts in column I, the card's last table column is K.)
    // (A Donut and a Pie for each of the two views.)
    expect(narrow.map((l) => l.to.col)).toEqual([8, 8, 8, 8]);
    // The P&L composition's three points fill its layers' ranges: three rows, not the longest view's.
    const comp = layers.find((l) => l.name === 'Organisation level · P&L Composition · Column')!;
    expect(comp.xml).toMatch(/<c:val><c:numRef><c:f>&apos;MIS&apos;!\$[A-Z]+\$3:\$[A-Z]+\$5<\/c:f>/);
    expect(new Set(org.filter((l) => !narrow.includes(l)).map((l) => l.to.col))).toEqual(new Set([11]));
    // The slices are stacked last, on top.
    const firstRound = org.findIndex((l) => /· (Donut|Pie)$/.test(l.name));
    expect(org.slice(firstRound).every((l) => /· (Donut|Pie)$/.test(l.name))).toBe(true);
    // The client card has a stack for the margin view of its own, whose Donut draws the margin ranges
    // (owner, 10 Dec 2026), so its slices are labelled with their share, not a margin.
    const pct = layers.find((l) => l.name === 'Client level · Client Profitability % · Donut')!;
    expect(pct.xml).toContain('<c:showPercent val="1"/>');
    expect(pct.xml).not.toContain('<c:showVal val="1"/>');
    expect(layers.some((l) => l.name.startsWith('Client level · EBITDA by Client · '))).toBe(true);
  });

  it('draws every layer without fill, title, legend or value axis, and shows #N/A as an empty cell', async () => {
    const layers = misLayers(await misReportWorkbook(snap({ clients }), { charts: { org: 'bar' } }));
    const charts = layers.filter((l) => / · (Donut|Pie|Bar|Column|Line|Area)$/.test(l.name));
    expect(charts.length).toBeGreaterThanOrEqual(3 * 2 * 6);
    for (const { xml } of charts) {
      expect(xml).toContain('<c:autoTitleDeleted val="1"/>');
      // Gaps, or spans where the layer draws a line (LibreOffice draws an all-#N/A line as zeros when blanks are gaps).
      expect(xml).toContain(`</c:plotArea><c:plotVisOnly val="0"/><c:dispBlanksAs val="${/<c:lineChart>/.test(xml) ? 'span' : 'gap'}"/>`);
      expect(xml).toContain('<c16r3:dispNaAsBlank val="1"/>');
      expect(xml).toContain('</c:chart><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>');
      expect(xml).not.toContain('<c:legend>');
      expect(xml).not.toContain('<c:majorGridlines>');
      if (/<c:valAx>/.test(xml)) expect(xml).toMatch(/<c:valAx><c:axId val="\d+"\/><c:scaling><c:orientation val="minMax"\/><\/c:scaling><c:delete val="1"\/>/);
    }
    // An amount view's labels take each helper cell's own format, so a negative keeps its minus sign.
    // EBITDA by Client has one client below zero (Client Five costs more than it brings in).
    const ebitdaBar = layers.find((l) => l.name === 'Client level · EBITDA by Client · Bar')!;
    expect(ebitdaBar.xml).toMatch(/<\/c:dLbl><c:numFmt formatCode="[^"]+" sourceLinked="1"\/>/);
    // A negative bar's label sits inside it at its base, clear of the category names.
    expect(ebitdaBar.xml).toMatch(/<c:dLbl><c:idx val="4"\/><c:numFmt formatCode="[^"]+" sourceLinked="1"\/>.*?<c:dLblPos val="inBase"\/>/);
  });

  it('feeds each layer from helper cells that hold figures only while its view and its type are picked', async () => {
    // A month at a loss, so P&L Composition's EBITDA slice is below zero.
    const bytes = await misReportWorkbook(loss(), { views: { org: 'composition', clients: 'cost', lines: 'revenue' }, charts: { org: 'bar' } });
    const ws = (await open(bytes)).getWorksheet('MIS')!;
    const layers = misLayers(bytes);
    const typeCell = typeBoxes(ws)[0].replace(/([A-Z]+)(\d+)/, '$$$1$$$2');
    // The composition's Bar layer reads a helper that holds the gate cell's figure only while Bar is picked.
    const bar = valuesOf(layers.find((l) => l.name === 'Organisation level · P&L Composition · Bar')!.xml);
    const helper = formulaOf(ws, bar);
    expect(helper.formula).toMatch(new RegExp(`^IF\\(${typeCell.replace(/\$/g, '\\$')}="Bar",\\$[A-Z]+\\$\\d+,NA\\(\\)\\)$`));
    // The composition is on screen and opens as bars, so its Bar helpers cache the figures.
    expect(helper.result).toBe(1300000);
    // The gate cell holds the switched figure only while the composition (the first view) is on screen.
    const gate = /,(\$[A-Z]+\$\d+),NA/.exec(helper.formula)![1].replace(/\$/g, '');
    expect(formulaOf(ws, gate).formula).toMatch(/^IF\(\$[A-Z]+\$1=1,\$[A-Z]+\$\d+,NA\(\)\)$/);
    // Its Line helpers cache #N/A until Line is picked.
    const line = formulaOf(ws, valuesOf(layers.find((l) => l.name === 'Organisation level · P&L Composition · Line')!.xml));
    expect(line.result).toEqual({ error: '#N/A' });
    // Donut and Pie take only the figures above zero, and name the composition's three slices.
    const compDonut = layers.find((l) => l.name === 'Organisation level · P&L Composition · Donut')!.xml;
    const donut = formulaOf(ws, valuesOf(compDonut));
    expect(donut.formula).toContain('>0');
    const cats = /<c:cat><c:strRef><c:f>([^<]+)<\/c:f>/.exec(compDonut)![1].replace(/&apos;/g, "'");
    const [, catCol, catFirst, catLast] = /\$([A-Z]+)\$(\d+):\$[A-Z]+\$(\d+)/.exec(cats)!;
    const used = [];
    for (let r = Number(catFirst); r <= Number(catLast); r++) {
      const gateRef = /IF\([^,]+,(\$[A-Z]+\$\d+)&""/.exec(formulaOf(ws, `${catCol}${r}`).formula)![1].replace(/\$/g, '');
      used.push(formulaOf(ws, gateRef).result);
    }
    expect(used).toEqual(['Direct costs', 'Overheads', 'EBITDA']);
    // A negative figure's helper cell has the plain one-section format for its size, so its label keeps the minus sign.
    const barRow = Number(/\d+$/.exec(bar)![0]);
    const barCol = /^[A-Z]+/.exec(bar)![0];
    // (exceljs reads the format back without its backslashes.)
    expect(ws.getCell(`${barCol}${barRow + 2}`).numFmt).toBe('##,##,##0.00');
    // The Bar draws EBITDA's own signed amount: the loss of 9,00,000.
    expect(formulaOf(ws, `${barCol}${barRow + 2}`).result).toBe(-900000);
    // Monthly vs YTD's Pie draws the month only: its second series' helpers are #N/A whatever is picked.
    const pie = layers.find((l) => l.name === 'Organisation level · Monthly vs YTD · Pie')!;
    expect(pie.xml.match(/<c:ser>/g)).toHaveLength(1);
    const ring = layers.find((l) => l.name === 'Organisation level · Monthly vs YTD · Donut')!;
    expect(ring.xml.match(/<c:ser>/g)).toHaveLength(2);
  });

  it('says in the title above the chart when Donut or Pie leaves something out', async () => {
    const bytes = await misReportWorkbook(snap({ clients }), { views: { org: 'mvy', clients: 'ebitda', lines: 'revenue' }, charts: { clients: 'donut' } });
    const ws = (await open(bytes)).getWorksheet('MIS')!;
    // The Organisation card's title (row 13) adds " · Nov-26 only" when Pie is picked on Monthly vs YTD.
    const org = formulaOf(ws, 'C13');
    expect(org.formula).toContain('" · Nov-26 only"');
    expect(org.formula).toContain('" · positive items only"');
    expect(org.result).toMatch(/^Nov-26 against/);
    // The client card opens as a donut of client EBITDA, one of which is below zero.
    const client = formulaOf(ws, 'O13');
    expect(client.result).toBe('EBITDA by client (after other overheads) · positive items only');
    // Per view, whether Donut and Pie leave an item out: only EBITDA by client (the third view), whose
    // losses are listed rather than drawn; the margins' Donut counts every client in a range.
    expect(client.formula).toContain('AND($V$13="Donut",CHOOSE(');
    expect(client.formula).toMatch(/CHOOSE\(\$[A-Z]+\$1,FALSE,FALSE,TRUE,FALSE\)/);
  });

  it('draws the legend in cells beside Donut and Pie, with margins and both rings’ shares, and Monthly vs YTD’s key on the last row', async () => {
    const bytes = await misReportWorkbook(snap({ clients }), { views: { org: 'mvy', clients: 'cost', lines: 'pct' }, charts: { lines: 'donut' } });
    const ws = (await open(bytes)).getWorksheet('MIS')!;
    /** A card's legend rows: the name column's formula cells, then the figure column's on the same rows. */
    const legend = (nameCol: string, figureCol: string) => {
      const out: Array<{ name: { formula: string; result?: unknown }; figure: { formula: string; result?: unknown } }> = [];
      for (let r = 14; r <= 29; r++) {
        const v = ws.getCell(`${nameCol}${r}`).value as { formula?: string } | null;
        if (v && typeof v === 'object' && v.formula) out.push({ name: v as { formula: string }, figure: formulaOf(ws, `${figureCol}${r}`) });
      }
      return out;
    };
    // A legend row shows while Donut or Pie is picked, whatever the view (the Organisation card's picker is J13).
    const org = legend('I', 'K');
    expect(typeBoxes(ws)[0]).toBe('J13');
    expect(org[0].name.formula).toContain('OR($J$13="Donut",$J$13="Pie")');
    // On a margin view it shows the margin; on Monthly vs YTD's two rings, both shares.
    expect(org[0].figure.formula).toMatch(/IF\(\$[A-Z]+\$1=2,/);
    expect(org[0].figure.formula).toContain('TEXT(');
    // The service line card (legend in AI and AK) opens as a donut of margin ranges: each row names a
    // range with its lines' count and gives its share of the lines.
    const lines = legend('AI', 'AK').filter((l) => l.name.result);
    expect(lines[0].name.result).toBe('● 50% and above · 2 lines');
    expect(lines.every((l) => / · \d+ lines?$/.test(String(l.name.result)))).toBe(true);
    expect(lines.reduce((t, l) => t + (l.figure.result as number), 0)).toBeCloseTo(1, 6);
    // Monthly vs YTD is on screen in Column: the key names the month and the YTD average in their colours.
    expect(formulaOf(ws, 'C30').result).toBe('■ Nov-26');
    expect(formulaOf(ws, 'C30').formula).toContain('"● Inner ring: Nov-26"');
    const key2 = [...Array(12).keys()]
      .map((k) => ws.getRow(30).getCell(4 + k).value as { formula?: string; result?: string } | null)
      .find((v) => v && typeof v === 'object' && v.formula?.includes('Outer ring'));
    expect(key2?.result).toBe('■ YTD avg');
  });
});
