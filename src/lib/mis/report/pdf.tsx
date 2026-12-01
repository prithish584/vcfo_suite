import 'server-only';

import type { ComponentType, ReactNode } from 'react';
import { Circle, Document, G, Line, Page, Path, Rect, StyleSheet, Svg, Text, View, renderToBuffer } from '@react-pdf/renderer';
import { niceTicks, profitLine } from '@/components/charts/chart-math';
import { PDF_COLORS, PDF_FONTS } from '@/lib/doc-style/spectrum-pdf';
import { SPECTRUM_HEX } from '@/lib/doc-style/spectrum-tokens';
import { exact, exactChange, hours, monthLabel, monthLong, pct } from '../format';
import type { MisSnapshot } from '../model';
import { clientItems, clientRows, hasClientRevenue, lineItems, orgBars, orgSlices, orgStatementRows, orgSteps, type ChartItem } from '../sections';
import { DEFAULT_VIEWS, chartKindLabel, type MisChartKind, type MisViews } from '../views';
import { reportFileName } from './workbook';

/**
 * MIS — the PDF report (owner, 1 Dec 2026: "in export option there should be 2 options, 1 is pdf
 * and another is excel"). One A4 landscape page carries the header band, the five KPI tiles with
 * the change against last month, and the dashboard's three sections side by side as three columns:
 * Organisation level, Client level revenue and Service line revenue. Each column is drawn in the
 * chart the viewer picked on screen (a bar graph, a donut chart or the crypto line) with its table
 * under it. The CFO notes follow and may flow onto a second page.
 *
 * Every figure comes from `src/lib/mis/sections.ts`, the same functions the dashboard and the Excel
 * report read, and every amount is the exact figure (`exact()`), never rounded to lakhs or crores.
 * The PDF holds no per-person pay: the client section shows only each client's total staff cost.
 *
 * The built-in Helvetica cannot draw "₹" or the true minus sign (the repo ships no TTF of the
 * Spectrum faces), so amounts print as "Rs 45,26,384" and "-Rs 3,728", as the budget PDF does.
 */

export type PdfOptions = {
  /** How each section is drawn; the viewer's choice on the dashboard. */
  views?: MisViews;
  /** The published version's number, shown in the header. */
  versionSeq?: number | null;
};

/* ------------------------------------------------------------------------------------------ */
/* Page geometry and colours                                                                   */
/* ------------------------------------------------------------------------------------------ */

const PAGE_W = 841.89;
const PAD_X = 24;
const GAP = 12;
/** The width of each of the three section columns. */
const COL_W = Math.floor((PAGE_W - PAD_X * 2 - GAP * 2) / 3);
const CHART_H = 150;

const DATA = [SPECTRUM_HEX['data-1'], SPECTRUM_HEX['data-2'], SPECTRUM_HEX['data-3'], SPECTRUM_HEX['data-4'], SPECTRUM_HEX['data-5'], SPECTRUM_HEX['data-6']];
const C = {
  ...PDF_COLORS,
  white: '#ffffff',
  /** The crypto line's flat step (a subtotal that does not move the line). */
  flat: PDF_COLORS.inkMuted,
};

/**
 * Text the built-in font can draw: "₹" becomes "Rs ", the true minus a hyphen, and the arrows
 * and symbols an AI-written note may carry become plain characters. Applied to every string.
 */
export function pdfText(s: string): string {
  return s
    .replace(/₹\s?/g, 'Rs ')
    .replace(/−/g, '-')
    .replace(/▲/g, '+')
    .replace(/▼/g, '-')
    .replace(/→/g, '->')
    .replace(/≈/g, '~')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=');
}

/** An exact amount as the PDF prints it: "-Rs 3,728" rather than "−₹3,728". */
const amt = (n: number | null | undefined) => pdfText(exact(n));

/** Cuts a label to about `chars` characters so it fits under a point or beside a bar. */
function clip(label: string, chars: number): string {
  const t = pdfText(label);
  return t.length <= chars ? t : `${t.slice(0, Math.max(1, chars - 1)).trimEnd()}…`;
}

/** Keeps a word whole: react-pdf would otherwise hyphenate a short label across two lines. */
const noBreak = (word: string) => [word];

/** react-pdf draws SVG text from props its types do not list (fontSize, fontFamily). */
type SvgTextProps = {
  x: number;
  y: number;
  fill?: string;
  fontSize?: number;
  fontFamily?: string;
  textAnchor?: 'start' | 'middle' | 'end';
  children: string;
};
const SvgText = Text as unknown as ComponentType<SvgTextProps>;

const s = StyleSheet.create({
  page: { paddingTop: 20, paddingBottom: 26, paddingHorizontal: PAD_X, fontSize: 8, fontFamily: PDF_FONTS.ui, color: C.ink },
  header: { flexDirection: 'row', alignItems: 'flex-end', paddingBottom: 6, marginBottom: 10, borderBottom: `1.5pt solid ${C.brand}` },
  title: { fontSize: 14, fontFamily: PDF_FONTS.uiBold, color: C.ink },
  sub: { fontSize: 8, color: C.inkMuted, marginTop: 2 },
  headRight: { marginLeft: 'auto', alignItems: 'flex-end' },
  brandLine: { fontSize: 9, fontFamily: PDF_FONTS.uiBold, color: C.brandText },
  pageNo: { fontSize: 7.5, color: C.inkMuted, marginTop: 2 },
  tiles: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  tile: { flex: 1, border: `1pt solid ${C.line}`, borderTop: `2pt solid ${C.brand}`, borderRadius: 3, paddingVertical: 5, paddingHorizontal: 7 },
  tileLabel: { fontSize: 7, color: C.inkMuted, textTransform: 'uppercase', letterSpacing: 0.4 },
  tileValue: { fontSize: 11.5, fontFamily: PDF_FONTS.uiBold, marginTop: 2 },
  tileChange: { fontSize: 7, marginTop: 2 },
  cols: { flexDirection: 'row', gap: GAP },
  col: { width: COL_W, border: `1pt solid ${C.line}`, borderRadius: 3, padding: 7 },
  colHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  colTitle: { fontSize: 10, fontFamily: PDF_FONTS.uiBold },
  colKind: { marginLeft: 'auto', fontSize: 6.5, color: C.brandText, backgroundColor: C.brandSoft, paddingVertical: 1.5, paddingHorizontal: 4, borderRadius: 2 },
  chart: { height: CHART_H, justifyContent: 'center', marginBottom: 6 },
  empty: { fontSize: 7.5, color: C.inkMuted, textAlign: 'center' },
  row: { flexDirection: 'row', borderBottom: `0.5pt solid ${C.lineSoft}`, paddingVertical: 2, fontSize: 6.8 },
  th: { backgroundColor: C.headFill, fontFamily: PDF_FONTS.uiBold, color: C.ink2 },
  total: { backgroundColor: C.totalFill, fontFamily: PDF_FONTS.uiBold, borderBottom: `0.5pt solid ${C.line}` },
  name: { flex: 1, paddingLeft: 2 },
  num: { width: 62, textAlign: 'right', paddingRight: 2 },
  numNarrow: { width: 34, textAlign: 'right', paddingRight: 2 },
  neg: { color: C.danger },
  legend: { flex: 1, marginLeft: 8, justifyContent: 'center' },
  legendRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 1.2, fontSize: 6 },
  swatch: { width: 6, height: 6, borderRadius: 1, marginRight: 4 },
  legendKey: { flexDirection: 'row', gap: 10, marginTop: 3, fontSize: 6.2, color: C.ink2 },
  notesHead: { fontSize: 10, fontFamily: PDF_FONTS.uiBold, marginTop: 12, marginBottom: 4 },
  note: { flexDirection: 'row', paddingVertical: 3, borderBottom: `0.5pt solid ${C.lineSoft}` },
  noteTag: { width: 110, fontSize: 7, fontFamily: PDF_FONTS.uiBold },
  noteText: { flex: 1, fontSize: 8, lineHeight: 1.35 },
  footer: { position: 'absolute', bottom: 12, left: PAD_X, right: PAD_X, fontSize: 6.5, color: C.inkMuted, flexDirection: 'row' },
});

/* ------------------------------------------------------------------------------------------ */
/* Charts, drawn with react-pdf's SVG primitives                                               */
/* ------------------------------------------------------------------------------------------ */

function Empty({ text }: { text: string }) {
  return (
    <View style={s.chart}>
      <Text style={s.empty}>{text}</Text>
    </View>
  );
}

/** Horizontal bars, one per item, with the label at the left and the exact amount at the right. */
function BarChart({ items }: { items: ChartItem[] }) {
  if (!items.length) return <Empty text="Nothing to draw this month." />;
  const w = COL_W - 16;
  const labelW = 62;
  const valueW = 64;
  const area = w - labelW - valueW - 6;
  const lo = Math.min(0, ...items.map((i) => i.value));
  const hi = Math.max(0, ...items.map((i) => i.value));
  const span = hi - lo || 1;
  const zeroX = labelW + ((0 - lo) / span) * area;
  const rowH = Math.min(18, CHART_H / items.length);
  const barH = Math.max(4, rowH * 0.62);
  const h = rowH * items.length;
  return (
    <View style={s.chart}>
      <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
        {items.map((it, i) => {
          const width = (Math.abs(it.value) / span) * area;
          const x = it.value >= 0 ? zeroX : zeroX - width;
          const y = i * rowH + (rowH - barH) / 2;
          const mid = i * rowH + rowH / 2 + 2;
          const fill = it.value < 0 ? C.danger : DATA[i % DATA.length];
          return (
            <G key={`${it.label}-${i}`}>
              <SvgText x={labelW - 4} y={mid} fontSize={6.2} fill={C.ink2} textAnchor="end">
                {clip(it.label, 17)}
              </SvgText>
              <Rect x={x} y={y} width={Math.max(width, 0.6)} height={barH} rx={1.2} fill={fill} />
              <SvgText x={w} y={mid} fontSize={6.2} fill={it.value < 0 ? C.danger : C.ink} textAnchor="end">
                {amt(it.value)}
              </SvgText>
            </G>
          );
        })}
        <Line x1={zeroX} x2={zeroX} y1={0} y2={h} stroke={C.line} strokeWidth={0.6} />
      </Svg>
    </View>
  );
}

/** One ring slice from angle a0 to a1 (radians, clockwise from the top). */
function slicePath(cx: number, cy: number, R: number, r: number, a0: number, a1: number): string {
  const end = Math.min(a1, a0 + Math.PI * 2 - 0.0005);
  const p = (rad: number, a: number) => `${(cx + rad * Math.sin(a)).toFixed(2)},${(cy - rad * Math.cos(a)).toFixed(2)}`;
  const large = end - a0 > Math.PI ? 1 : 0;
  return `M${p(R, a0)} A${R},${R} 0 ${large} 1 ${p(R, end)} L${p(r, end)} A${r},${r} 0 ${large} 0 ${p(r, a0)} Z`;
}

/** A ring of the items that are above zero, the total in the middle and a legend with each exact amount and share. */
function DonutChart({ items, leftOutNote }: { items: ChartItem[]; leftOutNote?: string }) {
  const shown = items.filter((i) => i.value > 0.5);
  if (!shown.length) return <Empty text="Nothing above zero to draw this month." />;
  const total = shown.reduce((t, i) => t + i.value, 0);
  const D = 94;
  const R = D / 2 - 1;
  const r = R * 0.6;
  let a = 0;
  return (
    <View style={[s.chart, { flexDirection: 'row', alignItems: 'center' }]}>
      <Svg width={D} height={D} viewBox={`0 0 ${D} ${D}`}>
        {shown.map((it, i) => {
          const a0 = a;
          a += (it.value / total) * Math.PI * 2;
          return <Path key={`${it.label}-${i}`} d={slicePath(D / 2, D / 2, R, r, a0, a)} fill={DATA[i % DATA.length]} stroke={C.white} strokeWidth={0.8} />;
        })}
        <SvgText x={D / 2} y={D / 2 - 3} fontSize={5.6} fill={C.inkMuted} textAnchor="middle">
          Total
        </SvgText>
        <SvgText x={D / 2} y={D / 2 + 6} fontSize={6.4} fontFamily={PDF_FONTS.uiBold} fill={C.ink} textAnchor="middle">
          {amt(total)}
        </SvgText>
      </Svg>
      <View style={s.legend}>
        {shown.map((it, i) => (
          <View key={`${it.label}-${i}`} style={s.legendRow}>
            <View style={[s.swatch, { backgroundColor: DATA[i % DATA.length] }]} />
            <Text style={{ flex: 1 }} hyphenationCallback={noBreak}>
              {clip(it.label, 14)}
            </Text>
            <Text style={{ width: 56, textAlign: 'right' }}>{amt(it.value)}</Text>
            <Text style={{ width: 20, textAlign: 'right', color: C.inkMuted }}>{pct(it.value / total, 1)}</Text>
          </View>
        ))}
        {leftOutNote ? <Text style={{ fontSize: 5.8, color: C.inkMuted, marginTop: 2 }}>{leftOutNote}</Text> : null}
      </View>
    </View>
  );
}

type LinePoint = { label: string; value: number; delta: number; kind: 'total' | 'delta' };

/** The plain items as crypto line points: each point's move is the change from the one before. */
function itemPoints(items: ChartItem[]): LinePoint[] {
  return items.map((it, i) => ({ label: it.label, value: it.value, delta: i === 0 ? 0 : it.value - items[i - 1].value, kind: 'delta' }));
}

/**
 * The crypto line: green where it rises, red where it falls, grey where it stays level, with a
 * running figure (Revenue, EBITDA, PAT) as a hollow point in the brand colour. The axis on the
 * right gives exact round amounts; the exact figure of every point is in the table under it.
 */
function CryptoLine({ points }: { points: LinePoint[] }) {
  if (!points.length) return <Empty text="Nothing to draw this month." />;
  const w = COL_W - 16;
  const h = CHART_H - 14;
  const pad = { l: 8, r: 50, t: 8, b: 16 };
  const ticks = niceTicks(Math.min(...points.map((p) => p.value)), Math.max(...points.map((p) => p.value)), 4);
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const plotW = w - pad.l - pad.r;
  const n = points.length;
  // Inset the first and last points so their labels, centred under them, stay inside the chart.
  const inset = Math.min(22, plotW / (2 * n));
  const step = n > 1 ? (plotW - 2 * inset) / (n - 1) : plotW;
  const x = (i: number) => (n === 1 ? pad.l + plotW / 2 : pad.l + inset + i * step);
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo || 1)) * (h - pad.t - pad.b);
  const colour = (d: number) => (Math.abs(d) < 0.5 ? C.flat : d > 0 ? C.positive : C.danger);
  const base = y(Math.max(lo, 0));
  const area = `M${x(0)},${y(points[0].value)} ${points.map((p, i) => `L${x(i)},${y(p.value)}`).join(' ')} L${x(points.length - 1)},${base} L${x(0)},${base} Z`;
  const chars = Math.max(4, Math.floor(Math.min(step, 2 * (inset + pad.l)) / 2.9));
  return (
    <View style={s.chart}>
      <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
        {ticks.map((t) => (
          <G key={`t${t}`}>
            <Line x1={pad.l} x2={w - pad.r + 3} y1={y(t)} y2={y(t)} stroke={C.lineSoft} strokeWidth={0.5} />
            <SvgText x={w - pad.r + 5} y={y(t) + 2} fontSize={5.2} fill={C.inkMuted}>
              {amt(t)}
            </SvgText>
          </G>
        ))}
        <Path d={area} fill={C.brand} fillOpacity={0.07} />
        {points.slice(1).map((p, i) => (
          <Line key={`s${i}`} x1={x(i)} y1={y(points[i].value)} x2={x(i + 1)} y2={y(p.value)} stroke={colour(p.value - points[i].value)} strokeWidth={1.6} strokeLinecap="round" />
        ))}
        {points.map((p, i) =>
          p.kind === 'total' ? (
            <Circle key={`p${i}`} cx={x(i)} cy={y(p.value)} r={2.8} fill={C.white} stroke={C.brand} strokeWidth={1.3} />
          ) : (
            <Circle key={`p${i}`} cx={x(i)} cy={y(p.value)} r={2.1} fill={colour(p.delta)} />
          ),
        )}
        {points.map((p, i) => (
          <SvgText key={`l${i}`} x={x(i)} y={h - 4} fontSize={5.2} fill={C.ink2} textAnchor="middle">
            {clip(p.label, chars)}
          </SvgText>
        ))}
      </Svg>
      <View style={s.legendKey}>
        <Key colour={C.positive} text="Rises" />
        <Key colour={C.danger} text="Falls" />
        <Key colour={C.brand} text="Running figure" hollow />
      </View>
    </View>
  );
}

function Key({ colour, text, hollow }: { colour: string; text: string; hollow?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <View style={hollow ? { width: 5, height: 5, borderRadius: 3, border: `1pt solid ${colour}`, marginRight: 3 } : { width: 9, height: 1.6, backgroundColor: colour, marginRight: 3 }} />
      <Text>{text}</Text>
    </View>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Tables                                                                                      */
/* ------------------------------------------------------------------------------------------ */

type Cell = { text: string; narrow?: boolean; neg?: boolean };

function TableRow({ name, cells, head, total }: { name: string; cells: Cell[]; head?: boolean; total?: boolean }) {
  return (
    <View style={[s.row, head ? s.th : {}, total ? s.total : {}]} wrap={false}>
      <Text style={s.name} hyphenationCallback={noBreak}>
        {pdfText(name)}
      </Text>
      {cells.map((c, i) => (
        <Text key={i} style={[c.narrow ? s.numNarrow : s.num, c.neg ? s.neg : {}]}>
          {c.text}
        </Text>
      ))}
    </View>
  );
}

const money = (n: number | null | undefined): Cell => ({ text: amt(n), neg: typeof n === 'number' && n < -0.005 });

/* ------------------------------------------------------------------------------------------ */
/* The three sections                                                                          */
/* ------------------------------------------------------------------------------------------ */

function Column({ title, kind, children }: { title: string; kind: MisChartKind; children: ReactNode }) {
  return (
    <View style={s.col}>
      <View style={s.colHead}>
        <Text style={s.colTitle}>{title}</Text>
        <Text style={s.colKind}>{chartKindLabel(kind)}</Text>
      </View>
      {children}
    </View>
  );
}

function OrgSection({ snap, kind }: { snap: MisSnapshot; kind: MisChartKind }) {
  const st = snap.statement;
  const rows = orgStatementRows(snap);
  const hasBefore = rows.some((r) => r.before !== null);
  const dropped = st.pat <= 0.5 ? 'A loss is not a slice; see PAT in the table.' : undefined;
  return (
    <Column title="Organisation level" kind={kind}>
      {kind === 'bar' ? <BarChart items={orgBars(st)} /> : kind === 'donut' ? <DonutChart items={orgSlices(st)} leftOutNote={dropped} /> : <CryptoLine points={profitLine(orgSteps(st)).points} />}
      <TableRow head name="P&L" cells={hasBefore ? [{ text: 'This month' }, { text: 'Last month' }] : [{ text: 'This month' }]} />
      {rows.map((r) => (
        <TableRow key={r.label} name={r.label} total={r.total} cells={hasBefore ? [money(r.now), money(r.before)] : [money(r.now)]} />
      ))}
    </Column>
  );
}

const TOP_CLIENTS = 8;

function ClientSection({ snap, kind }: { snap: MisSnapshot; kind: MisChartKind }) {
  const revenue = hasClientRevenue(snap);
  const all = clientRows(snap);
  const top = all.slice(0, TOP_CLIENTS);
  const rest = all.slice(TOP_CLIENTS);
  const sum = (rows: typeof all, f: (r: (typeof all)[number]) => number | null) => rows.reduce((t, r) => t + (f(r) ?? 0), 0);
  const items = clientItems(snap);
  const chart = kind === 'bar' || (kind === 'line' && items.length < 2) ? <BarChart items={items} /> : kind === 'donut' ? <DonutChart items={items} /> : <CryptoLine points={itemPoints(items)} />;
  if (!all.length) {
    return (
      <Column title="Client level revenue" kind={kind}>
        <Empty text="No sales file or timesheet for this month, so there are no client figures." />
      </Column>
    );
  }
  if (!revenue) {
    return (
      <Column title="Client level cost" kind={kind}>
        {chart}
        <TableRow head name="Client" cells={[{ text: 'Hours' }, { text: 'Staff cost' }]} />
        {top.map((r, i) => (
          <TableRow key={`${r.customer}-${i}`} name={clip(r.customer, 30)} cells={[{ text: hours(r.hours) }, money(r.cost)]} />
        ))}
        {rest.length ? <TableRow name={`Others (${rest.length})`} cells={[{ text: hours(sum(rest, (r) => r.hours)) }, money(sum(rest, (r) => r.cost))]} /> : null}
        <TableRow total name="Total" cells={[{ text: hours(sum(all, (r) => r.hours)) }, money(sum(all, (r) => r.cost))]} />
        <Text style={{ fontSize: 6, color: C.inkMuted, marginTop: 3 }}>No sales file this month, so clients are shown by staff cost.</Text>
      </Column>
    );
  }
  const row = (rs: typeof all): Cell[] => [money(sum(rs, (r) => r.revenue)), money(sum(rs, (r) => r.cost)), money(sum(rs, (r) => r.margin))];
  return (
    <Column title="Client level revenue" kind={kind}>
      {chart}
      <TableRow head name="Client" cells={[{ text: 'Revenue' }, { text: 'Staff cost' }, { text: 'Margin' }]} />
      {top.map((r, i) => (
        <TableRow key={`${r.customer}-${i}`} name={clip(r.customer, 15)} cells={[money(r.revenue), money(r.cost), money(r.margin)]} />
      ))}
      {rest.length ? <TableRow name={`Others (${rest.length})`} cells={row(rest)} /> : null}
      <TableRow total name="Total" cells={row(all)} />
    </Column>
  );
}

function LineSection({ snap, kind }: { snap: MisSnapshot; kind: MisChartKind }) {
  const st = snap.statement;
  const items = lineItems(snap);
  const unallocated = st.unallocatedOverheads > 0.5 ? st.unallocatedOverheads : 0;
  return (
    <Column title="Service line revenue" kind={kind}>
      {/* A crypto line needs two figures or more; with one it is drawn as a bar, as on the page. */}
      {kind === 'bar' || (kind === 'line' && items.length < 2) ? <BarChart items={items} /> : kind === 'donut' ? <DonutChart items={items} /> : <CryptoLine points={itemPoints(items)} />}
      <TableRow head name="Line" cells={[{ text: 'Revenue' }, { text: 'EBITDA' }, { text: '%', narrow: true }]} />
      {st.lines.map((l) => (
        <TableRow key={l.serviceLineId} name={clip(l.name, 24)} cells={[money(l.revenue), money(l.ebitda), { text: pct(l.ebitdaPct, 2), narrow: true }]} />
      ))}
      {unallocated ? <TableRow name="Unallocated overheads" cells={[{ text: '' }, money(-unallocated), { text: '', narrow: true }]} /> : null}
      <TableRow total name="Total" cells={[money(st.revenue), money(st.ebitda), { text: pct(st.ebitdaPct, 2), narrow: true }]} />
    </Column>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Header, KPI tiles and notes                                                                 */
/* ------------------------------------------------------------------------------------------ */

function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

type Tile = { label: string; value: string; change: string; tone: 'up' | 'down' | 'flat' };

function kpiTiles(snap: MisSnapshot): Tile[] {
  const k = snap.kpis;
  const p = k.previous;
  const vs = `vs ${monthLabel(previousMonth(snap.month))}`;
  const money = (label: string, now: number, before: number | undefined): Tile => {
    if (!p || before === undefined) return { label, value: amt(now), change: 'No earlier month', tone: 'flat' };
    const d = now - before;
    return { label, value: amt(now), change: `${pdfText(exactChange(d))} ${vs}`, tone: Math.abs(d) < 0.5 ? 'flat' : d > 0 ? 'up' : 'down' };
  };
  let margin: Tile = { label: 'EBITDA %', value: pct(k.ebitdaPct, 2), change: 'No earlier month', tone: 'flat' };
  if (p && k.ebitdaPct !== null && p.ebitdaPct !== null) {
    const d = (k.ebitdaPct - p.ebitdaPct) * 100;
    margin = { ...margin, change: Math.abs(d) < 0.005 ? `Same ${vs}` : `${d > 0 ? '+' : '-'}${Math.abs(d).toFixed(2)} pts ${vs}`, tone: Math.abs(d) < 0.005 ? 'flat' : d > 0 ? 'up' : 'down' };
  }
  return [money('Revenue', k.revenue, p?.revenue), money('EBITDA', k.ebitda, p?.ebitda), margin, money('PAT', k.pat, p?.pat), money('Cash & bank', k.cashClosing, p?.cashClosing)];
}

function Notes({ snap }: { snap: MisSnapshot }) {
  const notes = snap.notes ?? [];
  const ordered = [...notes.filter((n) => n.flag === 'needs_decision'), ...notes.filter((n) => n.flag !== 'needs_decision')];
  return (
    <View>
      <Text style={s.notesHead} minPresenceAhead={30}>
        CFO notes
      </Text>
      {!ordered.length ? <Text style={{ fontSize: 8, color: C.inkMuted }}>No CFO notes were accepted for this month.</Text> : null}
      {ordered.map((n, i) => {
        const decision = n.flag === 'needs_decision';
        return (
          <View key={i} style={s.note} wrap={false}>
            <Text style={[s.noteTag, { color: decision ? C.danger : C.brandText }]}>{`${decision ? 'NEEDS DECISION' : 'INFO'} · ${n.category.toUpperCase()}`}</Text>
            <Text style={s.noteText}>{pdfText(n.text)}</Text>
          </View>
        );
      })}
    </View>
  );
}

function MisPdf({ snap, views, versionSeq }: { snap: MisSnapshot; views: MisViews; versionSeq: number | null }) {
  const title = pdfText(`${snap.orgName} · Monthly MIS · ${monthLong(snap.month)}`);
  const sub = [snap.periodText, versionSeq ? `Version v${versionSeq}` : null, 'All amounts are exact, in rupees'].filter(Boolean).join(' · ');
  return (
    <Document title={title} author="SBC · VCFO Suite" creator="VCFO Suite" producer="VCFO Suite">
      <Page size="A4" orientation="landscape" style={s.page}>
        <View style={s.header} fixed>
          <View>
            <Text style={s.title}>{title}</Text>
            <Text style={s.sub}>{pdfText(sub)}</Text>
          </View>
          <View style={s.headRight}>
            <Text style={s.brandLine}>SBC · VCFO Suite</Text>
            <Text style={s.pageNo} render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
          </View>
        </View>
        <View style={s.tiles} wrap={false}>
          {kpiTiles(snap).map((t) => (
            <View key={t.label} style={s.tile}>
              <Text style={s.tileLabel}>{t.label}</Text>
              <Text style={[s.tileValue, t.label === 'PAT' && snap.kpis.pat < 0 ? s.neg : {}]}>{t.value}</Text>
              <Text style={[s.tileChange, { color: t.tone === 'up' ? C.positive : t.tone === 'down' ? C.danger : C.inkMuted }]}>{t.change}</Text>
            </View>
          ))}
        </View>
        <View style={s.cols} wrap={false}>
          <OrgSection snap={snap} kind={views.org} />
          <ClientSection snap={snap} kind={views.clients} />
          <LineSection snap={snap} kind={views.lines} />
        </View>
        <Notes snap={snap} />
        <View style={s.footer} fixed>
          <Text>Prepared with VCFO Suite from the published version; the Excel report carries the same figures.</Text>
        </View>
      </Page>
    </Document>
  );
}

/** The PDF report of a published version, drawn the way the viewer's dashboard shows each section. */
export async function misReportPdf(snapshot: MisSnapshot, opts: PdfOptions = {}): Promise<Uint8Array> {
  const buffer = await renderToBuffer(<MisPdf snap={snapshot} views={opts.views ?? DEFAULT_VIEWS} versionSeq={opts.versionSeq ?? null} />);
  return new Uint8Array(buffer);
}

/** "MIS Report Acme Advisory Nov-26.pdf": the Excel report's name with the PDF extension. */
export function reportPdfFileName(snapshot: MisSnapshot): string {
  return reportFileName(snapshot).replace(/\.xlsx$/, '.pdf');
}
