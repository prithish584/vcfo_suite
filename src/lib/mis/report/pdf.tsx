import 'server-only';

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Fragment, type ComponentType, type ReactNode } from 'react';
import { Circle, Document, Font, G, Image, Line, Link, Page, Path, Polygon, Rect, StyleSheet, Svg, Text, View, renderToBuffer } from '@react-pdf/renderer';
import { niceTicks, profitLine } from '@/components/charts/chart-math';
import { exact, hours, monthLabel, monthLong, pct } from '../format';
import { BAND_ORDER, BAND_TEXT, bandHex, bandRuleText, type BandRule } from '../bands';
import { lateEntriesNote, lateEntriesTitle, reportStatusLabel } from '../close';
import { sbcLook, type MisLateEntries, type MisSnapshot } from '../model';
import { padToTotals, sectionModel, ytdNote, type SectionModel, type TableCell, type TableRow } from '../section-views';
import { orgPnl, type ChartItem } from '../sections';
import { DEFAULT_VIEWS, SECTION_KEYS, VIEW_OPTIONS, visibleViewOptions, type MisCharts, type MisSectionKey, type MisViews } from '../views';
import { hexOf, REPORT, SBC_SERIES, seriesColour } from './brand';
import { reportFileName } from './workbook';

/**
 * MIS — the PDF report, four A4 landscape pages.
 *
 * Page 1 is the dashboard laid out as the seniors' reference (owner, 2 Dec 2026): the SBC and VCFO
 * Suite logos with the title, the client, the month, the period and YTD; five KPI tiles with the
 * change against last month; the three sections side by side (Organisation, Client and Service line
 * level), each with a navy band, a row naming the section's four views (the one drawn is a navy
 * pill, the other three link to their section page), the chart in the chosen type and the view's
 * table; and the CFO notes strip along the bottom.
 *
 * Pages 2 to 4 hold one section each, with all four of its views in a 2 × 2 grid, and each section
 * fits on its one page (owner, 3 Dec 2026). Every part has a fixed height, worked out before drawing:
 * a table keeps the rows that fit and adds the rest up as "Others (n)", a donut's legend keeps the
 * rows that fit beside it, and a bar chart keeps the bars that fit. Tables side by side are padded
 * with blank ruled rows so their totals sit on one line, by the rule the Excel MIS sheet uses
 * (`padToTotals`). The note under a table is its first sentence only; the full method is said once,
 * in "How figures are worked out" on the last page, beside the only "Prepared with" line.
 *
 * The Client and Service line sections carry performance bands (owner, 10 Dec 2026,
 * src/lib/mis/bands.ts): a banded slice, bar or table dot takes its band's colour, a donut legend
 * row adds its note as a second line when there is room, banded margin bars show a dashed line at
 * the group's average, and a short key under each banded chart says how the bands were set.
 *
 * Every figure comes from `src/lib/mis/section-views.ts`, the model the dashboard and the Excel
 * read, and every amount is exact. Roboto is embedded (public/fonts) so ₹ and the true minus sign
 * print. Each view block is a named destination, so a link on page 1 lands on it, and each section
 * page links back to the summary.
 */

export type PdfOptions = {
  /** Each section's view, as chosen on the dashboard. */
  views?: MisViews;
  /** Each section's chart type, as chosen on the dashboard; a section left out uses its view's natural type. */
  charts?: Partial<MisCharts>;
  /** The published version's number, shown in the header. */
  versionSeq?: number | null;
};

/* ------------------------------------------------------------------------------------------ */
/* Fonts, page and colours                                                                     */
/* ------------------------------------------------------------------------------------------ */

const FONT_DIR = path.join(process.cwd(), 'public', 'fonts');
let fontsReady = false;
function registerFonts() {
  if (fontsReady) return;
  Font.register({
    family: 'Roboto',
    fonts: [
      { src: path.join(FONT_DIR, 'Roboto-Regular.ttf'), fontWeight: 400 },
      { src: path.join(FONT_DIR, 'Roboto-Medium.ttf'), fontWeight: 500 },
      { src: path.join(FONT_DIR, 'Roboto-Bold.ttf'), fontWeight: 700 },
    ],
  });
  // Keep words whole: react-pdf would otherwise hyphenate amounts and names across lines.
  Font.registerHyphenationCallback((word) => [word]);
  fontsReady = true;
}

/** The logos as PNG data URIs (react-pdf draws PNG and JPEG, not the app's WebP), read once. */
const logos: { sbc?: string; vcfo?: string } = {};
function logo(which: 'sbc' | 'vcfo'): string {
  logos[which] ??=
    `data:image/png;base64,${readFileSync(path.join(process.cwd(), 'public', ...(which === 'sbc' ? ['sbc-logo-light.png'] : ['client-portal', 'vcfo-logo-on-white.png']))).toString('base64')}`;
  return logos[which]!;
}

const PAGE_W = 841.89;
const PAGE_H = 595.28;
const PAD_X = 20;
const PAD_TOP = 14;
const PAD_BOTTOM = 18;
const GAP = 9;
const INNER = PAGE_W - PAD_X * 2;
/** The three columns: the service line table has the most columns, so it gets the most room. */
const COL_W = [Math.floor((INNER - GAP * 2) * 0.31), Math.floor((INNER - GAP * 2) * 0.31), Math.floor((INNER - GAP * 2) * 0.38)];
/** The branded trial look (dashboardStyle 'sbc', owner, 3 Dec 2026: the demo books) gives the three columns one width. */
const EQUAL_W = Array.from({ length: 3 }, () => Math.floor((INNER - GAP * 2) / 3));
const colWidths = (snap: MisSnapshot) => (sbcLook(snap) ? EQUAL_W : COL_W);
const CHART_H = 138;
/** Body rows a page-1 table keeps before the rest are added up as "Others". */
const MAX_ROWS = 8;

/** A table row, a donut legend row and the smallest bar row, in points. Every row has a fixed height. */
export const ROW_H = 9.4;
export const LEGEND_ROW_H = 8.4;
/** The second, smaller line under a legend row (a band's first names, or "Good · EBITDA 31.0%"). */
export const LEGEND_NOTE_H = 6;
const BAR_ROW_MIN = 7.2;
/**
 * The band key under a banded chart: three coloured dots and how this month's bands were set, in
 * one or two lines of small text (`bandKeyH`). On page 1 it is taken out of the chart's own height;
 * on a section page it is taken out of the table's room, so the smaller charts there keep their size.
 */
const BAND_KEY_SIZE = 4.8;
const BAND_KEY_LINE = BAND_KEY_SIZE * 1.15;
const BAND_KEY_PAD = 2;
/** The three dots and their gap before the key's text. */
const BAND_KEY_DOTS_W = 18.4;
/** The room a band dot adds before a table row's name: its left pad, the dot and its gap to the name. */
const BAND_DOT_W = 6;
/** The note under a table: at most two lines of 6pt. */
const NOTE_SIZE = 6;
const NOTE_H = 17;

/** A section page: its navy head, then two rows of two view blocks; the last page adds the method. */
const SEC_HEAD_H = 28;
const METHOD_H = 84;
const CELL_W = Math.floor((INNER - GAP) / 2);
const CELL_PAD = 5;
/** A view block's border and padding, top and bottom. */
const CELL_EDGE = CELL_PAD * 2 + 1.6;
const CELL_HEAD_H = 13;

/** The height of a view block on a section page; the last page leaves room for the method. */
export function cellHeight(last: boolean): number {
  return Math.floor((PAGE_H - PAD_TOP - PAD_BOTTOM - SEC_HEAD_H - GAP - (last ? METHOD_H + GAP : 0)) / 2) - 1;
}
const sectionChartH = (last: boolean) => (last ? 80 : 96);

/** The named destination of a view block on the section pages, and of page 1's header. */
const anchorOf = (section: MisSectionKey, view: string) => `mis-${section}-${view}`;
const SUMMARY_ANCHOR = 'mis-summary';

/** A view's name for page 1's link row, without the section's own noun ("Cost by Client" → "Cost"). */
export function shortViewLabel(label: string): string {
  return label.replace(/ by (Client|Service Line)$/, '').replace(/^Client Profitability %$/, 'Profitability %');
}

const C = {
  navy: hexOf(REPORT.navy),
  navyMid: hexOf(REPORT.navyMid),
  orange: hexOf(REPORT.orange),
  orangeSoft: hexOf(REPORT.orangeSoft),
  ink: hexOf(REPORT.ink),
  muted: hexOf(REPORT.muted),
  line: hexOf(REPORT.line),
  page: hexOf(REPORT.page),
  rowAlt: hexOf(REPORT.rowAlt),
  positive: hexOf(REPORT.positive),
  danger: hexOf(REPORT.danger),
  info: hexOf(REPORT.info),
  white: '#ffffff',
  others: '#9aa5b1',
};
/**
 * The calm look (dashboardStyle 'sbc', owner, 3 Dec 2026: "filled with blue and orange … remove
 * colours where there is no need, but do not show dim"): white headings with navy text in place of
 * navy bands, light grey table heads, totals marked by a rule rather than a fill, and navy icons on
 * a light tile. Text stays full-strength navy and ink; the charts keep their colours. Passed as a
 * prop: React context cannot be used here, because Next.js loads this module as server code.
 */
const calmOf = (snap: MisSnapshot) => sbcLook(snap);
const HEAD_GREY = '#E9EEF5';
const K = {
  band: { backgroundColor: C.white, borderBottom: `0.8pt solid ${C.line}` },
  bandTitle: { color: C.navy },
  secHead: { backgroundColor: C.white, borderBottom: `0.8pt solid ${C.line}`, border: `0.8pt solid ${C.line}` },
  secText: { color: C.ink },
  back: { color: C.navy },
  th: { backgroundColor: HEAD_GREY, color: C.navy },
  total: { backgroundColor: C.white, borderTop: `0.9pt solid ${C.navy}` },
  sub: { backgroundColor: '#F5F7FA' },
  iconTile: { backgroundColor: HEAD_GREY },
  iconText: { color: C.navy },
  period: { borderLeft: `0.8pt solid ${C.line}` },
  bar: { backgroundColor: C.navy },
  notesHead: { backgroundColor: C.white, borderRight: `0.8pt solid ${C.line}`, borderRadius: 0 },
  notesTitle: { color: C.navy },
};

const tone = (n: number, palette?: readonly string[]) => hexOf(palette ? palette[n % palette.length] : seriesColour(n));
/**
 * A chart item's colour: its performance band's (src/lib/mis/bands.ts) when it has one, as on the
 * dashboard, else its palette slot by `tone` or position.
 */
const itemColour = (it: ChartItem, n: number, palette?: readonly string[]) => (it.band ? bandHex(it.band) : tone(it.tone ?? n, palette));

/**
 * One view as the PDF draws it. A book on the branded trial look (MisSettings.dashboardStyle 'sbc',
 * owner, 3 Dec 2026: the demo books) has every chart as a donut; Monthly vs YTD, whose paired bars
 * have no donut, shows where the year's revenue went instead (direct costs, overheads, EBITDA).
 */
type PdfModel = SectionModel & { tight?: boolean; palette?: readonly string[] };

function pdfModel(snap: MisSnapshot, section: MisSectionKey, view: string, chosen?: MisCharts[MisSectionKey] | null): PdfModel {
  if (!sbcLook(snap)) return sectionModel(snap, section, view, chosen);
  const m: PdfModel = { ...sectionModel(snap, section, view, 'donut'), tight: true, palette: SBC_SERIES };
  if (m.empty || m.chart.kind !== 'pair') return m;
  const p = snap.ytd?.pnl ?? orgPnl(snap.statement);
  const items: ChartItem[] = [
    { label: 'Direct costs', value: p.direct },
    { label: 'Overheads', value: p.overheads },
    { label: 'EBITDA', value: p.ebitda },
  ].filter((i) => i.value > 0);
  return { ...m, chartTitle: snap.ytd ? 'Year to date: where the revenue went' : 'Where the revenue went', chart: { kind: 'donut', items, centreLabel: snap.ytd ? 'YTD revenue' : 'Revenue', centre: p.revenue }, chartKind: 'donut' };
}

/** Text the embedded font can draw: Roboto has ₹ and −, not the arrows an AI note may carry. */
export function pdfText(s: string): string {
  return s.replace(/▲/g, '+').replace(/▼/g, '-').replace(/→/g, '->').replace(/▸/g, '›').replace(/≈/g, '~').replace(/≥/g, '>=').replace(/≤/g, '<=');
}

function clip(label: string, chars: number): string {
  const t = pdfText(label);
  return t.length <= chars ? t : `${t.slice(0, Math.max(1, chars - 1)).trimEnd()}…`;
}

/**
 * Roboto's advance widths (em) for the characters tables hold, so a column can be sized to its
 * widest figure before drawing. Letters not listed count as an average lower-case letter.
 */
const ADVANCE: Record<string, number> = {
  ',': 0.2,
  '.': 0.26,
  ' ': 0.25,
  '₹': 0.6,
  '−': 0.57,
  '-': 0.28,
  '–': 0.56,
  '%': 0.73,
  '(': 0.34,
  ')': 0.35,
  ':': 0.24,
  '·': 0.26,
  '/': 0.41,
  '&': 0.62,
  '…': 0.79,
};
/** The width of `t` in Roboto at `size` points, a little generous for bold. */
export function textWidth(t: string, size: number, bold = false): number {
  let em = 0;
  for (const ch of t) em += ADVANCE[ch] ?? (/[0-9]/.test(ch) ? 0.562 : /[A-Z]/.test(ch) ? 0.66 : /[mwMW]/.test(ch) ? 0.85 : 0.52);
  return em * size * (bold ? 1.05 : 1);
}

/** How many lines `t` takes in `width` points, wrapping between words. */
function lineCount(t: string, size: number, width: number, bold = false): number {
  const words = t.split(/\s+/).filter(Boolean);
  if (!words.length) return 1;
  let lines = 1;
  let used = 0;
  const space = textWidth(' ', size, bold);
  for (const w of words) {
    const ww = textWidth(w, size, bold);
    if (used && used + space + ww > width) {
      lines++;
      used = ww;
    } else used += (used ? space : 0) + ww;
  }
  return lines;
}

/** react-pdf draws SVG text from props its types do not list (fontSize, fontFamily). */
type SvgTextProps = { x: number; y: number; fill?: string; fontSize?: number; fontFamily?: string; fontWeight?: number; textAnchor?: 'start' | 'middle' | 'end'; children: string };
const SvgTextBase = Text as unknown as ComponentType<SvgTextProps>;
/** SVG text in Roboto, so ₹ and the minus sign print inside charts too. */
const SvgText = (props: SvgTextProps) => <SvgTextBase fontFamily="Roboto" {...props} />;

const s = StyleSheet.create({
  page: { paddingTop: PAD_TOP, paddingBottom: PAD_BOTTOM, paddingHorizontal: PAD_X, fontSize: 7, fontFamily: 'Roboto', color: C.ink, backgroundColor: C.page },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  logos: { flexDirection: 'row', alignItems: 'center' },
  divider: { width: 0.8, height: 26, backgroundColor: C.line, marginHorizontal: 9 },
  titleBox: { marginLeft: 16 },
  title: { fontSize: 18, fontWeight: 700, color: C.navy },
  client: { fontSize: 10, fontWeight: 500, color: C.navyMid, marginTop: 1 },
  period: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', borderLeft: `1pt solid ${C.orange}`, paddingLeft: 10 },
  calIcon: { width: 24, height: 24, borderRadius: 4, backgroundColor: C.orange, alignItems: 'center', justifyContent: 'center', marginRight: 7 },
  month: { fontSize: 12, fontWeight: 700, color: C.navy },
  periodLine: { fontSize: 6.8, color: C.ink, marginTop: 1 },
  tiles: { flexDirection: 'row', gap: GAP, marginBottom: 8 },
  tile: { flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: C.white, border: `0.8pt solid ${C.line}`, borderRadius: 5, paddingVertical: 5, paddingHorizontal: 7 },
  tileIcon: { width: 22, height: 22, borderRadius: 11, backgroundColor: C.orange, alignItems: 'center', justifyContent: 'center', marginRight: 7 },
  tileIconText: { fontSize: 9, fontWeight: 700, color: C.white },
  tileLabel: { fontSize: 7.5, fontWeight: 700, color: C.navy },
  tileValue: { fontSize: 12.5, fontWeight: 700, color: C.navy, marginTop: 1 },
  tileChange: { flexDirection: 'row', alignItems: 'center', marginTop: 1 },
  cols: { flexDirection: 'row', gap: GAP },
  col: { backgroundColor: C.white, border: `0.8pt solid ${C.line}`, borderRadius: 5, overflow: 'hidden' },
  band: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.navy, borderBottom: `2pt solid ${C.orange}` },
  bandIcon: { backgroundColor: C.orange, width: 22, height: 20, alignItems: 'center', justifyContent: 'center' },
  bandTitle: { fontSize: 8.6, fontWeight: 700, color: C.white, paddingHorizontal: 7 },
  body: { padding: 6 },
  viewRow: { flexDirection: 'row', flexWrap: 'nowrap', alignItems: 'center', justifyContent: 'center', height: 12, marginBottom: 3, overflow: 'hidden' },
  viewPill: { fontSize: 6.2, fontWeight: 700, color: C.white, backgroundColor: C.navy, borderRadius: 7, paddingVertical: 1.5, paddingHorizontal: 6 },
  viewLink: { fontSize: 6.2, fontWeight: 500, color: C.info, textDecoration: 'underline' },
  viewSep: { fontSize: 6.2, color: C.muted, marginHorizontal: 3 },
  chart: { justifyContent: 'center', overflow: 'hidden' },
  tableTitle: { flexDirection: 'row', alignItems: 'center', height: 11, marginTop: 4, marginBottom: 3 },
  tableTitleBar: { width: 3, height: 9, backgroundColor: C.orange, marginRight: 4 },
  tableTitleText: { fontSize: 7.6, fontWeight: 700, color: C.navy, maxLines: 1, textOverflow: 'ellipsis' },
  tr: { flexDirection: 'row', alignItems: 'center', borderBottom: `0.4pt solid ${C.line}`, height: ROW_H },
  th: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.navy, color: C.white, fontWeight: 700 },
  sub: { backgroundColor: C.orangeSoft, fontWeight: 700 },
  total: { backgroundColor: C.orangeSoft, fontWeight: 700, borderTop: `0.8pt solid ${C.orange}` },
  rest: { color: C.muted },
  cellText: { paddingHorizontal: 3, maxLines: 1, textOverflow: 'ellipsis' },
  neg: { color: C.danger },
  note: { fontSize: NOTE_SIZE, color: C.muted, marginTop: 2, lineHeight: 1.2, maxLines: 2, textOverflow: 'ellipsis' },
  empty: { fontSize: 7, color: C.muted, textAlign: 'center', paddingVertical: 30 },
  legend: { flex: 1, marginLeft: 6, justifyContent: 'center', overflow: 'hidden' },
  legendRow: { flexDirection: 'row', alignItems: 'center', height: LEGEND_ROW_H, fontSize: 6.2 },
  legendLabel: { flex: 1, maxLines: 1, textOverflow: 'ellipsis' },
  swatch: { width: 6, height: 6, borderRadius: 1, marginRight: 4 },
  legendNote: { height: LEGEND_NOTE_H, fontSize: 5, color: C.muted, paddingLeft: 10, marginTop: -1.2, maxLines: 1, textOverflow: 'ellipsis' },
  bandKey: { flexDirection: 'row', alignItems: 'flex-start', paddingTop: BAND_KEY_PAD, overflow: 'hidden' },
  bandKeyDots: { flexDirection: 'row', gap: 1.2, marginRight: 3, marginTop: 0.8 },
  bandKeyText: { flex: 1, fontSize: BAND_KEY_SIZE, lineHeight: 1.15, color: C.muted, textOverflow: 'ellipsis' },
  dot: { width: 4, height: 4, borderRadius: 2 },
  notes: { flexDirection: 'row', marginTop: 8, backgroundColor: C.white, border: `0.8pt solid ${C.line}`, borderRadius: 5, padding: 6, gap: 10 },
  notesHead: { width: 120, backgroundColor: C.navy, borderRadius: 4, padding: 7, justifyContent: 'center' },
  notesTitle: { fontSize: 9, fontWeight: 700, color: C.white },
  noteBox: { flex: 1, borderLeft: `0.6pt solid ${C.line}`, paddingLeft: 8 },
  noteTag: { fontSize: 7.4, fontWeight: 700, marginBottom: 2 },
  noteText: { fontSize: 6.6, color: C.ink, lineHeight: 1.3, maxLines: 5, textOverflow: 'ellipsis' },
  footer: { position: 'absolute', bottom: 7, left: PAD_X, right: PAD_X, fontSize: 5.6, color: C.muted, flexDirection: 'row', justifyContent: 'space-between' },
  secHead: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.navy, borderBottom: `2pt solid ${C.orange}`, borderRadius: 4, marginBottom: SEC_HEAD_H - 22 },
  secSub: { fontSize: 7, color: C.white, marginLeft: 'auto', paddingRight: 8 },
  back: { fontSize: 6.8, fontWeight: 700, color: C.white, textDecoration: 'underline', paddingRight: 8 },
  gridRow: { flexDirection: 'row', gap: GAP },
  cell: { width: CELL_W, backgroundColor: C.white, border: `0.8pt solid ${C.line}`, borderRadius: 5, padding: CELL_PAD, overflow: 'hidden' },
  cellHead: { flexDirection: 'row', alignItems: 'center', height: CELL_HEAD_H - 2, marginBottom: 2 },
  cellTitle: { fontSize: 8.2, fontWeight: 700, color: C.navy },
  cellKind: { fontSize: 6, color: C.muted, marginLeft: 'auto', maxLines: 1 },
  method: { height: METHOD_H, marginTop: GAP, backgroundColor: C.white, border: `0.8pt solid ${C.line}`, borderRadius: 5, paddingVertical: 5, paddingHorizontal: 8, overflow: 'hidden' },
  methodTitle: { fontSize: 7.6, fontWeight: 700, color: C.navy, marginBottom: 3 },
  methodList: { flexDirection: 'row', columnGap: 14 },
  methodItem: { width: (INNER - 16 - 1.6 - 14) / 2, fontSize: 5.8, color: C.ink, lineHeight: 1.22, maxLines: 2, textOverflow: 'ellipsis', marginBottom: 2 },
});

/* ------------------------------------------------------------------------------------------ */
/* Fitting: legends, bars and tables to the room they have                                     */
/* ------------------------------------------------------------------------------------------ */

type Money = (n: number | null | undefined) => string;
type Drawn = ChartItem & { colour: string };

/** How many an "Others (n)" item stands for: its n, or one for a plain item. */
const countOf = (i: ChartItem) => Number(/^Others \((\d+)\)$/.exec(i.label)?.[1] ?? 1);

/**
 * At most `max` items. `additive` items (money) keep the first `max − 1` and add the rest up as
 * "Others (n)", so the chart still adds up; margins cannot be added up, so they keep the first
 * `max − 1` and say how many more there are (`more`). Pure; the PDF's legends and bars use it.
 */
export function fitItems<T extends ChartItem>(items: T[], max: number, additive: boolean, other: (i: ChartItem) => T = (i) => i as T): { items: T[]; more: number } {
  if (items.length <= max) return { items, more: 0 };
  const keep = items.slice(0, Math.max(0, max - 1));
  const rest = items.slice(keep.length);
  if (!additive) return { items: keep, more: rest.reduce((t, i) => t + countOf(i), 0) };
  const merged = other({ label: `Others (${rest.reduce((t, i) => t + countOf(i), 0)})`, value: rest.reduce((t, i) => t + i.value, 0) });
  return { items: [...keep, merged], more: 0 };
}

/** The donut legend rows that fit in `h` points, one row kept for the "not a slice" line when needed. */
export function legendRowsFit(h: number, withNote = false): number {
  return Math.max(1, Math.floor(h / LEGEND_ROW_H) - (withNote ? 1 : 0));
}

/** A slice gets a percentage on the ring only from this share of the ring up (owner, 3 Dec 2026, option A). */
export const RING_LABEL_MIN = 0.05;

/** A slice as drawn: its share of the ring, its legend figure and its ring label (null under 5%). */
export type DonutSlice = Drawn & { share: number; figure: string; ring: string | null };

/**
 * A donut's slices and legend for a chart `h` points tall: the items above zero, capped to the
 * legend rows that fit (the rest added up as one grey "Others (n)" slice), and whether a line must
 * say that a figure at or below zero is not a slice. A slice of 5% of the ring or more carries its
 * figure on the ring; a smaller one has no ring label, and its exact figure stays in the legend.
 * The figure is the slice's share, or for a margin donut the item's own margin. A banded item takes
 * its band's colour. `notes` is true when every legend row's second line (`note`) fits in `h` as
 * well; otherwise the legend shows the names only, so it never runs out of its box. Pure.
 */
export function donutPlan(items: ChartItem[], h: number, margins: boolean, palette?: readonly string[], counts = false): { slices: DonutSlice[]; dropped: boolean; notes: boolean } {
  const all = items.map((it, i) => ({ ...it, colour: itemColour(it, i, palette) }));
  // Margins are fractions, so the half-rupee floor that hides money dust would hide every slice.
  const shown = all.filter((i) => i.value > (margins ? 0 : 0.5));
  const dropped = shown.length < all.length;
  const fitted = fitItems(shown, legendRowsFit(h, dropped), true, (i) => ({ ...i, colour: C.others })).items;
  const total = fitted.reduce((t, i) => t + i.value, 0) || 1;
  const slices = fitted.map((it) => {
    const share = it.value / total;
    // A merged margin slice is a sum of margins, which is no one's margin, so it has no figure.
    const figure = margins ? (it.colour === C.others ? '' : pct(it.value, 2)) : pct(share, 1);
    // A donut of margin ranges (`counts`) writes each range's count on the ring; its legend keeps the share.
    return { ...it, share, figure, ring: share >= RING_LABEL_MIN && figure ? (margins ? pct(it.value, 1) : counts ? String(Math.round(it.value)) : figure) : null };
  });
  const noted = slices.filter((x) => x.note).length;
  const notes = noted > 0 && slices.length * LEGEND_ROW_H + noted * LEGEND_NOTE_H + (dropped ? LEGEND_ROW_H : 0) <= h;
  return { slices, dropped, notes };
}

/** The ring label's colour on a slice: dark on a light fill (the grey of a row with no band, the lightest margin ranges), else white. */
export const ringTextColour = (it: Pick<ChartItem, 'band'>) => (it.band && BAND_TEXT[it.band] !== 'FFFFFF' ? `#${BAND_TEXT[it.band]}` : C.white);

function Empty({ text }: { text: string }) {
  return <Text style={s.empty}>{pdfText(text)}</Text>;
}

/* ------------------------------------------------------------------------------------------ */
/* Charts                                                                                      */
/* ------------------------------------------------------------------------------------------ */

/** The bars that fit in `chartH`: money bars add the rest up as "Others"; margin bars say how many more the table has. */
function barFit(given: ChartItem[], chartH: number, format: 'money' | 'pct') {
  return fitItems(given, Math.max(2, Math.floor(chartH / BAR_ROW_MIN)), format === 'money');
}

/** True when margin bars draw the dashed average line: the bands have a positive average that lies on the bars' scale. Pure. */
export function averageOnScale(items: ChartItem[], format: 'money' | 'pct', bands: BandRule | undefined): boolean {
  return format === 'pct' && Boolean(bands) && bands!.average > 0 && bands!.average <= Math.max(0, ...items.map((i) => i.value));
}

/** The line under a banded chart, as the dashboard words it (src/views/mis/dashboard/SectionChart.tsx). Pure. */
export function bandKeyText(bands: BandRule, dashed: boolean): string {
  return pdfText(`${bandRuleText(bands)}${dashed ? ' · The dashed line is the average.' : ''}`);
}

/**
 * The band key of a view drawn `width` points wide in a chart `h` points tall: its text, its lines
 * (one, or two when it does not fit on one) and its height. Null when the view has no bands, or its
 * chart is a line or paired bars, or there is nothing to draw. Pure.
 */
export function bandKeyPlan(m: Pick<SectionModel, 'chart' | 'bands'>, width: number, h: number): { text: string; lines: number; height: number } | null {
  const c = m.chart;
  // The key sits under bars only: donuts carry no band colours (owner, 10 Dec 2026).
  if (!m.bands || c.kind !== 'bar' || !c.items.length) return null;
  // The dashed-line note goes on only when the line is drawn: margin bars whose scale reaches the average.
  const dashed = c.kind === 'bar' && averageOnScale(barFit(c.items, h, c.format).items, c.format, m.bands);
  const text = bandKeyText(m.bands, dashed);
  const lines = textWidth(text, BAND_KEY_SIZE) + BAND_KEY_DOTS_W <= width ? 1 : 2;
  return { text, lines, height: Math.ceil(BAND_KEY_PAD + lines * BAND_KEY_LINE + 1) };
}

/** The band key: the three band colours as dots, then how this month's bands were set. */
function BandKey({ text, lines, height }: { text: string; lines: number; height: number }) {
  return (
    <View style={[s.bandKey, { height }]}>
      <View style={s.bandKeyDots}>
        {BAND_ORDER.map((b) => (
          <View key={b} style={[s.dot, { backgroundColor: bandHex(b) }]} />
        ))}
      </View>
      <Text style={[s.bandKeyText, { maxLines: lines }]}>{text}</Text>
    </View>
  );
}

function BarChart({ items: given, width, format, money, h: chartH, palette, bands }: { items: ChartItem[]; width: number; format: 'money' | 'pct'; money: Money; h: number; palette?: readonly string[]; bands?: BandRule }) {
  if (!given.length) return <Empty text="Nothing to draw this month." />;
  const fit = barFit(given, chartH, format);
  const items = fit.items;
  const w = width;
  const size = 5.6;
  const labelW = Math.max(60, Math.min(110, Math.round(w * 0.24)));
  const valueW = 58;
  const area = w - labelW - valueW - 6;
  const lo = Math.min(0, ...items.map((i) => i.value));
  const hi = Math.max(0, ...items.map((i) => i.value));
  const span = hi - lo || 1;
  const zeroX = labelW + ((0 - lo) / span) * area;
  const rows = items.length + (fit.more ? 1 : 0);
  const rowH = Math.min(15, chartH / rows);
  const barH = Math.max(3.4, rowH * 0.62);
  const h = rowH * rows;
  const chars = Math.max(6, Math.floor((labelW - 4) / (size * 0.52)));
  // Banded margin bars carry a dashed line at the group's average margin, the line between Good and Average.
  const averageX = averageOnScale(items, format, bands) ? zeroX + (bands!.average / span) * area : null;
  return (
    <View style={[s.chart, { height: chartH }]}>
      <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
        {items.map((it, i) => {
          const bw = (Math.abs(it.value) / span) * area;
          const x = it.value >= 0 ? zeroX : zeroX - bw;
          const mid = i * rowH + rowH / 2 + 2;
          const merged = /^Others \(\d+\)$/.test(it.label) && i === items.length - 1 && given.length > items.length;
          return (
            <G key={`${it.label}-${i}`}>
              <SvgText x={labelW - 4} y={mid} fontSize={size} fill={C.ink} textAnchor="end">
                {clip(it.label, chars)}
              </SvgText>
              <Rect x={x} y={i * rowH + (rowH - barH) / 2} width={Math.max(bw, 0.6)} height={barH} rx={1.2} fill={it.band ? bandHex(it.band) : it.value < 0 ? C.danger : merged ? C.others : itemColour(it, i, palette)} />
              <SvgText x={w} y={mid} fontSize={size} fill={it.value < 0 ? C.danger : C.ink} textAnchor="end">
                {format === 'pct' ? pct(it.value, 2) : money(it.value)}
              </SvgText>
            </G>
          );
        })}
        {fit.more ? (
          <SvgText x={labelW - 4} y={items.length * rowH + rowH / 2 + 2} fontSize={size} fill={C.muted} textAnchor="end">
            {`+${fit.more} more in the table`}
          </SvgText>
        ) : null}
        <Line x1={zeroX} x2={zeroX} y1={0} y2={items.length * rowH} stroke={C.line} strokeWidth={0.6} />
        {averageX !== null ? <Line x1={averageX} x2={averageX} y1={0} y2={items.length * rowH} stroke={C.muted} strokeWidth={0.8} strokeDasharray="2,1.5" /> : null}
      </Svg>
    </View>
  );
}

function slicePath(cx: number, cy: number, R: number, r: number, a0: number, a1: number): string {
  const end = Math.min(a1, a0 + Math.PI * 2 - 0.0005);
  const p = (rad: number, a: number) => `${(cx + rad * Math.sin(a)).toFixed(2)},${(cy - rad * Math.cos(a)).toFixed(2)}`;
  const large = end - a0 > Math.PI ? 1 : 0;
  return `M${p(R, a0)} A${R},${R} 0 ${large} 1 ${p(R, end)} L${p(r, end)} A${r},${r} 0 ${large} 0 ${p(r, a0)} Z`;
}

/**
 * The reference's donut: a thick ring, the total in the middle, the legend beside it with each
 * share, capped to the rows that fit in the chart's height. A margin donut (`format: 'pct'`) sizes
 * its slices by margin but shows each item's own margin in the legend and the firm's margin in the
 * middle, since a share of the margins' total means nothing. A count donut (`format: 'count'`, a
 * banded client view drawn as a donut) sizes its slices by the number of clients in each band, shows
 * each slice's share on the ring and in the legend like a money donut, and the whole count in the middle.
 */
function DonutChart({
  items,
  centreLabel,
  centre,
  money,
  format = 'money',
  centreFormat = format,
  h,
  width,
  tight = false,
  palette,
}: {
  items: ChartItem[];
  centreLabel: string;
  centre: number;
  money: Money;
  format?: 'money' | 'pct' | 'count';
  centreFormat?: 'money' | 'pct' | 'count';
  h: number;
  width: number;
  tight?: boolean;
  palette?: readonly string[];
}) {
  const margins = format === 'pct';
  const { slices, dropped, notes } = donutPlan(items, h, margins, palette, format === 'count');
  if (!slices.length) return <Empty text="Nothing above zero to draw this month." />;
  // `tight` (the trial look): a bigger ring and a legend only as wide as its longest name, the pair centred, so no gap opens between a name and its share.
  const D = tight ? Math.min(190, h - 4, Math.floor(width * 0.5)) : Math.min(118, h - 4, Math.floor(width * 0.42));
  const figW = margins ? 30 : 26;
  // A legend note is set smaller than the name, so it needs less room per letter; a long one ends in "…".
  const longest = Math.max(...slices.map((x) => Math.max(pdfText(x.label).length * 3.25, notes && x.note ? pdfText(x.note).length * 2.6 : 0)));
  const labelW = Math.max(30, Math.min(longest + 4, width - D - 14 - figW - 10));
  const R = D / 2 - 1;
  const r = R * 0.66;
  const ringSize = D < 90 ? 4.6 : 5.2;
  let a = 0;
  return (
    <View style={[s.chart, { height: h, flexDirection: 'row', alignItems: 'center' }, tight ? { justifyContent: 'center', gap: 10 } : {}]}>
      <Svg width={D} height={D} viewBox={`0 0 ${D} ${D}`}>
        {slices.map((it, i) => {
          const a0 = a;
          a += it.share * Math.PI * 2;
          return <Path key={`${it.label}-${i}`} d={slicePath(D / 2, D / 2, R, r, a0, a)} fill={it.colour} stroke={C.white} strokeWidth={1} />;
        })}
        {slices.map((it, i) => {
          if (!it.ring) return null;
          // The label sits on the middle of the ring, at the middle of its slice.
          const before = slices.slice(0, i).reduce((t, x) => t + x.share, 0);
          const mid = (before + it.share / 2) * Math.PI * 2;
          const rad = (R + r) / 2;
          return (
            <SvgText key={`ring-${i}`} x={D / 2 + rad * Math.sin(mid)} y={D / 2 - rad * Math.cos(mid) + ringSize * 0.36} fontSize={ringSize} fontWeight={700} fill={ringTextColour(it)} textAnchor="middle">
              {it.ring}
            </SvgText>
          );
        })}
        <SvgText x={D / 2} y={D / 2 - 4} fontSize={D < 90 ? 5.2 : 6} fontWeight={700} fill={C.navy} textAnchor="middle">
          {clip(centreLabel, Math.floor((r * 2 - 4) / 3))}
        </SvgText>
        <SvgText x={D / 2} y={D / 2 + 6} fontSize={D < 90 ? 6 : 6.8} fontWeight={700} fill={C.navy} textAnchor="middle">
          {centreFormat === 'pct' ? pct(centre, 2) : centreFormat === 'count' ? String(Math.round(centre)) : money(centre)}
        </SvgText>
      </Svg>
      <View style={[s.legend, { height: h }, tight ? { flexGrow: 0, flexShrink: 0, flexBasis: labelW + figW + 10, marginLeft: 0, width: labelW + figW + 10 } : {}]}>
        {slices.map((it, i) => (
          <Fragment key={`${it.label}-${i}`}>
            <View style={s.legendRow}>
              <View style={[s.swatch, { backgroundColor: it.colour }]} />
              <Text style={tight ? [s.legendLabel, { flexGrow: 0, flexShrink: 0, flexBasis: labelW, width: labelW }] : s.legendLabel}>{pdfText(it.label)}</Text>
              <Text style={{ width: figW, textAlign: 'right', fontWeight: 700 }}>{it.figure}</Text>
            </View>
            {/* The second line (a band's first names, or a line's band and margin), under the name and one line only. */}
            {notes && it.note ? <Text style={[s.legendNote, tight ? { width: labelW + figW } : {}]}>{pdfText(it.note)}</Text> : null}
          </Fragment>
        ))}
        {dropped ? (
          <Text style={{ fontSize: 5.2, color: C.muted, height: LEGEND_ROW_H, maxLines: 1, textOverflow: 'ellipsis' }}>A figure at or below zero is not a slice; see the table.</Text>
        ) : null}
      </View>
    </View>
  );
}

type LinePoint = { label: string; value: number; delta: number; kind: 'total' | 'delta' };

/** The line: green where it rises, red where it falls; running totals are hollow points. */
function LineChart({ points, width, format, money, h: chartH }: { points: LinePoint[]; width: number; format: 'money' | 'pct'; money: Money; h: number }) {
  if (!points.length) return <Empty text="Nothing to draw this month." />;
  const w = width;
  const h = chartH - 4;
  const pad = { l: 6, r: 52, t: 8, b: 14 };
  const fmt = (v: number) => (format === 'pct' ? pct(v, 1) : money(v));
  const ticks = niceTicks(Math.min(...points.map((p) => p.value)), Math.max(...points.map((p) => p.value)), 4);
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const plotW = w - pad.l - pad.r;
  const n = points.length;
  const inset = Math.min(18, plotW / (2 * n));
  const step = n > 1 ? (plotW - 2 * inset) / (n - 1) : plotW;
  const x = (i: number) => (n === 1 ? pad.l + plotW / 2 : pad.l + inset + i * step);
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo || 1)) * (h - pad.t - pad.b);
  const colour = (d: number) => (Math.abs(d) < 0.000001 ? C.muted : d > 0 ? C.positive : C.danger);
  // Labels stay inside the plot: every other one is dropped when the points are close together.
  const every = step < 14 ? Math.ceil(14 / Math.max(step, 1)) : 1;
  const chars = Math.max(4, Math.floor((step * every) / 2.8));
  return (
    <View style={[s.chart, { height: chartH }]}>
      <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
        {ticks.map((t) => (
          <G key={`t${t}`}>
            <Line x1={pad.l} x2={w - pad.r + 3} y1={y(t)} y2={y(t)} stroke={C.line} strokeWidth={0.5} />
            <SvgText x={w - pad.r + 5} y={y(t) + 2} fontSize={5} fill={C.muted}>
              {fmt(t)}
            </SvgText>
          </G>
        ))}
        {points.slice(1).map((p, i) => (
          <Line key={`s${i}`} x1={x(i)} y1={y(points[i].value)} x2={x(i + 1)} y2={y(p.value)} stroke={colour(p.value - points[i].value)} strokeWidth={1.6} strokeLinecap="round" />
        ))}
        {points.map((p, i) =>
          p.kind === 'total' ? (
            <Circle key={`p${i}`} cx={x(i)} cy={y(p.value)} r={2.6} fill={C.white} stroke={C.navy} strokeWidth={1.2} />
          ) : (
            <Circle key={`p${i}`} cx={x(i)} cy={y(p.value)} r={2} fill={colour(p.delta)} />
          ),
        )}
        {points.map((p, i) =>
          i % every && i !== n - 1 ? null : (
            <SvgText
              key={`l${i}`}
              x={i === 0 && n > 1 ? pad.l : i === n - 1 && n > 1 ? x(i) + inset : x(i)}
              y={h - 3}
              fontSize={5}
              fill={C.ink}
              textAnchor={i === 0 && n > 1 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle'}
            >
              {clip(p.label, chars)}
            </SvgText>
          ),
        )}
      </Svg>
    </View>
  );
}

/**
 * A view's chart and, under a banded one, its band key, in `h` points together: the key's height
 * comes out of the chart's. `keyApart` (a section page) adds the key's height to `h` instead, so the
 * chart keeps its size; the section page plan leaves the room for it under the table's rows.
 */
function ViewChart({ m, width, money, h, keyApart = false }: { m: SectionModel; width: number; money: Money; h: number; keyApart?: boolean }) {
  const key = bandKeyPlan(m, width, h);
  if (!key) return <ChartOf m={m} width={width} money={money} h={h} />;
  const chartH = keyApart ? h : h - key.height;
  return (
    <View style={{ height: chartH + key.height }}>
      <ChartOf m={m} width={width} money={money} h={chartH} />
      <BandKey {...key} />
    </View>
  );
}

function ChartOf({ m, width, money, h }: { m: SectionModel; width: number; money: Money; h: number }) {
  const c = m.chart;
  if (c.kind === 'donut')
    return (
      <DonutChart
        items={c.items}
        centreLabel={c.centreLabel}
        centre={c.centre}
        money={money}
        format={c.format ?? 'money'}
        centreFormat={c.centreFormat ?? c.format ?? 'money'}
        h={h}
        width={width}
        tight={(m as PdfModel).tight}
        palette={(m as PdfModel).palette}
      />
    );
  if (c.kind === 'bar') return <BarChart items={c.items} width={width} format={c.format} money={money} h={h} palette={(m as PdfModel).palette} bands={m.bands} />;
  if (c.kind === 'pair') {
    const items = c.items.flatMap((i) => [
      { label: `${i.label} · ${c.aLabel}`, value: i.a, tone: 1 },
      { label: `${i.label} · avg`, value: i.b, tone: 2 },
    ]);
    return <BarChart items={items} width={width} format="money" money={money} h={h} />;
  }
  const points = c.plain ? c.steps.map((st, i) => ({ label: st.label, value: st.value, delta: i ? st.value - c.steps[i - 1].value : 0, kind: 'delta' as const })) : profitLine(c.steps).points;
  return <LineChart points={points} width={width} format={c.format ?? 'money'} money={money} h={h} />;
}

/* ------------------------------------------------------------------------------------------ */
/* Tables                                                                                      */
/* ------------------------------------------------------------------------------------------ */

function cellText(c: TableCell, money: Money): string {
  if (c.format === 'text') return pdfText(String(c.value ?? ''));
  if (c.value === null) return '–';
  if (typeof c.value === 'string') return pdfText(c.value);
  if (c.format === 'pct') return pct(c.value, 2);
  if (c.format === 'hours') return hours(c.value);
  return money(c.value);
}

/**
 * At most `max` body rows; the rest are added up as "Others (n)" so the table still adds up to
 * its total. Percentages cannot be added up, so the Others row shows a dash in a percentage column
 * (a share or a margin) beside its summed amounts; a table of percentages only says how many more
 * rows the Excel has.
 */
export function capRows(m: Pick<SectionModel, 'rows'>, max = MAX_ROWS): { rows: TableRow[]; more: number } {
  const body = m.rows.filter((r) => !r.kind);
  if (body.length <= max) return { rows: m.rows, more: 0 };
  const keep = body.slice(0, max - 1);
  const rest = body.slice(max - 1);
  const foot = m.rows.filter((r) => r.kind);
  const additive = rest[0].cells.some((c, i) => i > 0 && (c.format === 'money' || c.format === 'hours'));
  if (!additive) return { rows: [...body.slice(0, max), ...foot], more: body.length - max };
  const others: TableRow = {
    cells: rest[0].cells.map((c, i) => {
      if (i === 0) return { value: `Others (${rest.length})`, format: 'text' };
      if (c.format === 'text') return { value: '', format: 'text' };
      if (c.format === 'pct') return { value: null, format: 'pct' };
      const vals = rest.map((r) => r.cells[i].value).filter((v): v is number => typeof v === 'number');
      return { value: vals.length ? vals.reduce((t, v) => t + v, 0) : null, format: c.format };
    }),
  };
  return { rows: [...keep, others, ...foot], more: 0 };
}

/** A table as drawn: its columns, padded rows (null is a blank ruled row) and sizes. */
export type TablePlan = {
  head: string[];
  rows: Array<TableRow | null>;
  /** Column widths in points; the name column takes what the figures leave. */
  widths: number[];
  font: number;
  /** Lines of the head row, the same for every table side by side. */
  headLines: number;
  more: number;
};

const headFont = (font: number) => font - 0.3;
const headHeight = (lines: number, font: number) => lines * headFont(font) * 1.2 + 4;

/** The columns `cols` of a table. */
function pickCols<T>(xs: T[], cols: number[] | null): T[] {
  return cols ? cols.map((i) => xs[i]) : xs;
}

/**
 * The widths a table needs at `font`: each figure column as wide as its widest figure (and the
 * longest word of its head), the name column the rest. Null when the name column would be narrower
 * than `minName`.
 */
function widthsFor(head: string[], rows: TableRow[], width: number, font: number, minName: number, money: Money): number[] | null {
  const nums = head.slice(1).map((h, j) => {
    const i = j + 1;
    const figures = rows.map((r) => (r.cells[i] ? textWidth(cellText(r.cells[i], money), font, Boolean(r.kind && r.kind !== 'rest')) : 0));
    const word = Math.max(0, ...pdfText(h).split(/\s+/).map((w) => textWidth(w, headFont(font), true)));
    return Math.ceil(Math.max(30, word, ...figures) + 7);
  });
  const name = width - nums.reduce((t, w) => t + w, 0);
  return name >= minName ? [name, ...nums] : null;
}

/**
 * How one table is drawn in `width` points: every column at the largest font that fits, and on page 1
 * (`compact`) the dashboard's columns (`compactCols`) when every column cannot fit. Rows are already
 * capped; padding comes later.
 */
function layoutTable(m: SectionModel, rows: TableRow[], width: number, money: Money, opts: { compact: boolean; minName: number }): Omit<TablePlan, 'rows' | 'more' | 'headLines'> & { rows: TableRow[]; headLines: number } {
  const compactCols = opts.compact ? (m.compactCols?.filter((i) => i >= 0 && i < m.head.length) ?? null) : null;
  const tries: Array<{ cols: number[] | null; font: number }> = [
    { cols: null, font: 5.6 },
    { cols: null, font: 5.2 },
    ...(compactCols && compactCols.length < m.head.length ? [5.6, 5.2, 4.8].map((font) => ({ cols: compactCols, font })) : []),
    { cols: null, font: 4.8 },
    { cols: null, font: 4.4 },
  ];
  // On a section page every column stays; only the font shrinks.
  const order = opts.compact ? tries : tries.filter((t) => !t.cols);
  for (const t of order) {
    const head = pickCols(m.head, t.cols);
    const picked = rows.map((r) => ({ ...r, cells: pickCols(r.cells, t.cols) }));
    const widths = widthsFor(head, picked, width, t.font, opts.minName, money);
    if (widths) return { head, rows: picked, widths, font: t.font, headLines: Math.min(3, Math.max(...head.map((h, i) => lineCount(pdfText(h), headFont(t.font), widths[i] - 6, true)))) };
  }
  // Nothing fits: the smallest font, the figure columns shared out evenly; long text ends in "…".
  const font = 4.4;
  const each = (width * 0.8) / Math.max(1, m.head.length - 1);
  const widths = [width - each * (m.head.length - 1), ...m.head.slice(1).map(() => each)];
  return { head: m.head, rows, widths, font, headLines: 3 };
}

/**
 * Tables that sit side by side, planned together (owner, 3 Dec 2026): each keeps the body rows its
 * `maxBody` allows (the rest added up as "Others (n)"), then all are padded with blank ruled rows to
 * the same length, trailing totals last (`padToTotals`, the Excel MIS sheet's rule), and share the
 * tallest head, so their total rows sit on one line. `maxBody(headLines)` may depend on the head's
 * height, so the plan is redone when a head turns out taller than assumed. Pure.
 */
export function alignTables(
  models: SectionModel[],
  widths: number[],
  maxBody: (m: SectionModel, headLines: number) => number,
  money: Money = exact,
  opts: { compact: boolean; minName: number } = { compact: false, minName: 70 },
): Array<TablePlan | null> {
  let headLines = 1;
  for (let pass = 0; ; pass++) {
    const capped = models.map((m) => (m.empty ? null : capRows(m, Math.max(2, maxBody(m, headLines)))));
    const laid = capped.map((c, i) => (c ? layoutTable(models[i], c.rows, widths[i], money, opts) : null));
    const lines = Math.max(1, ...laid.map((l) => l?.headLines ?? 1));
    if (lines > headLines && pass < 3) {
      headLines = lines;
      continue;
    }
    const length = Math.max(0, ...laid.map((l) => l?.rows.length ?? 0));
    return laid.map((l, i) =>
      l
        ? {
            ...l,
            headLines: Math.max(lines, headLines),
            rows: padToTotals<TableRow | null>(l.rows, length, (r) => r?.kind === 'total', () => null),
            more: capped[i]!.more,
          }
        : null,
    );
  }
}

/** The sentences of a note, without the YTD line (said once in the page's header). */
function sentences(note: string | null, ytd: string | null): string[] {
  return (note ?? '')
    .split(/(?<=[.!?])\s+(?=[A-Z‘“(])/)
    .map((x) => x.trim())
    .filter((x) => x && x !== ytd);
}

/** The line under a table: how many more rows the Excel has, then the note's first sentence only. */
export function tableNote(m: SectionModel, ytd: string | null, more = 0): string | null {
  const first = sentences(m.note, ytd)[0] ?? null;
  const parts = [more ? `${more} more row${more === 1 ? '' : 's'} in the Excel report.` : null, first].filter(Boolean);
  return parts.length ? pdfText(parts.join(' ')) : null;
}

/** "How figures are worked out": every view's note, sentence by sentence, each said once. Pure. */
export function methodNotes(models: SectionModel[], ytd: string | null): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of models)
    for (const x of sentences(m.note, ytd)) {
      const t = pdfText(x.replace(/^Note:\s*/, ''));
      if (!seen.has(t)) {
        seen.add(t);
        out.push(t);
      }
    }
  return out;
}

/** A planned table: the head, the rows (blank rows ruled and empty), then the short note. */
function Table({ plan, money, note, calm = false }: { plan: TablePlan; money: Money; note: string | null; calm?: boolean }) {
  const { widths, font } = plan;
  const hf = headFont(font);
  let plain = 0;
  return (
    <View>
      <View style={[s.th, calm ? K.th : {}, { height: headHeight(plan.headLines, font) }]}>
        {plan.head.map((h, i) => (
          <Text key={`${h}-${i}`} style={{ width: widths[i], paddingHorizontal: 3, fontSize: hf, lineHeight: 1.2, textAlign: i ? 'right' : 'left', maxLines: plan.headLines, textOverflow: 'ellipsis' }}>
            {pdfText(h)}
          </Text>
        ))}
      </View>
      {plan.rows.map((r, n) => {
        if (!r) return <View key={n} style={[s.tr, { backgroundColor: C.white }]} />;
        const zebra = !r.kind && plain++ % 2 ? { backgroundColor: C.rowAlt } : {};
        return (
          <View key={n} style={[s.tr, { fontSize: font }, r.kind === 'total' ? [s.total, calm ? K.total : {}] : r.kind === 'subtotal' ? [s.sub, calm ? K.sub : {}] : r.kind === 'rest' ? s.rest : zebra]} wrap={false}>
            {r.cells.map((c, i) => {
              const text = (
                <Text
                  key={i}
                  style={[
                    s.cellText,
                    i === 0 && r.band ? { flex: 1, paddingLeft: 2 } : { width: widths[i], textAlign: i && c.format !== 'text' ? 'right' : 'left' },
                    typeof c.value === 'number' && c.value < -0.005 && c.format !== 'text' ? s.neg : {},
                  ]}
                >
                  {cellText(c, money)}
                </Text>
              );
              // A banded row (Client and Service line sections) has a dot of its band's colour before its name, as on the dashboard.
              return i === 0 && r.band ? (
                <View key={i} style={{ width: widths[0], flexDirection: 'row', alignItems: 'center', paddingLeft: 3 }}>
                  <View style={[s.dot, { backgroundColor: bandHex(r.band) }]} />
                  {text}
                </View>
              ) : (
                text
              );
            })}
          </View>
        );
      })}
      {note ? <Text style={s.note}>{note}</Text> : null}
    </View>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Page parts                                                                                  */
/* ------------------------------------------------------------------------------------------ */

function BandIcon({ section, calm = false }: { section: MisSectionKey; calm?: boolean }) {
  return (
    <View style={[s.bandIcon, calm ? { backgroundColor: C.navy } : {}]}>
      <Svg width={10} height={10} viewBox="0 0 10 10">
        {section === 'org' ? (
          <G>
            <Rect x={0} y={6} width={2.4} height={4} fill={C.white} />
            <Rect x={3.8} y={3} width={2.4} height={7} fill={C.white} />
            <Rect x={7.6} y={0} width={2.4} height={10} fill={C.white} />
          </G>
        ) : section === 'clients' ? (
          <G>
            <Circle cx={5} cy={3} r={2.4} fill={C.white} />
            <Path d="M0.5,10 C0.5,6 9.5,6 9.5,10 Z" fill={C.white} />
          </G>
        ) : (
          <G>
            <Polygon points="5,0 10,2.6 5,5.2 0,2.6" fill={C.white} />
            <Polygon points="0,5 5,7.6 10,5 10,7 5,9.6 0,7" fill={C.white} />
          </G>
        )}
      </Svg>
    </View>
  );
}

const bandTitle = (title: string) => `Profitability – ${title.replace(' level', ' Level')}`;

/** The section's four views: the one drawn is a navy pill, each other one links to its block on the section page. */
function ViewLinks({ m }: { m: SectionModel }) {
  const options = m.viewMenu ?? (visibleViewOptions(m.section) as Array<{ key: string; label: string }>);
  return (
    <View style={s.viewRow}>
      {options.map((o, i) => (
        <Fragment key={o.key}>
          {i ? <Text style={s.viewSep}>·</Text> : null}
          {o.key === m.view ? (
            <Text style={s.viewPill}>{pdfText(shortViewLabel(o.label))}</Text>
          ) : (
            <Link src={`#${anchorOf(m.section, o.key)}`} style={s.viewLink}>
              <Text>{pdfText(shortViewLabel(o.label))}</Text>
            </Link>
          )}
        </Fragment>
      ))}
    </View>
  );
}

/** The inner width of a page-1 column (its padding and border taken off). */
const colInner = (w: number) => w - 12 - 1.6;

function Column({ m, width, money, plan, ytd }: { m: SectionModel; width: number; money: Money; plan: TablePlan | null; ytd: string | null }) {
  const calm = Boolean((m as PdfModel).tight);
  return (
    <View style={[s.col, { width }, (m as PdfModel).tight ? BOX_EDGE : {}]}>
      <View style={[s.band, calm ? K.band : {}]}>
        <BandIcon section={m.section} calm={calm} />
        <Text style={[s.bandTitle, calm ? K.bandTitle : {}]}>{bandTitle(m.title)}</Text>
      </View>
      <View style={s.body}>
        <ViewLinks m={m} />
        {m.empty || !plan ? (
          <Empty text={m.empty ?? ''} />
        ) : (
          <>
            <ViewChart m={m} width={colInner(width)} money={money} h={CHART_H} />
            <View style={s.tableTitle}>
              <View style={[s.tableTitleBar, calm ? K.bar : {}]} />
              <Text style={s.tableTitleText}>{pdfText(m.tableTitle)}</Text>
            </View>
            <Table plan={plan} money={money} note={tableNote(m, ytd, plan.more)} calm={calm} />
          </>
        )}
      </View>
    </View>
  );
}

function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function periodRange(from: string, to: string = from): string {
  const [fy, fm] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  return `1-${MON[fm - 1]}-${fy} to ${new Date(Date.UTC(ty, tm, 0)).getUTCDate()}-${MON[tm - 1]}-${ty}`;
}

type Tile = { label: string; icon: ReactNode; value: string; change: string; tone: 'up' | 'down' | 'flat'; negative?: boolean };

function Arrow({ up, colour }: { up: boolean; colour: string }) {
  return (
    <Svg width={6} height={5} viewBox="0 0 6 5" style={{ marginRight: 2 }}>
      <Polygon points={up ? '3,0 6,5 0,5' : '0,0 6,0 3,5'} fill={colour} />
    </Svg>
  );
}

function iconText(t: string, calm = false) {
  return <Text style={[s.tileIconText, calm ? K.iconText : {}]}>{t}</Text>;
}

function kpiTiles(snap: MisSnapshot, money: Money): Tile[] {
  const calm = calmOf(snap);
  const k = snap.kpis;
  const p = k.previous;
  const vs = `vs ${monthLabel(previousMonth(snap.month))}`;
  const amount = (label: string, icon: ReactNode, now: number, before: number | undefined): Tile => {
    if (!p || before === undefined) return { label, icon, value: money(now), change: 'No earlier month', tone: 'flat', negative: now < 0 };
    const d = now - before;
    const share = before ? ` (${d >= 0 ? '+' : '−'}${Math.abs((d / Math.abs(before)) * 100).toFixed(1)}%)` : '';
    return { label, icon, value: money(now), change: `${d >= 0 ? '+' : '−'}${money(Math.abs(d))}${share} ${vs}`, tone: Math.abs(d) < 0.005 ? 'flat' : d > 0 ? 'up' : 'down', negative: now < 0 };
  };
  let margin: Tile = { label: 'EBITDA %', icon: iconText('%', calm), value: pct(k.ebitdaPct, 2), change: 'No earlier month', tone: 'flat' };
  if (p && k.ebitdaPct !== null && p.ebitdaPct !== null) {
    const d = (k.ebitdaPct - p.ebitdaPct) * 100;
    margin = { ...margin, change: `${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(2)} pts ${vs}`, tone: Math.abs(d) < 0.005 ? 'flat' : d > 0 ? 'up' : 'down' };
  }
  return [
    amount('Revenue', iconText('₹', calm), k.revenue, p?.revenue),
    amount('EBITDA', iconText('E', calm), k.ebitda, p?.ebitda),
    margin,
    amount('PAT', iconText('P', calm), k.pat, p?.pat),
    amount('Cash & Bank', iconText('B', calm), k.cashClosing, p?.cashClosing),
  ];
}

function Notes({ snap }: { snap: MisSnapshot }) {
  const notes = snap.notes ?? [];
  const calm = calmOf(snap);
  const ordered = [...notes.filter((n) => n.flag === 'needs_decision'), ...notes.filter((n) => n.flag !== 'needs_decision')].slice(0, 3);
  const colour = (flag: string, i: number) => (flag === 'needs_decision' ? C.danger : [C.info, C.positive, C.orange][i % 3]);
  const tag = (n: (typeof notes)[number]) => (n.flag === 'needs_decision' ? 'Needs Decision' : n.category.charAt(0).toUpperCase() + n.category.slice(1));
  return (
    <View style={s.notes} wrap={false}>
      <View style={[s.notesHead, calm ? K.notesHead : {}]}>
        <Text style={[s.notesTitle, calm ? K.notesTitle : {}]}>CFO Management Notes & Action Items</Text>
      </View>
      {ordered.length ? (
        ordered.map((n, i) => (
          <View key={i} style={s.noteBox}>
            <Text style={[s.noteTag, { color: colour(n.flag, i) }]}>{tag(n)}</Text>
            <Text style={s.noteText}>{pdfText(n.text)}</Text>
          </View>
        ))
      ) : (
        <View style={s.noteBox}>
          <Text style={s.noteText}>No CFO notes were accepted for this month.</Text>
        </View>
      )}
    </View>
  );
}

/** The page number on every page; the "Prepared with" line on the last page only. */
function Footer({ last }: { last: boolean }) {
  return (
    <View style={s.footer} fixed>
      <Text>{last ? 'Prepared with VCFO Suite by SBC from the published version. Every amount is exact; the Excel report carries the same figures, every row and every view.' : ''}</Text>
      <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
    </View>
  );
}

/** One view block of a section page: its title, its chart and its planned table, the target of a page-1 link. */
function ViewBlock({ m, money, plan, height, chartH, ytd, cellW = CELL_W }: { m: SectionModel; money: Money; plan: TablePlan | null; height: number; chartH: number; ytd: string | null; cellW?: number }) {
  const calm = Boolean((m as PdfModel).tight);
  return (
    <View id={anchorOf(m.section, m.view)} style={[s.cell, { height, width: cellW }, (m as PdfModel).tight ? BOX_EDGE : {}]} wrap={false}>
      <View style={s.cellHead}>
        <View style={[s.tableTitleBar, calm ? K.bar : {}]} />
        <Text style={s.cellTitle}>{pdfText(m.viewLabel)}</Text>
        {m.empty ? null : <Text style={s.cellKind}>{pdfText(m.chartTitle)}</Text>}
      </View>
      {m.empty || !plan ? (
        <Empty text={m.empty ?? ''} />
      ) : (
        (m as PdfModel).tight ? (
          // A wide block (a two-view section stacked at full width) puts the chart beside its table; a half-width cell keeps the chart above a centred table.
          cellW > CELL_W ? (
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 30 }}>
              <ViewChart m={m} width={Math.min(400, Math.floor((cellW - CELL_EDGE) * 0.48))} money={money} h={Math.min(height - 60, 150)} />
              <View style={{ width: planWidth(snug(plan, money)) }}>
                <Table plan={snug(plan, money)} money={money} note={tableNote(m, ytd, plan.more)} calm={calm} />
              </View>
            </View>
          ) : (
            <>
              <ViewChart m={m} width={cellW - CELL_EDGE} money={money} h={chartH} keyApart />
              <View style={{ height: 3 }} />
              <View style={{ width: planWidth(snug(plan, money)), alignSelf: 'center' }}>
                <Table plan={snug(plan, money)} money={money} note={tableNote(m, ytd, plan.more)} calm={calm} />
              </View>
            </>
          )
        ) : (
          <>
            <ViewChart m={m} width={cellW - CELL_EDGE} money={money} h={chartH} keyApart />
            <View style={{ height: 3 }} />
            <Table plan={plan} money={money} note={tableNote(m, ytd, plan.more)} calm={calm} />
          </>
        )
      )}
    </View>
  );
}

/**
 * The trial look (demo books): a table only as wide as its content. The name column shrinks to its
 * longest name, so no gap opens between a name and its figures; the figure columns keep their widths.
 */
function snug(plan: TablePlan, money: Money): TablePlan {
  const names = [plan.head[0] ?? '', ...plan.rows.map((r) => (r ? cellText(r.cells[0], money) : ''))];
  // A banded table's names follow a band dot, so its name column is a dot wider.
  const dot = plan.rows.some((r) => r?.band) ? BAND_DOT_W : 0;
  const natural = Math.max(70, Math.ceil(Math.max(...names.map((n) => n.length)) * plan.font * 0.53) + 10 + dot);
  return { ...plan, widths: [Math.min(plan.widths[0], natural), ...plan.widths.slice(1)] };
}
const planWidth = (p: TablePlan) => p.widths.reduce((t, w) => t + w, 0);
/** The trial look's section boxes: a firmer edge, so the boxes stay apart on a large screen (owner, 3 Dec 2026). */
const BOX_EDGE = { border: '1.5pt solid #8FA3BF' };

/**
 * The body rows a section-page table may keep: what fits under the chart (and its band key, when the
 * block is `chartW` points wide with the chart above the table), less its own total rows.
 */
function sectionMaxBody(cellH: number, chartH: number, chartW: number | null) {
  return (m: SectionModel, headLines: number) => {
    const key = chartW === null ? 0 : (bandKeyPlan(m, chartW, chartH)?.height ?? 0);
    const room = cellH - CELL_EDGE - CELL_HEAD_H - chartH - key - 3 - headHeight(headLines, 5.6) - NOTE_H;
    return Math.floor(room / ROW_H) - m.rows.filter((r) => r.kind).length;
  };
}

/** A section's four views and their tables, two rows of two, each row's tables aligned. Pure. */
export function sectionPagePlan(snap: MisSnapshot, section: MisSectionKey, charts: Partial<MisCharts>, last: boolean, money: Money = exact) {
  const models = visibleViewOptions(section, snap.hiddenViews).map((o) => pdfModel(snap, section, o.key, charts[section]));
  const height = cellHeight(last);
  const chartH = sectionChartH(last);
  // The trial look (demo books) stacks a section of two views one above the other at full width (owner, 3 Dec 2026), instead of two cells side by side over an empty row.
  const stacked = models.length <= 2 && sbcLook(snap);
  const cellW = stacked ? CELL_W * 2 + GAP : CELL_W;
  const width = cellW - CELL_EDGE;
  const plans = stacked
    ? // A wide block puts the chart beside its table, so its band key sits inside the chart's height.
      models.flatMap((m) => alignTables([m], [width], sectionMaxBody(height, chartH, null), money, { compact: false, minName: 70 }))
    : [0, 2].flatMap((i) => alignTables(models.slice(i, i + 2), [width, width], sectionMaxBody(height, chartH, width), money, { compact: false, minName: 70 }));
  return { models, plans, height, chartH, stacked, cellW };
}

/** A section page: every view of one section in a 2 × 2 grid, with a link back to the summary. */
function SectionPage({ snap, section, charts, money, last, method }: { snap: MisSnapshot; section: MisSectionKey; charts: Partial<MisCharts>; money: Money; last: boolean; method: string[] }) {
  const { models, plans, height, chartH, stacked, cellW } = sectionPagePlan(snap, section, charts, last, money);
  const calm = calmOf(snap);
  const ytd = ytdNote(snap.ytd);
  return (
    <Page size="A4" orientation="landscape" style={s.page}>
      <View style={[s.secHead, calm ? K.secHead : {}]}>
        <BandIcon section={section} calm={calm} />
        <Text style={[s.bandTitle, calm ? K.bandTitle : {}]}>{`${bandTitle(models[0].title)} · every view`}</Text>
        <Text style={[s.secSub, calm ? K.secText : {}]}>{`${pdfText(snap.orgName)} · ${monthLong(snap.month)}${ytd ? ` · ${ytd}` : ''}`}</Text>
        <Link src={`#${SUMMARY_ANCHOR}`} style={[s.back, calm ? K.back : {}]}>
          <Text>‹ Back to summary</Text>
        </Link>
      </View>
      {stacked
        ? models.map((m, i) => (
            <View key={m.view} style={[s.gridRow, i ? { marginTop: GAP } : {}]}>
              <ViewBlock m={m} money={money} plan={plans[i]} height={height} chartH={chartH} ytd={ytd} cellW={cellW} />
            </View>
          ))
        : [0, 2].map((i) => (
            <View key={i} style={[s.gridRow, i ? { marginTop: GAP } : {}]}>
              {models.slice(i, i + 2).map((m, j) => (
                <ViewBlock key={m.view} m={m} money={money} plan={plans[i + j]} height={height} chartH={chartH} ytd={ytd} />
              ))}
            </View>
          ))}
      {last && method.length ? (
        <View style={s.method} wrap={false}>
          <Text style={s.methodTitle}>How figures are worked out</Text>
          {/* Two columns read top to bottom, so sentences that follow each other stay together. */}
          <View style={s.methodList}>
            {[method.slice(0, Math.ceil(method.length / 2)), method.slice(Math.ceil(method.length / 2))].map((half, c) => (
              <View key={c}>
                {half.map((t, i) => (
                  <Text key={i} style={s.methodItem}>{`• ${t}`}</Text>
                ))}
              </View>
            ))}
          </View>
        </View>
      ) : null}
      <Footer last={last} />
    </Page>
  );
}

/** Page 1's three tables: each in its column's width, padded so their totals sit on one line. Pure. */
export function summaryPlan(snap: MisSnapshot, views: MisViews, charts: Partial<MisCharts>, money: Money = exact) {
  const models = SECTION_KEYS.map((k) => pdfModel(snap, k, views[k], charts[k]));
  const plans = alignTables(models, colWidths(snap).map(colInner), () => MAX_ROWS, money, { compact: true, minName: 55 });
  return { models, plans };
}

/**
 * "Late entries for <month>" (owner, 7 Dec 2026): last month's changes made after its close, on a
 * page of their own after the sections. One row per item: what it was in the closed report, what
 * it is now and the change, then the net effect on EBITDA and PAT (AS 5: prior-period items are
 * shown separately, with their nature and amount).
 */
const L = StyleSheet.create({
  wrap: { backgroundColor: C.white, border: `0.8pt solid ${C.line}`, borderRadius: 5, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', borderBottom: `0.4pt solid ${C.line}`, minHeight: 14, fontSize: 7.4 },
  head: { backgroundColor: HEAD_GREY, color: C.navy, fontWeight: 700 },
  total: { fontWeight: 700, borderTop: `0.9pt solid ${C.navy}`, borderBottom: 0 },
  item: { flex: 3, paddingHorizontal: 6 },
  group: { flex: 1.6, paddingHorizontal: 6, color: C.muted },
  num: { flex: 1.4, paddingHorizontal: 6, textAlign: 'right' },
  note: { fontSize: 6.8, color: C.muted, marginTop: 6 },
});

function LateEntriesPage({ late, money }: { late: MisLateEntries; money: Money }) {
  const signed = (n: number) => `${n > 0 ? '+' : ''}${money(n)}`;
  return (
    <Page size="A4" orientation="landscape" style={s.page}>
      <View style={[s.band, K.band, { borderRadius: 4, marginBottom: 8 }]}>
        <Text style={[s.bandTitle, K.bandTitle, { paddingVertical: 6 }]}>{lateEntriesTitle(late.month)}</Text>
        <Text style={[s.secSub, { color: C.navy }]}>{`${late.items.length} ${late.items.length === 1 ? 'change' : 'changes'} after the close`}</Text>
      </View>
      <View style={L.wrap}>
        <View style={[L.row, L.head]}>
          <Text style={L.item}>Item</Text>
          <Text style={L.group}>Head</Text>
          <Text style={L.num}>In the closed report</Text>
          <Text style={L.num}>Now</Text>
          <Text style={L.num}>Change</Text>
        </View>
        {late.items.map((i) => (
          <View key={i.key} style={L.row} wrap={false}>
            <Text style={L.item}>{pdfText(i.label)}</Text>
            <Text style={L.group}>{i.group}</Text>
            <Text style={L.num}>{money(i.before)}</Text>
            <Text style={L.num}>{money(i.after)}</Text>
            <Text style={[L.num, i.change < 0 ? s.neg : {}]}>{signed(i.change)}</Text>
          </View>
        ))}
        <View style={[L.row, L.total]} wrap={false}>
          <Text style={L.item}>Net effect on EBITDA</Text>
          <Text style={L.group} />
          <Text style={L.num} />
          <Text style={L.num} />
          <Text style={[L.num, late.ebitda < 0 ? s.neg : {}]}>{signed(late.ebitda)}</Text>
        </View>
        <View style={[L.row, { fontWeight: 700, borderBottom: 0 }]} wrap={false}>
          <Text style={L.item}>Net effect on PAT</Text>
          <Text style={L.group} />
          <Text style={L.num} />
          <Text style={L.num} />
          <Text style={[L.num, late.pat < 0 ? s.neg : {}]}>{signed(late.pat)}</Text>
        </View>
      </View>
      <Text style={L.note}>{lateEntriesNote(late)}</Text>
      <Footer last />
    </Page>
  );
}

function MisPdf({ snap, views, charts, versionSeq }: { snap: MisSnapshot; views: MisViews; charts: Partial<MisCharts>; versionSeq: number | null }) {
  const calm = calmOf(snap);
  const money: Money = exact;
  const ytd = snap.ytd;
  const ytdText = ytdNote(ytd);
  const { models, plans } = summaryPlan(snap, views, charts, money);
  const every = SECTION_KEYS.flatMap((k) => visibleViewOptions(k, snap.hiddenViews).map((o) => pdfModel(snap, k, o.key, charts[k])));
  const method = methodNotes(every, ytdText);
  const title = `${snap.orgName} · Monthly MIS · ${monthLong(snap.month)}`;
  const late = snap.lateEntries?.items.length ? snap.lateEntries : null;
  return (
    <Document title={title} author="SBC · VCFO Suite" creator="VCFO Suite" producer="VCFO Suite">
      <Page size="A4" orientation="landscape" style={s.page}>
        <View id={SUMMARY_ANCHOR} style={s.head}>
          <View style={s.logos}>
            <Image src={logo('sbc')} style={{ height: 26 }} />
            <View style={s.divider} />
            <Image src={logo('vcfo')} style={{ height: 30 }} />
          </View>
          <View style={s.titleBox}>
            <Text style={s.title}>Monthly MIS Dashboard</Text>
            <Text style={s.client}>{pdfText(snap.orgName)}</Text>
          </View>
          <View style={[s.period, calm ? K.period : {}]}>
            <View style={[s.calIcon, calm ? K.iconTile : {}]}>
              <Svg width={12} height={12} viewBox="0 0 12 12">
                <Rect x={0.5} y={1.5} width={11} height={10} rx={1.5} fill="none" stroke={calm ? C.navy : C.white} strokeWidth={1.1} />
                <Line x1={0.5} x2={11.5} y1={4.5} y2={4.5} stroke={calm ? C.navy : C.white} strokeWidth={1.1} />
                <Rect x={3} y={6.5} width={2} height={2} fill={calm ? C.navy : C.white} />
                <Rect x={7} y={6.5} width={2} height={2} fill={calm ? C.navy : C.white} />
              </Svg>
            </View>
            <View>
              <Text style={s.month}>{monthLong(snap.month)}</Text>
              <Text style={s.periodLine}>{`Period: ${periodRange(snap.month)}${versionSeq ? ` · Version v${versionSeq}` : ''}`}</Text>
              {snap.report ? <Text style={[s.periodLine, { fontWeight: 700, color: snap.report.state === 'closed' ? C.navy : C.orange }]}>{reportStatusLabel(snap.month, snap.report)}</Text> : null}
              <Text style={s.periodLine}>{`${ytd ? `YTD: ${periodRange(ytd.from, ytd.to)}  |  ` : ''}Currency: INR (₹)`}</Text>
              {ytdText ? <Text style={[s.periodLine, { color: ytd ? C.danger : C.muted }]}>{ytdText}</Text> : null}
            </View>
          </View>
        </View>

        <View style={s.tiles}>
          {kpiTiles(snap, money).map((t) => (
            <View key={t.label} style={s.tile}>
              <View style={[s.tileIcon, calm ? K.iconTile : {}]}>{t.icon}</View>
              <View>
                <Text style={s.tileLabel}>{t.label}</Text>
                <Text style={[s.tileValue, t.negative ? s.neg : {}]}>{t.value}</Text>
                <View style={s.tileChange}>
                  {t.tone === 'flat' ? null : <Arrow up={t.tone === 'up'} colour={t.tone === 'up' ? C.positive : C.danger} />}
                  <Text style={{ fontSize: 6.2, fontWeight: 500, color: t.tone === 'up' ? C.positive : t.tone === 'down' ? C.danger : C.muted }}>{t.change}</Text>
                </View>
              </View>
            </View>
          ))}
        </View>

        <View style={s.cols}>
          {models.map((m, i) => (
            <Column key={m.section} m={m} width={colWidths(snap)[i]} money={money} plan={plans[i]} ytd={ytdText} />
          ))}
        </View>

        <Notes snap={snap} />

        <Footer last={false} />
      </Page>
      {SECTION_KEYS.map((key, i) => (
        <SectionPage key={key} snap={snap} section={key} charts={charts} money={money} last={i === SECTION_KEYS.length - 1 && !late} method={method} />
      ))}
      {late ? <LateEntriesPage late={late} money={money} /> : null}
    </Document>
  );
}

/** The PDF report of a version, drawn the way the viewer's dashboard shows each section. */
export async function misReportPdf(snapshot: MisSnapshot, opts: PdfOptions = {}): Promise<Uint8Array> {
  registerFonts();
  const buffer = await renderToBuffer(<MisPdf snap={snapshot} views={opts.views ?? DEFAULT_VIEWS} charts={opts.charts ?? {}} versionSeq={opts.versionSeq ?? null} />);
  return new Uint8Array(buffer);
}

/** "MIS Report Acme Advisory Nov-26.pdf": the Excel report's name with the PDF extension. */
export function reportPdfFileName(snapshot: MisSnapshot): string {
  return reportFileName(snapshot).replace(/\.xlsx$/, '.pdf');
}
