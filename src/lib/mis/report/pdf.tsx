import 'server-only';

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Fragment, type ComponentType, type ReactNode } from 'react';
import { Circle, Document, Font, G, Image, Line, Link, Page, Path, Polygon, Rect, StyleSheet, Svg, Text, View, renderToBuffer } from '@react-pdf/renderer';
import { niceTicks, profitLine } from '@/components/charts/chart-math';
import { exact, hours, monthLabel, monthLong, pct } from '../format';
import type { MisSnapshot } from '../model';
import { sectionModel, sectionViews, ytdNote, type SectionModel, type TableCell, type TableRow } from '../section-views';
import type { ChartItem } from '../sections';
import { DEFAULT_VIEWS, SECTION_KEYS, VIEW_OPTIONS, type MisCharts, type MisSectionKey, type MisViews } from '../views';
import { hexOf, REPORT, seriesColour } from './brand';
import { reportFileName } from './workbook';

/**
 * MIS — the PDF report. Page 1 is one A4 landscape dashboard laid out as the seniors' reference
 * (owner, 2 Dec 2026: "the pdf should now come like this"): the SBC and VCFO Suite logos with the
 * title, the client, the month, the period and YTD; five KPI tiles with the change against last
 * month; the three sections side by side (Organisation, Client and Service line level), each with a
 * navy band, a row naming the section's four views (the one drawn is a navy pill, the other three
 * link to the appendix), the chart in the chosen type and the view's table with this month and
 * YTD; and the CFO notes strip along the bottom.
 *
 * Pages 2 to 4 are the appendix, one page per section, with all four of its views in a 2 × 2 grid.
 * Each view block is a named destination, so a link on page 1 lands on it, and each appendix page
 * links back to the summary.
 *
 * Every figure comes from `src/lib/mis/section-views.ts`, the model the dashboard and the Excel
 * read, and every amount is exact. Roboto is embedded (public/fonts) so ₹ and the true minus sign
 * print. A long table keeps its first rows and adds the rest up as "Others", so each page stays one
 * page.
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
const PAD_X = 20;
const GAP = 9;
const INNER = PAGE_W - PAD_X * 2;
/** The three columns: the service line table has the most columns, so it gets the most room. */
const COL_W = [Math.floor((INNER - GAP * 2) * 0.31), Math.floor((INNER - GAP * 2) * 0.31), Math.floor((INNER - GAP * 2) * 0.38)];
const CHART_H = 138;
/** Rows a table keeps before the rest are added up as "Others". */
const MAX_ROWS = 8;
/** The appendix: two view blocks side by side, each with a shorter chart and table. */
const CELL_W = Math.floor((INNER - GAP) / 2);
const APPX_CHART_H = 104;
const APPX_ROWS = 6;

/** The named destination of a view block on the appendix pages, and of page 1's header. */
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
};
const tone = (n: number) => hexOf(seriesColour(n));

/** Text the embedded font can draw: Roboto has ₹ and −, not the arrows an AI note may carry. */
export function pdfText(s: string): string {
  return s.replace(/▲/g, '+').replace(/▼/g, '-').replace(/→/g, '->').replace(/▸/g, '›').replace(/≈/g, '~').replace(/≥/g, '>=').replace(/≤/g, '<=');
}

function clip(label: string, chars: number): string {
  const t = pdfText(label);
  return t.length <= chars ? t : `${t.slice(0, Math.max(1, chars - 1)).trimEnd()}…`;
}

/** react-pdf draws SVG text from props its types do not list (fontSize, fontFamily). */
type SvgTextProps = { x: number; y: number; fill?: string; fontSize?: number; fontFamily?: string; fontWeight?: number; textAnchor?: 'start' | 'middle' | 'end'; children: string };
const SvgTextBase = Text as unknown as ComponentType<SvgTextProps>;
/** SVG text in Roboto, so ₹ and the minus sign print inside charts too. */
const SvgText = (props: SvgTextProps) => <SvgTextBase fontFamily="Roboto" {...props} />;

const s = StyleSheet.create({
  page: { paddingTop: 14, paddingBottom: 18, paddingHorizontal: PAD_X, fontSize: 7, fontFamily: 'Roboto', color: C.ink, backgroundColor: C.page },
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
  viewRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', marginBottom: 3 },
  viewPill: { fontSize: 6.2, fontWeight: 700, color: C.white, backgroundColor: C.navy, borderRadius: 7, paddingVertical: 1.5, paddingHorizontal: 6 },
  viewLink: { fontSize: 6.2, fontWeight: 500, color: C.info, textDecoration: 'underline' },
  viewSep: { fontSize: 6.2, color: C.muted, marginHorizontal: 3 },
  chart: { height: CHART_H, justifyContent: 'center' },
  tableTitle: { flexDirection: 'row', alignItems: 'center', marginTop: 4, marginBottom: 3 },
  tableTitleBar: { width: 3, height: 9, backgroundColor: C.orange, marginRight: 4 },
  tableTitleText: { fontSize: 7.6, fontWeight: 700, color: C.navy },
  tr: { flexDirection: 'row', borderBottom: `0.4pt solid ${C.line}`, paddingVertical: 1.8, fontSize: 5.9 },
  th: { backgroundColor: C.navy, color: C.white, fontWeight: 700, fontSize: 5.6, paddingVertical: 2.6 },
  sub: { backgroundColor: C.orangeSoft, fontWeight: 700 },
  total: { backgroundColor: C.orangeSoft, fontWeight: 700, borderTop: `0.8pt solid ${C.orange}` },
  rest: { color: C.muted },
  name: { flex: 1.5, paddingLeft: 3 },
  oneLine: { maxLines: 1, textOverflow: 'ellipsis' },
  num: { flex: 1, textAlign: 'right', paddingRight: 3 },
  neg: { color: C.danger },
  note: { fontSize: 5.4, color: C.muted, marginTop: 2 },
  empty: { fontSize: 7, color: C.muted, textAlign: 'center', paddingVertical: 30 },
  legend: { flex: 1, marginLeft: 6, justifyContent: 'center' },
  legendRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 1.4, fontSize: 6.6 },
  swatch: { width: 6, height: 6, borderRadius: 1, marginRight: 4 },
  notes: { flexDirection: 'row', marginTop: 8, backgroundColor: C.white, border: `0.8pt solid ${C.line}`, borderRadius: 5, padding: 6, gap: 10 },
  notesHead: { width: 120, backgroundColor: C.navy, borderRadius: 4, padding: 7, justifyContent: 'center' },
  notesTitle: { fontSize: 9, fontWeight: 700, color: C.white },
  noteBox: { flex: 1, borderLeft: `0.6pt solid ${C.line}`, paddingLeft: 8 },
  noteTag: { fontSize: 7.4, fontWeight: 700, marginBottom: 2 },
  noteText: { fontSize: 6.6, color: C.ink, lineHeight: 1.3 },
  footer: { position: 'absolute', bottom: 7, left: PAD_X, right: PAD_X, fontSize: 5.6, color: C.muted, flexDirection: 'row', justifyContent: 'space-between' },
  appxHead: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.navy, borderBottom: `2pt solid ${C.orange}`, borderRadius: 4, marginBottom: 8 },
  appxSub: { fontSize: 7, color: C.white, marginLeft: 'auto', paddingRight: 8 },
  back: { fontSize: 6.8, fontWeight: 700, color: C.white, textDecoration: 'underline', paddingRight: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  cell: { width: CELL_W, backgroundColor: C.white, border: `0.8pt solid ${C.line}`, borderRadius: 5, padding: 6 },
  cellHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 2 },
  cellTitle: { fontSize: 8.2, fontWeight: 700, color: C.navy },
  cellKind: { fontSize: 6, color: C.muted, marginLeft: 'auto' },
});

/* ------------------------------------------------------------------------------------------ */
/* Charts                                                                                      */
/* ------------------------------------------------------------------------------------------ */

type Money = (n: number | null | undefined) => string;

function Empty({ text }: { text: string }) {
  return <Text style={s.empty}>{pdfText(text)}</Text>;
}

function BarChart({ items, width, format, money, h: chartH = CHART_H }: { items: ChartItem[]; width: number; format: 'money' | 'pct'; money: Money; h?: number }) {
  if (!items.length) return <Empty text="Nothing to draw this month." />;
  const w = width;
  const labelW = 64;
  const valueW = 60;
  const area = w - labelW - valueW - 6;
  const lo = Math.min(0, ...items.map((i) => i.value));
  const hi = Math.max(0, ...items.map((i) => i.value));
  const span = hi - lo || 1;
  const zeroX = labelW + ((0 - lo) / span) * area;
  const rowH = Math.min(15, chartH / items.length);
  const barH = Math.max(4, rowH * 0.62);
  const h = rowH * items.length;
  return (
    <View style={[s.chart, { height: chartH }]}>
      <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
        {items.map((it, i) => {
          const bw = (Math.abs(it.value) / span) * area;
          const x = it.value >= 0 ? zeroX : zeroX - bw;
          const mid = i * rowH + rowH / 2 + 2;
          return (
            <G key={`${it.label}-${i}`}>
              <SvgText x={labelW - 4} y={mid} fontSize={5.8} fill={C.ink} textAnchor="end">
                {clip(it.label, 18)}
              </SvgText>
              <Rect x={x} y={i * rowH + (rowH - barH) / 2} width={Math.max(bw, 0.6)} height={barH} rx={1.2} fill={it.value < 0 ? C.danger : tone(it.tone ?? i)} />
              <SvgText x={w} y={mid} fontSize={5.8} fill={it.value < 0 ? C.danger : C.ink} textAnchor="end">
                {format === 'pct' ? pct(it.value, 2) : money(it.value)}
              </SvgText>
            </G>
          );
        })}
        <Line x1={zeroX} x2={zeroX} y1={0} y2={h} stroke={C.line} strokeWidth={0.6} />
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
 * The reference's donut: a thick ring, the total in the middle, the legend with each share. A margin
 * donut (`format: 'pct'`) sizes its slices by margin but shows each item's own margin in the legend
 * and the firm's margin in the middle, since a share of the margins' total means nothing.
 */
function DonutChart({
  items,
  centreLabel,
  centre,
  money,
  format = 'money',
  h = CHART_H,
}: {
  items: ChartItem[];
  centreLabel: string;
  centre: number;
  money: Money;
  format?: 'money' | 'pct';
  h?: number;
}) {
  const margins = format === 'pct';
  const all = items.map((it, i) => ({ ...it, colour: tone(it.tone ?? i) }));
  // Margins are fractions, so the half-rupee floor that hides money dust would hide every slice.
  const shown = all.filter((i) => i.value > (margins ? 0 : 0.5));
  if (!shown.length) return <Empty text="Nothing above zero to draw this month." />;
  const total = shown.reduce((t, i) => t + i.value, 0);
  const D = Math.min(118, h - 8);
  const R = D / 2 - 1;
  const r = R * 0.66;
  let a = 0;
  return (
    <View style={[s.chart, { height: h, flexDirection: 'row', alignItems: 'center' }]}>
      <Svg width={D} height={D} viewBox={`0 0 ${D} ${D}`}>
        {shown.map((it, i) => {
          const a0 = a;
          a += (it.value / total) * Math.PI * 2;
          return <Path key={`${it.label}-${i}`} d={slicePath(D / 2, D / 2, R, r, a0, a)} fill={it.colour} stroke={C.white} strokeWidth={1} />;
        })}
        <SvgText x={D / 2} y={D / 2 - 4} fontSize={6} fontWeight={700} fill={C.navy} textAnchor="middle">
          {clip(centreLabel, 18)}
        </SvgText>
        <SvgText x={D / 2} y={D / 2 + 6} fontSize={6.8} fontWeight={700} fill={C.navy} textAnchor="middle">
          {margins ? pct(centre, 2) : money(centre)}
        </SvgText>
      </Svg>
      <View style={s.legend}>
        {shown.map((it, i) => (
          <View key={`${it.label}-${i}`} style={s.legendRow}>
            <View style={[s.swatch, { backgroundColor: it.colour }]} />
            <Text style={{ flex: 1 }}>{clip(it.label, 30)}</Text>
            <Text style={{ width: margins ? 30 : 26, textAlign: 'right', fontWeight: 700 }}>{margins ? pct(it.value, 2) : pct(it.value / total, 1)}</Text>
          </View>
        ))}
        {all.some((i) => !shown.includes(i)) ? <Text style={{ fontSize: 5.2, color: C.muted, marginTop: 2 }}>A figure at or below zero is not a slice; see the table.</Text> : null}
      </View>
    </View>
  );
}

type LinePoint = { label: string; value: number; delta: number; kind: 'total' | 'delta' };

/** The line: green where it rises, red where it falls; running totals are hollow points. */
function LineChart({ points, width, format, money, h: chartH = CHART_H }: { points: LinePoint[]; width: number; format: 'money' | 'pct'; money: Money; h?: number }) {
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
  const chars = Math.max(4, Math.floor(step / 2.8));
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
        {points.map((p, i) => (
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
        ))}
      </Svg>
    </View>
  );
}

function ViewChart({ m, width, money, h = CHART_H }: { m: SectionModel; width: number; money: Money; h?: number }) {
  const c = m.chart;
  if (c.kind === 'donut') return <DonutChart items={c.items} centreLabel={c.centreLabel} centre={c.centre} money={money} format={c.format ?? 'money'} h={h} />;
  if (c.kind === 'bar') return <BarChart items={c.items} width={width} format={c.format} money={money} h={h} />;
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
 * At most `MAX_ROWS` body rows; the rest are added up as "Others (n)" so the table still adds up to
 * its total. A table of percentages cannot add its rows up, so it says how many more the Excel has.
 */
export function capRows(m: SectionModel, max = MAX_ROWS): { rows: TableRow[]; more: number } {
  const body = m.rows.filter((r) => !r.kind);
  if (body.length <= max) return { rows: m.rows, more: 0 };
  const keep = body.slice(0, max - 1);
  const rest = body.slice(max - 1);
  const foot = m.rows.filter((r) => r.kind);
  const additive = rest[0].cells.every((c, i) => i === 0 || c.format === 'money' || c.format === 'hours' || c.format === 'text');
  if (!additive) return { rows: [...body.slice(0, max), ...foot], more: body.length - max };
  const others: TableRow = {
    cells: rest[0].cells.map((c, i) => {
      if (i === 0) return { value: `Others (${rest.length})`, format: 'text' };
      if (c.format === 'text') return { value: '', format: 'text' };
      const vals = rest.map((r) => r.cells[i].value).filter((v): v is number => typeof v === 'number');
      return { value: vals.length ? vals.reduce((t, v) => t + v, 0) : null, format: c.format };
    }),
  };
  return { rows: [...keep, others, ...foot], more: 0 };
}

/**
 * A view's table. On page 1 (`oneLine`) a long name keeps to one line and ends in "…", so a column
 * of long client names cannot push the notes strip onto a second page; the appendix prints it whole.
 */
function Table({ m, money, max = MAX_ROWS, oneLine = false }: { m: SectionModel; money: Money; max?: number; oneLine?: boolean }) {
  const { rows, more } = capRows(m, max);
  const name = oneLine ? [s.name, s.oneLine] : s.name;
  return (
    <View>
      <View style={[s.tr, s.th]}>
        {m.head.map((h, i) => (
          <Text key={`${h}-${i}`} style={i ? s.num : s.name}>
            {pdfText(h)}
          </Text>
        ))}
      </View>
      {rows.map((r, n) => (
        <View key={n} style={[s.tr, r.kind === 'total' ? s.total : r.kind === 'subtotal' ? s.sub : r.kind === 'rest' ? s.rest : n % 2 ? { backgroundColor: C.rowAlt } : {}]} wrap={false}>
          {r.cells.map((c, i) => (
            <Text
              key={i}
              style={[i ? (c.format === 'text' ? [s.num, { textAlign: 'left' as const }] : s.num) : name, typeof c.value === 'number' && c.value < -0.005 && c.format !== 'text' ? s.neg : {}]}
            >
              {cellText(c, money)}
            </Text>
          ))}
        </View>
      ))}
      {more ? <Text style={s.note}>{`${more} more row${more === 1 ? '' : 's'} in the Excel report.`}</Text> : null}
      {m.note ? <Text style={s.note}>{pdfText(m.note)}</Text> : null}
    </View>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Page parts                                                                                  */
/* ------------------------------------------------------------------------------------------ */

function BandIcon({ section }: { section: MisSectionKey }) {
  return (
    <View style={s.bandIcon}>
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

/** The section's four views: the one drawn is a navy pill, each other one links to its block in the appendix. */
function ViewLinks({ m }: { m: SectionModel }) {
  const options = VIEW_OPTIONS[m.section] as Array<{ key: string; label: string }>;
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

function Column({ m, width, money }: { m: SectionModel; width: number; money: Money }) {
  return (
    <View style={[s.col, { width }]}>
      <View style={s.band}>
        <BandIcon section={m.section} />
        <Text style={s.bandTitle}>{bandTitle(m.title)}</Text>
      </View>
      <View style={s.body}>
        <ViewLinks m={m} />
        {m.empty ? (
          <Empty text={m.empty} />
        ) : (
          <>
            <ViewChart m={m} width={width - 12} money={money} />
            <View style={s.tableTitle}>
              <View style={s.tableTitleBar} />
              <Text style={s.tableTitleText}>{pdfText(m.tableTitle)}</Text>
            </View>
            <Table m={m} money={money} oneLine />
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

function iconText(t: string) {
  return <Text style={s.tileIconText}>{t}</Text>;
}

function kpiTiles(snap: MisSnapshot, money: Money): Tile[] {
  const k = snap.kpis;
  const p = k.previous;
  const vs = `vs ${monthLabel(previousMonth(snap.month))}`;
  const amount = (label: string, icon: ReactNode, now: number, before: number | undefined): Tile => {
    if (!p || before === undefined) return { label, icon, value: money(now), change: 'No earlier month', tone: 'flat', negative: now < 0 };
    const d = now - before;
    const share = before ? ` (${d >= 0 ? '+' : '−'}${Math.abs((d / Math.abs(before)) * 100).toFixed(1)}%)` : '';
    return { label, icon, value: money(now), change: `${d >= 0 ? '+' : '−'}${money(Math.abs(d))}${share} ${vs}`, tone: Math.abs(d) < 0.005 ? 'flat' : d > 0 ? 'up' : 'down', negative: now < 0 };
  };
  let margin: Tile = { label: 'EBITDA %', icon: iconText('%'), value: pct(k.ebitdaPct, 2), change: 'No earlier month', tone: 'flat' };
  if (p && k.ebitdaPct !== null && p.ebitdaPct !== null) {
    const d = (k.ebitdaPct - p.ebitdaPct) * 100;
    margin = { ...margin, change: `${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(2)} pts ${vs}`, tone: Math.abs(d) < 0.005 ? 'flat' : d > 0 ? 'up' : 'down' };
  }
  return [
    amount('Revenue', iconText('₹'), k.revenue, p?.revenue),
    amount('EBITDA', iconText('E'), k.ebitda, p?.ebitda),
    margin,
    amount('PAT', iconText('P'), k.pat, p?.pat),
    amount('Cash & Bank', iconText('B'), k.cashClosing, p?.cashClosing),
  ];
}

function Notes({ snap }: { snap: MisSnapshot }) {
  const notes = snap.notes ?? [];
  const ordered = [...notes.filter((n) => n.flag === 'needs_decision'), ...notes.filter((n) => n.flag !== 'needs_decision')].slice(0, 3);
  const colour = (flag: string, i: number) => (flag === 'needs_decision' ? C.danger : [C.info, C.positive, C.orange][i % 3]);
  const tag = (n: (typeof notes)[number]) => (n.flag === 'needs_decision' ? 'Needs Decision' : n.category.charAt(0).toUpperCase() + n.category.slice(1));
  return (
    <View style={s.notes} wrap={false}>
      <View style={s.notesHead}>
        <Text style={s.notesTitle}>CFO Management Notes & Action Items</Text>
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

function Footer() {
  return (
    <View style={s.footer} fixed>
      <Text>Prepared with VCFO Suite by SBC from the published version. Every amount is exact; the Excel report carries the same figures and every view.</Text>
      <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
    </View>
  );
}

/** One view block of the appendix: its title, its chart and its table, the target of a page-1 link. */
function ViewBlock({ m, money }: { m: SectionModel; money: Money }) {
  return (
    <View id={anchorOf(m.section, m.view)} style={s.cell} wrap={false}>
      <View style={s.cellHead}>
        <View style={s.tableTitleBar} />
        <Text style={s.cellTitle}>{pdfText(m.viewLabel)}</Text>
        {m.empty ? null : <Text style={s.cellKind}>{pdfText(m.chartTitle)}</Text>}
      </View>
      {m.empty ? (
        <Empty text={m.empty} />
      ) : (
        <>
          <ViewChart m={m} width={CELL_W - 12} money={money} h={APPX_CHART_H} />
          <Table m={m} money={money} max={APPX_ROWS} />
        </>
      )}
    </View>
  );
}

/** An appendix page: every view of one section, in a 2 × 2 grid, with a link back to the summary. */
function AppendixPage({ snap, section, charts, money }: { snap: MisSnapshot; section: MisSectionKey; charts: Partial<MisCharts>; money: Money }) {
  const models = (VIEW_OPTIONS[section] as Array<{ key: string }>).map((o) => sectionModel(snap, section, o.key, charts[section]));
  return (
    <Page size="A4" orientation="landscape" style={s.page}>
      <View style={s.appxHead}>
        <BandIcon section={section} />
        <Text style={s.bandTitle}>{`${bandTitle(models[0].title)} · every view`}</Text>
        <Text style={s.appxSub}>{`${pdfText(snap.orgName)} · ${monthLong(snap.month)}`}</Text>
        <Link src={`#${SUMMARY_ANCHOR}`} style={s.back}>
          <Text>‹ Back to summary</Text>
        </Link>
      </View>
      <View style={s.grid}>
        {models.map((m) => (
          <ViewBlock key={m.view} m={m} money={money} />
        ))}
      </View>
      <Footer />
    </Page>
  );
}

function MisPdf({ snap, views, charts, versionSeq }: { snap: MisSnapshot; views: MisViews; charts: Partial<MisCharts>; versionSeq: number | null }) {
  const money: Money = exact;
  const ytd = snap.ytd;
  const missing = ytdNote(ytd);
  const models = sectionViews(snap, views, charts);
  const title = `${snap.orgName} · Monthly MIS · ${monthLong(snap.month)}`;
  return (
    <Document title={title} author="SBC · VCFO Suite" creator="VCFO Suite" producer="VCFO Suite">
      <Page size="A4" orientation="landscape" style={s.page}>
        <View id={SUMMARY_ANCHOR} style={s.head}>
          <View style={s.logos}>
            <Image src={logo('sbc')} style={{ height: 26 }} />
            <View style={s.divider} />
            <Image src={logo('vcfo')} style={{ height: 22 }} />
          </View>
          <View style={s.titleBox}>
            <Text style={s.title}>Monthly MIS Dashboard</Text>
            <Text style={s.client}>{pdfText(snap.orgName)}</Text>
          </View>
          <View style={s.period}>
            <View style={s.calIcon}>
              <Svg width={12} height={12} viewBox="0 0 12 12">
                <Rect x={0.5} y={1.5} width={11} height={10} rx={1.5} fill="none" stroke={C.white} strokeWidth={1.1} />
                <Line x1={0.5} x2={11.5} y1={4.5} y2={4.5} stroke={C.white} strokeWidth={1.1} />
                <Rect x={3} y={6.5} width={2} height={2} fill={C.white} />
                <Rect x={7} y={6.5} width={2} height={2} fill={C.white} />
              </Svg>
            </View>
            <View>
              <Text style={s.month}>{monthLong(snap.month)}</Text>
              <Text style={s.periodLine}>{`Period: ${periodRange(snap.month)}${versionSeq ? ` · Version v${versionSeq}` : ''}`}</Text>
              <Text style={s.periodLine}>{`${ytd ? `YTD: ${periodRange(ytd.from, ytd.to)}  |  ` : ''}Currency: INR (₹)`}</Text>
              {missing && ytd ? <Text style={[s.periodLine, { color: C.danger }]}>{missing}</Text> : null}
            </View>
          </View>
        </View>

        <View style={s.tiles}>
          {kpiTiles(snap, money).map((t) => (
            <View key={t.label} style={s.tile}>
              <View style={s.tileIcon}>{t.icon}</View>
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
            <Column key={m.section} m={m} width={COL_W[i]} money={money} />
          ))}
        </View>

        <Notes snap={snap} />

        <Footer />
      </Page>
      {SECTION_KEYS.map((key) => (
        <AppendixPage key={key} snap={snap} section={key} charts={charts} money={money} />
      ))}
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
