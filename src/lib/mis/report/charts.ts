import { hex } from './palette';

/**
 * MIS report — native Excel chart parts (DrawingML `c:chartSpace`), written as plain XML strings: a line
 * chart, a clustered bar or column chart, an area chart, a doughnut (one ring or several) and a pie.
 *
 * A chart can also be drawn as a `layer`: one of several charts stacked exactly on top of each other,
 * of which a "Chart type" dropdown cell shows one (see `workbook.ts`). A layer has no fill, no border,
 * no title, no legend, no value axis and no gridlines, and it treats #N/A as an empty cell, so a layer
 * whose cells all hold #N/A draws nothing and the layer under it shows through.
 *
 * exceljs cannot write charts, so the report workbook is written by exceljs first and these parts
 * are added to the .xlsx afterwards (`inject.ts`). Each chart points at real cell ranges, such as
 * `'Summary'!$C$20:$C$27`, so it follows the cells when someone edits them. Each range also carries
 * a cache of the values (`c:strCache`, `c:numCache`), so the chart draws as soon as the file opens,
 * before Excel or LibreOffice recalculates anything.
 *
 * Everything here is pure: a spec in, a string out.
 */

/** A rectangular run of cells in one column, 1-based (column 1 is A). */
export type CellRange = { sheet: string; col: number; firstRow: number; lastRow: number };

export type ChartSeries = {
  /** The series name, shown in the legend. */
  name: string;
  /** The cell that holds the name, when there is one. */
  nameCell?: { sheet: string; col: number; row: number };
  values: Array<number | null>;
  valuesRef: CellRange;
  /** Hex colour without the hash, such as "635BFF". */
  color?: string;
  /** How opaque an area series' fill is, from 0 to 100 (default 100), so an area behind it shows through. */
  alpha?: number;
  /** One colour per slice of this ring of a doughnut, overriding the chart's `colors`. */
  colors?: string[];
  /**
   * Per-point look on a line chart: `line` colours the segment that ends at this point (so a fall
   * can be red and a rise green), `hollow` draws a white marker ringed in `marker`. On a bar chart
   * `fill` colours that one bar.
   */
  points?: Array<{ idx: number; line?: string; marker?: string; hollow?: boolean; fill?: string }>;
  /**
   * A data label format for single points, overriding the chart's `numFmt` there. The MIS report
   * uses it for negative amounts, which need a plain one-section format so the minus sign shows.
   */
  labelNumFmts?: Array<PointLabel>;
  /** Where this series' value labels sit (a line or area chart's labels go above the points unless this says otherwise). */
  labelPos?: string;
};

type Common = {
  title: string;
  categories: string[];
  categoriesRef: CellRange;
  series: ChartSeries[];
  /** Excel number format for the value axis and the data labels. */
  numFmt?: string;
  /** A different number format for the value axis only (the data labels keep `numFmt`). */
  axisNumFmt?: string;
  /** Show the legend (default true for several series, false for one). */
  legend?: boolean;
  /** Where the legend sits: below the plot (the default) or to its right. */
  legendPos?: 'b' | 'r';
  /** Leave out the chart's outline, for a chart that sits on a card of its own. */
  frameless?: boolean;
  /** A cell that holds the title (`'MIS'!$AA$5`), so a formula can change it; `title` is its cached text. */
  titleRef?: string;
  /**
   * One layer of a stack of charts: no fill, no border, no title, no legend, no value axis, no
   * gridlines and no category axis line, with #N/A shown as an empty cell (see the file's header).
   */
  layer?: boolean;
  /** Value labels take each source cell's own number format (`sourceLinked="1"`); `numFmt` is only the fallback. */
  labelsFromCells?: boolean;
};

export type LineSpec = Common & { markers?: boolean; dataLabels?: boolean };
export type BarSpec = Common & {
  /** `col` draws vertical columns, `bar` horizontal bars. */
  dir: 'col' | 'bar';
  dataLabels?: boolean;
  /** Draw the first category at the top of a horizontal bar chart, as the table reads. */
  topDown?: boolean;
  /** How far the series of one category overlap, -100 to 100 (default -10); 100 puts them in one slot. */
  overlap?: number;
  /** The gap between categories as a percentage of a bar's width (default 60). */
  gapWidth?: number;
};
export type AreaSpec = Common & {
  dataLabels?: boolean;
  /**
   * Put the labels on an invisible line over each area instead of on the area. LibreOffice draws an
   * area of #N/A as zero and would label it, so a layer that is not picked would show a row of zeros.
   */
  labelLine?: boolean;
};
export type DoughnutSpec = Common & {
  /** One colour per slice; the palette repeats when there are more slices. */
  colors?: string[];
  /** Show each slice's share as a label (default true). */
  percentLabels?: boolean;
  /** Label each slice with its amount in `numFmt` instead of its share. */
  valueLabels?: boolean;
  /** Put the category's name above each slice's figure. */
  nameLabels?: boolean;
  /** The format of a share label (default `0%`). */
  percentFmt?: string;
  /** Slices whose label is deleted (`c:dLbl` with `c:delete`), so a thin slice carries no label on the ring. */
  hiddenLabels?: number[];
  /**
   * Per slice, the colour of its label's text, for a label that sits on its slice: white on a dark
   * band colour, dark ink on the grey of a row with no band. A slice without one keeps the dark ink.
   * A pie's slices with a colour of their own keep their label inside the slice (`inEnd`), so white
   * text never lands on the white page.
   */
  labelColors?: Array<string | undefined>;
};
/** A pie: one series, a slice per category, labelled like a doughnut. */
export type PieSpec = DoughnutSpec;

/** The report's chart palette: the app's data-1..6 colours (`docs/design/design-tokens.json`), then the brand. */
export const CHART_COLORS = [hex('data-1'), hex('data-2'), hex('data-3'), hex('data-4'), hex('data-5'), hex('data-6'), hex('brand')];

const FONT = 'Roboto';
const INK = hex('ink');
const MUTED = hex('ink-muted');
const GRID = hex('line');

export function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/** 1 → A, 27 → AA. */
export function colLetter(col: number): string {
  let n = col;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** The sheet name as a formula needs it: always quoted, with inner quotes doubled. */
export function sheetRef(sheet: string): string {
  return `'${sheet.replace(/'/g, "''")}'`;
}

/** `'Summary'!$C$20:$C$27`. */
export function rangeRef(r: CellRange): string {
  const c = colLetter(r.col);
  return `${sheetRef(r.sheet)}!$${c}$${r.firstRow}:$${c}$${r.lastRow}`;
}

/** `'Summary'!$C$19`. */
export function cellRef(sheet: string, col: number, row: number): string {
  return `${sheetRef(sheet)}!$${colLetter(col)}$${row}`;
}

const num = (n: number) => (Number.isFinite(n) ? String(Math.round(n * 1e6) / 1e6) : '0');

function strRef(ref: string, items: string[]): string {
  const pts = items.map((v, i) => `<c:pt idx="${i}"><c:v>${escapeXml(v)}</c:v></c:pt>`).join('');
  return `<c:strRef><c:f>${escapeXml(ref)}</c:f><c:strCache><c:ptCount val="${items.length}"/>${pts}</c:strCache></c:strRef>`;
}

function numRef(ref: string, values: Array<number | null>, fmt: string): string {
  // A blank cell has no point in the cache, which is how Excel writes it too.
  const pts = values.map((v, i) => (v === null || !Number.isFinite(v) ? '' : `<c:pt idx="${i}"><c:v>${num(v)}</c:v></c:pt>`)).join('');
  return `<c:numRef><c:f>${escapeXml(ref)}</c:f><c:numCache><c:formatCode>${escapeXml(fmt)}</c:formatCode><c:ptCount val="${values.length}"/>${pts}</c:numCache></c:numRef>`;
}

function seriesName(s: ChartSeries): string {
  if (s.nameCell) return `<c:tx>${strRef(cellRef(s.nameCell.sheet, s.nameCell.col, s.nameCell.row), [s.name])}</c:tx>`;
  return `<c:tx><c:v>${escapeXml(s.name)}</c:v></c:tx>`;
}

const solid = (hex: string, alpha = 100) =>
  alpha >= 100 ? `<a:solidFill><a:srgbClr val="${hex}"/></a:solidFill>` : `<a:solidFill><a:srgbClr val="${hex}"><a:alpha val="${Math.round(alpha * 1000)}"/></a:srgbClr></a:solidFill>`;
const NO_FILL = '<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>';
/**
 * Excel 365's "Show #N/A as an empty cell" (Select Data › Hidden and Empty Cells). Older Excel ignores
 * the extension and already draws nothing for a series of #N/A only.
 */
const NA_AS_BLANK =
  '<c:extLst><c:ext uri="{56B9EC1D-385E-4148-901F-78D8002777C0}" xmlns:c16r3="http://schemas.microsoft.com/office/drawing/2017/03/chart">' +
  '<c16r3:dataDisplayOptions16><c16r3:dispNaAsBlank val="1"/></c16r3:dataDisplayOptions16></c:ext></c:extLst>';

/**
 * One point's own label: its format and, optionally, its position, whether it takes its cell's format,
 * and its text colour (a label drawn on its own bar, which needs the colour that reads on that fill).
 */
type PointLabel = { idx: number; fmt: string; pos?: string; linked?: boolean; color?: string };

/** A data label's text never wraps: a narrow slot would break "52,88,344.00" or a name over several lines. */
function labelTextProps(size: number, color: string, bold = false): string {
  return textProps(size, color, bold).replace('<a:bodyPr/>', '<a:bodyPr wrap="none"/>');
}

function textProps(size: number, color: string, bold = false): string {
  return `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size}" b="${bold ? 1 : 0}">${solid(color)}<a:latin typeface="${FONT}"/><a:cs typeface="${FONT}"/></a:defRPr></a:pPr><a:endParaRPr lang="en-IN"/></a:p></c:txPr>`;
}

function titleFromCell(ref: string, text: string): string {
  return `<c:title><c:tx><c:strRef><c:f>${escapeXml(ref)}</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>${escapeXml(text)}</c:v></c:pt></c:strCache></c:strRef></c:tx><c:overlay val="0"/>${textProps(1200, INK, true)}</c:title><c:autoTitleDeleted val="0"/>`;
}

function title(text: string): string {
  return `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1200" b="1">${solid(INK)}<a:latin typeface="${FONT}"/></a:defRPr></a:pPr><a:r><a:rPr lang="en-IN" sz="1200" b="1">${solid(INK)}<a:latin typeface="${FONT}"/></a:rPr><a:t>${escapeXml(text)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>`;
}

function legend(show: boolean, pos: 'b' | 'r' = 'b'): string {
  return show ? `<c:legend><c:legendPos val="${pos}"/><c:overlay val="0"/>${textProps(900, MUTED)}</c:legend>` : '';
}

/** The body shared by a series' labels and a single point's label: format, look, position and what to show. */
function labelBody(fmt: string, pos?: string, linked = false, color: string = INK): string {
  return `<c:numFmt formatCode="${escapeXml(fmt)}" sourceLinked="${linked ? 1 : 0}"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${labelTextProps(800, color)}${pos ? `<c:dLblPos val="${pos}"/>` : ''}<c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/>`;
}

/** Value labels on each point, in the chart's number format, with any per-point formats first (the schema wants `c:dLbl` before the rest). */
function valueLabels(fmt: string, pos?: string, pointFmts: PointLabel[] = [], linked = false): string {
  const one = pointFmts.map((p) => `<c:dLbl><c:idx val="${p.idx}"/>${labelBody(p.fmt, p.pos ?? pos, p.linked ?? false, p.color)}</c:dLbl>`).join('');
  return `<c:dLbls>${one}${labelBody(fmt, pos, linked)}</c:dLbls>`;
}

const CAT_AX = 500000001;
const VAL_AX = 500000002;

/** A layer keeps its category names (blank unless the layer is the one chosen) but no axis line, no value axis and no gridlines. */
function axes(opts: { horizontal: boolean; fmt: string; topDown?: boolean; layer?: boolean }): string {
  const catPos = opts.horizontal ? 'l' : 'b';
  const valPos = opts.horizontal ? 'b' : 'l';
  const catOrient = opts.topDown ? 'maxMin' : 'minMax';
  const line = opts.layer ? '<c:spPr><a:ln><a:noFill/></a:ln></c:spPr>' : `<c:spPr><a:ln w="9525">${solid(GRID)}</a:ln></c:spPr>`;
  return (
    `<c:catAx><c:axId val="${CAT_AX}"/><c:scaling><c:orientation val="${catOrient}"/></c:scaling><c:delete val="0"/><c:axPos val="${catPos}"/>` +
    `<c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/>${line}${textProps(900, MUTED)}` +
    `<c:crossAx val="${VAL_AX}"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>` +
    `<c:valAx><c:axId val="${VAL_AX}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="${opts.layer ? 1 : 0}"/><c:axPos val="${valPos}"/>` +
    (opts.layer ? '' : `<c:majorGridlines><c:spPr><a:ln w="6350">${solid(GRID)}</a:ln></c:spPr></c:majorGridlines>`) +
    `<c:numFmt formatCode="${escapeXml(opts.fmt)}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>` +
    `<c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${textProps(900, MUTED)}` +
    `<c:crossAx val="${CAT_AX}"/><c:crosses val="${opts.topDown ? 'max' : 'autoZero'}"/><c:crossBetween val="between"/></c:valAx>`
  );
}

/**
 * `plotVisOnly` is off so a chart still draws numbers kept in hidden columns. A layer that draws a
 * line (Line, and Area's label line) spans missing points instead of leaving gaps: LibreOffice 24.2
 * draws a line series whose cells are all #N/A as a row of zeros with markers and labels when
 * blanks are gaps, and draws nothing when they are spanned. Excel joins a line across #N/A either
 * way, so the picked layer looks the same.
 */
function chartSpace(titleText: string, plot: string, showLegend: boolean, spec: Pick<Common, 'titleRef' | 'legendPos' | 'frameless' | 'layer'> & { blanks?: 'gap' | 'span' }): string {
  const { titleRef, legendPos, frameless, layer } = spec;
  const head = layer ? '<c:autoTitleDeleted val="1"/>' : titleRef ? titleFromCell(titleRef, titleText) : title(titleText);
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<c:lang val="en-IN"/><c:roundedCorners val="0"/>' +
    `<c:chart>${head}<c:plotArea><c:layout/>${plot}${layer ? NO_FILL : ''}</c:plotArea>${layer ? '' : legend(showLegend, legendPos)}<c:plotVisOnly val="0"/><c:dispBlanksAs val="${spec.blanks ?? 'gap'}"/>${layer ? NA_AS_BLANK : ''}</c:chart>` +
    (layer ? NO_FILL : `<c:spPr>${solid('FFFFFF')}${frameless ? '<a:ln><a:noFill/></a:ln>' : `<a:ln w="9525">${solid(GRID)}</a:ln>`}</c:spPr>`) +
    textProps(900, INK) +
    '</c:chartSpace>'
  );
}

const colorAt = (i: number, given?: string) => given ?? CHART_COLORS[i % CHART_COLORS.length];
const showLegendFor = (spec: Common) => spec.legend ?? spec.series.length > 1;

/** A line chart with one line per series. */
export function lineChart(spec: LineSpec): string {
  const fmt = spec.numFmt ?? '#,##0';
  const cat = rangeRef(spec.categoriesRef);
  const sers = spec.series
    .map((s, i) => {
      const c = colorAt(i, s.color);
      const marker =
        spec.markers === false
          ? '<c:marker><c:symbol val="none"/></c:marker>'
          : `<c:marker><c:symbol val="circle"/><c:size val="7"/><c:spPr>${solid(c)}<a:ln w="9525">${solid('FFFFFF')}</a:ln></c:spPr></c:marker>`;
      const dpts = (s.points ?? [])
        .map((p) => {
          const m = p.marker ?? p.line ?? c;
          const mk = `<c:marker><c:symbol val="circle"/><c:size val="${p.hollow ? 8 : 6}"/><c:spPr>${solid(p.hollow ? 'FFFFFF' : m)}<a:ln w="${p.hollow ? 22225 : 9525}">${solid(p.hollow ? m : 'FFFFFF')}</a:ln></c:spPr></c:marker>`;
          const ln = p.line ? `<c:spPr><a:ln w="28575" cap="rnd">${solid(p.line)}<a:round/></a:ln></c:spPr>` : '';
          return `<c:dPt><c:idx val="${p.idx}"/>${mk}<c:bubble3D val="0"/>${ln}</c:dPt>`;
        })
        .join('');
      return (
        `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${seriesName(s)}` +
        `<c:spPr><a:ln w="28575" cap="rnd">${solid(c)}<a:round/></a:ln></c:spPr>${marker}${dpts}` +
        (spec.dataLabels ? valueLabels(fmt, s.labelPos ?? 't', s.labelNumFmts, spec.labelsFromCells) : '') +
        `<c:cat>${strRef(cat, spec.categories)}</c:cat><c:val>${numRef(rangeRef(s.valuesRef), s.values, fmt)}</c:val><c:smooth val="0"/></c:ser>`
      );
    })
    .join('');
  const plot = `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${sers}<c:marker val="1"/><c:axId val="${CAT_AX}"/><c:axId val="${VAL_AX}"/></c:lineChart>${axes({ horizontal: false, fmt: spec.axisNumFmt ?? fmt, layer: spec.layer })}`;
  return chartSpace(spec.title, plot, showLegendFor(spec), { ...spec, blanks: spec.layer ? 'span' : 'gap' });
}

/** A clustered column (`dir: 'col'`) or bar (`dir: 'bar'`) chart. */
export function barChart(spec: BarSpec): string {
  const fmt = spec.numFmt ?? '#,##0';
  const cat = rangeRef(spec.categoriesRef);
  const sers = spec.series
    .map((s, i) => {
      const dpts = (s.points ?? [])
        .filter((p) => p.fill)
        .map((p) => `<c:dPt><c:idx val="${p.idx}"/><c:invertIfNegative val="0"/><c:bubble3D val="0"/><c:spPr>${solid(p.fill as string)}</c:spPr></c:dPt>`)
        .join('');
      return (
        `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${seriesName(s)}<c:spPr>${solid(colorAt(i, s.color))}</c:spPr><c:invertIfNegative val="0"/>${dpts}` +
        (spec.dataLabels ? valueLabels(fmt, 'outEnd', s.labelNumFmts, spec.labelsFromCells) : '') +
        `<c:cat>${strRef(cat, spec.categories)}</c:cat><c:val>${numRef(rangeRef(s.valuesRef), s.values, fmt)}</c:val></c:ser>`
      );
    })
    .join('');
  const plot =
    `<c:barChart><c:barDir val="${spec.dir}"/><c:grouping val="clustered"/><c:varyColors val="0"/>${sers}` +
    `<c:gapWidth val="${spec.gapWidth ?? 60}"/><c:overlap val="${spec.overlap ?? -10}"/><c:axId val="${CAT_AX}"/><c:axId val="${VAL_AX}"/></c:barChart>` +
    axes({ horizontal: spec.dir === 'bar', fmt: spec.axisNumFmt ?? fmt, topDown: spec.dir === 'bar' && spec.topDown, layer: spec.layer });
  return chartSpace(spec.title, plot, showLegendFor(spec), spec);
}

/** An area chart with one filled area per series; a series' `alpha` lets the one behind it show through. */
export function areaChart(spec: AreaSpec): string {
  const fmt = spec.numFmt ?? '#,##0';
  const cat = rangeRef(spec.categoriesRef);
  const sers = spec.series
    .map(
      (s, i) =>
        `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${seriesName(s)}<c:spPr>${solid(colorAt(i, s.color), s.alpha ?? 100)}<a:ln><a:noFill/></a:ln></c:spPr>` +
        (spec.dataLabels && !spec.labelLine ? valueLabels(fmt, undefined, s.labelNumFmts, spec.labelsFromCells) : '') +
        `<c:cat>${strRef(cat, spec.categories)}</c:cat><c:val>${numRef(rangeRef(s.valuesRef), s.values, fmt)}</c:val></c:ser>`,
    )
    .join('');
  const n = spec.series.length;
  // The invisible line that carries the labels: same values, no line, no markers, labels above.
  const carriers =
    spec.dataLabels && spec.labelLine
      ? `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${spec.series
          .map(
            (s, i) =>
              `<c:ser><c:idx val="${n + i}"/><c:order val="${n + i}"/>${seriesName(s)}<c:spPr><a:ln><a:noFill/></a:ln></c:spPr><c:marker><c:symbol val="none"/></c:marker>` +
              valueLabels(fmt, s.labelPos ?? 't', s.labelNumFmts, spec.labelsFromCells) +
              `<c:cat>${strRef(cat, spec.categories)}</c:cat><c:val>${numRef(rangeRef(s.valuesRef), s.values, fmt)}</c:val><c:smooth val="0"/></c:ser>`,
          )
          .join('')}<c:marker val="1"/><c:axId val="${CAT_AX}"/><c:axId val="${VAL_AX}"/></c:lineChart>`
      : '';
  const plot = `<c:areaChart><c:grouping val="standard"/><c:varyColors val="0"/>${sers}<c:axId val="${CAT_AX}"/><c:axId val="${VAL_AX}"/></c:areaChart>${carriers}${axes({ horizontal: false, fmt: spec.axisNumFmt ?? fmt, layer: spec.layer })}`;
  return chartSpace(spec.title, plot, showLegendFor(spec), { ...spec, blanks: spec.layer && carriers ? 'span' : 'gap' });
}

/**
 * A doughnut, a slice per category: one ring per series, the first series innermost. Each slice is
 * labelled with its share of its ring, or (with `valueLabels`) with its own figure in `numFmt` or the
 * series' per-point formats.
 */
export function doughnutChart(spec: DoughnutSpec): string {
  return roundChart(spec, 'doughnut');
}

/** A pie of the first series, labelled as a doughnut is. */
export function pieChart(spec: PieSpec): string {
  return roundChart(spec, 'pie');
}

/**
 * A ring's or a pie's labels: each slice's figure in `fmt` (with `valueLabels`) or its share in
 * `percentFmt`, with the category's name on the line above when `nameLabels` is set.
 */
function roundLabels(spec: DoughnutSpec, fmt: string, pos: string | undefined, pointFmts: PointLabel[] = []): string {
  const byValue = !!spec.valueLabels;
  const name = spec.nameLabels ? 1 : 0;
  const body = (code: string, color: string = INK, at: string | undefined = pos) =>
    `<c:numFmt formatCode="${escapeXml(code)}" sourceLinked="${byValue && spec.labelsFromCells ? 1 : 0}"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${byValue ? labelTextProps(800, color) : labelTextProps(900, color, true)}` +
    `${at ? `<c:dLblPos val="${at}"/>` : ''}<c:showLegendKey val="0"/><c:showVal val="${byValue ? 1 : 0}"/><c:showCatName val="${name}"/><c:showSerName val="0"/>` +
    `<c:showPercent val="${byValue ? 0 : 1}"/><c:showBubbleSize val="0"/>${name ? '<c:separator>\n</c:separator>' : ''}`;
  // The schema wants every point's own label first; a deleted one wins over a format or a colour of its own.
  const hidden = new Set(spec.hiddenLabels ?? []);
  const formats = new Map<number, string>();
  if (byValue) for (const p of pointFmts) formats.set(p.idx, p.fmt);
  const colours = new Map<number, string>();
  (spec.labelColors ?? []).forEach((c, idx) => (c ? colours.set(idx, c) : 0));
  const own = new Map<number, string>();
  for (const idx of new Set([...formats.keys(), ...colours.keys()])) {
    if (hidden.has(idx)) continue;
    const colour = colours.get(idx);
    // A pie's label with a colour of its own stays inside its slice; a doughnut's labels sit on the ring anyway.
    const at = colour && pos ? 'inEnd' : pos;
    own.set(idx, `<c:dLbl><c:idx val="${idx}"/>${body(formats.get(idx) ?? (byValue ? fmt : (spec.percentFmt ?? '0%')), colour, at)}</c:dLbl>`);
  }
  for (const idx of hidden) own.set(idx, `<c:dLbl><c:idx val="${idx}"/><c:delete val="1"/></c:dLbl>`);
  const one = [...own.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, x]) => x)
    .join('');
  return `<c:dLbls>${one}${body(byValue ? fmt : (spec.percentFmt ?? '0%'))}<c:showLeaderLines val="${byValue ? 1 : 0}"/></c:dLbls>`;
}

function roundChart(spec: DoughnutSpec, kind: 'doughnut' | 'pie'): string {
  const fmt = spec.numFmt ?? '#,##0';
  if (!spec.series[0]) throw new Error(`A ${kind === 'pie' ? 'pie' : 'doughnut'} needs one series.`);
  const rings = kind === 'pie' ? spec.series.slice(0, 1) : spec.series;
  // A pie's labels may sit where they fit best; a doughnut's have no position of their own.
  const pos = kind === 'pie' ? 'bestFit' : undefined;
  const sers = rings
    .map((s, n) => {
      const palette = s.colors ?? spec.colors ?? CHART_COLORS;
      const points = spec.categories
        .map((_, i) => `<c:dPt><c:idx val="${i}"/><c:bubble3D val="0"/><c:spPr>${solid(palette[i % palette.length])}<a:ln w="12700">${solid('FFFFFF')}</a:ln></c:spPr></c:dPt>`)
        .join('');
      const labels = spec.valueLabels || spec.percentLabels !== false ? roundLabels(spec, fmt, pos, s.labelNumFmts) : '';
      return (
        `<c:ser><c:idx val="${n}"/><c:order val="${n}"/>${seriesName(s)}${points}${labels}` +
        `<c:cat>${strRef(rangeRef(spec.categoriesRef), spec.categories)}</c:cat><c:val>${numRef(rangeRef(s.valuesRef), s.values, fmt)}</c:val></c:ser>`
      );
    })
    .join('');
  const plot =
    kind === 'pie'
      ? `<c:pieChart><c:varyColors val="1"/>${sers}<c:firstSliceAng val="0"/></c:pieChart>`
      : `<c:doughnutChart><c:varyColors val="1"/>${sers}<c:firstSliceAng val="0"/><c:holeSize val="${rings.length > 1 ? 40 : 58}"/></c:doughnutChart>`;
  return chartSpace(spec.title, plot, spec.legend ?? true, spec);
}

/* ------------------------------------------------------------------------------------------ */
/* Switchable charts (owner, 3 Dec 2026)                                                       */
/* ------------------------------------------------------------------------------------------ */

/**
 * The six types a switchable chart offers in its "Chart type" dropdown, in the list's order. Every
 * chart offers all six (owner, 3 Dec 2026). A chart is several charts of the same size stacked on
 * one another with no fill, each fed by helper cells that hold figures only when its type is picked
 * (`src/lib/mis/report/switch.ts`), so the dropdown redraws the chart without macros.
 */
export type SwitchType = 'Donut' | 'Pie' | 'Bar' | 'Column' | 'Line' | 'Area';
export const SWITCH_TYPES: SwitchType[] = ['Donut', 'Pie', 'Bar', 'Column', 'Line', 'Area'];

export type SwitchSeries = {
  /** The series name as cached (for a legend or a ring label), and the cell holding it, if any. */
  name: string;
  nameCell?: { sheet: string; col: number; row: number };
  color?: string;
  /** Per type, the helper range holding this series' values for that type (#N/A unless that type is picked). */
  valuesRef: Record<SwitchType, CellRange>;
};

export type SwitchSpec = {
  /** The type picked when the file was written; only its layer caches figures, the others cache #N/A. */
  chosen: SwitchType;
  /** Per type, the helper range of category labels (blank unless that type is picked). */
  categoriesRef: Record<SwitchType, CellRange>;
  /** The cached labels, and per series the cached values, for the picked type (null is #N/A). */
  categories: string[];
  values: Array<Array<number | null>>;
  series: SwitchSeries[];
  /** One colour per point, for slices and for a single series' bars or columns. */
  pointColors?: string[];
  /**
   * Optional: per point, the colour of a label drawn on the point's own fill (a slice's label, or a
   * negative bar's label inside the bar), for points whose fill needs a text colour of its own: white
   * on a performance band's navy, orange or red, dark ink on the grey of 'none'. A point without one
   * keeps the dark ink, so a chart without bands is drawn as before.
   */
  pointTextColors?: Array<string | undefined>;
  /** The data labels' number format: an Indian money format, or a margin format such as `0.00"%"`. */
  numFmt: string;
  /**
   * Optional: every value label (Bar, Column, Line, Area, and slices labelled with their own value)
   * takes its helper cell's own number format (`sourceLinked="1"`) instead of `numFmt`, so each figure
   * keeps the format `moneyFormat` gave it: the conditional Indian format for a positive amount, a
   * plain one-section format (the only kind both programs print with its minus sign) for a negative.
   */
  labelsFromCells?: boolean;
  /**
   * Optional: per series, the points whose Bar and Column figure is below zero. Their labels sit
   * inside the bar at its base: outside its end, a long negative bar's label would run into the
   * category names at the low end of the axis.
   */
  negativePoints?: number[][];
  /**
   * Optional: the labels Donut and Pie plot when they read points of their own (`switch.ts`,
   * `roundSource`), with a colour per slice; their length sets those two layers' points.
   */
  roundCategories?: string[];
  roundPointColors?: string[];
  /** The label text colours of those slices, as `pointTextColors` (left out, the slices take `pointTextColors` only when they are the chart's own points). */
  roundPointTextColors?: Array<string | undefined>;
  /** Label slices with their own value (margins) instead of their share of the whole. */
  valueLabelsOnSlices?: boolean;
  /**
   * Optional: the figures Donut and Pie slice (the first series, or the round source's), whatever type
   * is picked. A slice under `MIN_LABEL_SHARE` of the slices drawn gets no label on the ring (owner,
   * 3 Dec 2026, option 1A); its share is in the cell legend beside the chart.
   */
  sliceValues?: Array<number | null>;
  /** Draw horizontal bars top-down, the first category at the top, as the table reads. */
  topDown?: boolean;
};

/**
 * One chart part per layer. Every layer is anchored at the same box, except that a layer with
 * `round: true` (Donut, Pie) may be given a narrower box when its legend is drawn in cells beside it.
 */
export type SwitchLayer = { types: SwitchType[]; round: boolean; xml: string };

/** A slice smaller than this share of the slices drawn carries no label on the ring (owner, 3 Dec 2026). */
export const MIN_LABEL_SHARE = 0.05;

/**
 * The slices whose label is left off: those under `MIN_LABEL_SHARE` of the figures above zero (the
 * only ones Donut and Pie draw), and those not drawn at all. Pure.
 */
export function smallSlices(values: Array<number | null | undefined>, min = MIN_LABEL_SHARE): number[] {
  const drawn = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
  const total = values.reduce<number>((t, v) => t + (drawn(v) ? v : 0), 0);
  return values.flatMap((v, i) => (!drawn(v) || !(total > 0) || v / total < min ? [i] : []));
}

/** A colour mixed with white, `share` (0 to 1) of the way: the outer rings of a doughnut, so the rings tell apart. */
export function tint(hex: string, share: number): string {
  const mix = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16);
    return Math.round(c + (255 - c) * share)
      .toString(16)
      .padStart(2, '0');
  };
  return `${mix(0)}${mix(2)}${mix(4)}`.toUpperCase();
}

/**
 * The stacked layers of one switchable chart, one chart part per type in `SWITCH_TYPES` order (the
 * order they are stacked in, the first at the bottom). Every layer is transparent, has no title, no
 * legend, no value axis and no gridlines, and shows #N/A as an empty cell, so only the picked type's
 * layer draws anything (`switch.ts` writes the helper cells that make the others #N/A).
 *
 * - Donut draws every series as a ring (the first innermost; the outer rings in lighter tints of the
 *   same colours). Pie draws the first series only. A single ring's or the pie's slices are labelled
 *   with their share of the whole, or, with `valueLabelsOnSlices`, their own value in `numFmt`; the
 *   names belong in a legend beside the chart. Two rings carry no labels. With `sliceValues`, a slice
 *   under 5% of the slices drawn has its label deleted (`smallSlices`).
 * - Bar (horizontal, top-down with `topDown`), Column, Line and Area label each point in `numFmt`.
 *   A single series takes `pointColors` per bar or column. A second series is labelled under its
 *   points on Line and Area, so the two series' labels do not pile up.
 * - No label text wraps.
 * - Area's labels ride on an invisible line over each area: LibreOffice draws an area of #N/A as
 *   zero, and labels on the area itself would show a row of zeros under the picked layer.
 */
export function switchCharts(spec: SwitchSpec): SwitchLayer[] {
  const single = spec.series.length === 1;
  return SWITCH_TYPES.map((type) => {
    const picked = type === spec.chosen;
    const round = type === 'Donut' || type === 'Pie';
    const cats = round && spec.roundCategories ? spec.roundCategories : spec.categories;
    const n = cats.length;
    const series: ChartSeries[] = spec.series.map((s, i) => ({
      name: s.name,
      nameCell: s.nameCell,
      color: s.color,
      values: picked ? Array.from({ length: n }, (_, k) => spec.values[i]?.[k] ?? null) : Array<number | null>(n).fill(null),
      valuesRef: s.valuesRef[type],
      // A second series (the YTD average) is labelled under its points, the first above them.
      labelPos: i > 0 ? 'b' : undefined,
    }));
    const common = {
      title: '',
      layer: true,
      legend: false,
      categories: picked ? cats : cats.map(() => ''),
      categoriesRef: spec.categoriesRef[type],
      numFmt: spec.numFmt,
      labelsFromCells: spec.labelsFromCells,
    };
    const colors = spec.pointColors;
    let xml: string;
    if (round) {
      // Slices show only their share, or their own value (margins); the names are in a legend beside
      // the chart. Rings show no labels at all: two rings of labels cannot be read.
      const sliceColors = spec.roundCategories ? (spec.roundPointColors ?? colors) : colors;
      const sliceText = spec.roundCategories ? spec.roundPointTextColors : spec.pointTextColors;
      const rings = series.map((s, i) => (i && sliceColors ? { ...s, colors: sliceColors.map((c) => tint(c, 0.45)) } : s));
      const labelled = type === 'Pie' || rings.length === 1;
      // A thin slice has no label on the ring; its share is in the legend beside the chart.
      const hiddenLabels = labelled && spec.sliceValues ? smallSlices(spec.sliceValues.slice(0, n)) : undefined;
      const shape = {
        ...common,
        colors: sliceColors,
        valueLabels: labelled && !!spec.valueLabelsOnSlices,
        percentLabels: labelled && !spec.valueLabelsOnSlices,
        percentFmt: '0.0%',
        hiddenLabels,
        // Only a labelled ring's slices carry their labels, so only they need a text colour of their own.
        ...(labelled && sliceText?.some(Boolean) ? { labelColors: sliceText } : {}),
      };
      xml = type === 'Donut' ? doughnutChart({ ...shape, series: rings }) : pieChart({ ...shape, series: rings.slice(0, 1) });
    } else if (type === 'Bar' || type === 'Column') {
      // A label inside a single series' bar takes the text colour that reads on that bar's own fill.
      const inside = (i: number) =>
        (spec.negativePoints?.[i] ?? []).map((idx) => ({ idx, fmt: spec.numFmt, pos: 'inBase', linked: !!spec.labelsFromCells, ...(single && spec.pointTextColors?.[idx] ? { color: spec.pointTextColors[idx] } : {}) }));
      const bars = series.map((s, i) => ({ ...s, labelNumFmts: inside(i), ...(single && colors ? { points: colors.map((fill, idx) => ({ idx, fill })) } : {}) }));
      xml = barChart({ ...common, dir: type === 'Bar' ? 'bar' : 'col', topDown: type === 'Bar' && spec.topDown, dataLabels: true, series: bars });
    } else if (type === 'Line') {
      xml = lineChart({ ...common, dataLabels: true, series });
    } else {
      xml = areaChart({ ...common, dataLabels: true, labelLine: true, series: series.map((s) => ({ ...s, alpha: single ? 55 : 45 })) });
    }
    return { types: [type], round, xml };
  });
}
