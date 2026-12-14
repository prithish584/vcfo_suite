import { Fragment } from 'react';
import { Circle, Line, Path, Polygon, Rect, StyleSheet, Svg, Text, View } from '@react-pdf/renderer';
import { DocFrame, DocHeader, KpiRow } from '@/lib/doc-kit/pdf';
import { COLOR } from '@/lib/doc-kit/tokens';
import type { KpiData } from '@/lib/doc-kit/types';
import { shortDate, type Cadence } from './cadence';
import {
  attentionLine,
  buildFilingDashboard,
  DASH_HEX,
  DASH_STATUSES,
  DASH_WORD,
  filedOnText,
  kpiTiles,
  pct,
  pieNote,
  SBC_HEX,
  SECTION_ORDER,
  type DashStatus,
  type DetailGroup,
  type FilingDashboard,
  type Section,
} from './filing-dashboard';
import { buildFilingReport, type ReportOptions, type ReportRow } from './filing-report';

/**
 * The Filing Status Report PDF (owner, 12 Dec 2026, design v3). Page 1 is the Filings Dashboard
 * tab as it is on screen: the five KPI tiles, the Monthly, Quarterly and Annual Compliances panels
 * (pie, legend and the latest period's table) and the Needs attention strip. Then one page per
 * panel lists every filing by period with its due date, filed date, days early or late and status.
 * It uses the Profitability look: navy banners with the slanted orange block, light orange table
 * heads and total rows, and the app's four status colours. The numbers come from
 * `buildFilingDashboard`, the same model the screen draws.
 */

const NAVY = SBC_HEX.navy;
const ORANGE = SBC_HEX.orange;
const AMBER_TEXT = '#C26A00';

const s = StyleSheet.create({
  panels: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  panel: { flex: 1, backgroundColor: COLOR.card, border: `0.8pt solid ${COLOR.line}`, borderRadius: 6, overflow: 'hidden' },
  band: { flexDirection: 'row', alignItems: 'center', backgroundColor: NAVY },
  bandTitle: { fontSize: 9.5, fontWeight: 700, color: COLOR.white, marginLeft: 6 },
  bandRight: { marginLeft: 'auto', marginRight: 8, fontSize: 7, color: '#D5DEEC' },
  chartRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingTop: 8, paddingBottom: 4 },
  legend: { flex: 1, marginLeft: 8 },
  legendRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 2, borderBottom: `0.4pt solid ${COLOR.line}` },
  swatch: { width: 6, height: 6, borderRadius: 1, marginRight: 4 },
  legendWord: { flex: 1, fontSize: 7, color: COLOR.ink },
  legendNum: { width: 18, textAlign: 'right', fontSize: 7, fontWeight: 700, color: COLOR.ink },
  legendPct: { width: 22, textAlign: 'right', fontSize: 6.4, color: COLOR.muted },
  tableTitle: { fontSize: 7.6, fontWeight: 700, color: NAVY, paddingHorizontal: 8, paddingTop: 3, paddingBottom: 3 },
  tHead: { flexDirection: 'row', backgroundColor: SBC_HEX.total, paddingVertical: 3, paddingHorizontal: 8 },
  tHeadText: { fontSize: 6.4, fontWeight: 700, color: NAVY },
  tRow: { flexDirection: 'row', alignItems: 'center', minHeight: 19, paddingHorizontal: 8, borderBottom: `0.4pt solid ${COLOR.line}` },
  tTotal: { flexDirection: 'row', alignItems: 'center', backgroundColor: SBC_HEX.total, paddingVertical: 3.5, paddingHorizontal: 8 },
  tTotalText: { fontSize: 6.8, fontWeight: 700, color: NAVY },
  cellMain: { fontSize: 6.8, color: COLOR.ink },
  cellSub: { fontSize: 5.6, color: COLOR.muted, marginTop: 0.5 },
  pill: { fontSize: 5.8, fontWeight: 700, paddingHorizontal: 4, paddingVertical: 1.2, borderRadius: 6 },
  note: { fontSize: 5.8, color: COLOR.muted, paddingHorizontal: 8, paddingVertical: 4 },
  attn: { flexDirection: 'row', backgroundColor: COLOR.card, border: `0.8pt solid ${COLOR.line}`, borderRadius: 6, overflow: 'hidden' },
  attnHead: { width: 120, backgroundColor: NAVY, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10 },
  attnIcon: { width: 18, height: 18, borderRadius: 4, backgroundColor: ORANGE, alignItems: 'center', justifyContent: 'center', marginRight: 7 },
  attnTitle: { fontSize: 9, fontWeight: 700, color: COLOR.white },
  attnCol: { flex: 1, paddingVertical: 6, paddingHorizontal: 9, borderLeft: `0.4pt solid ${COLOR.line}` },
  attnColTitle: { fontSize: 7.6, fontWeight: 700 },
  attnLine: { fontSize: 6.2, color: COLOR.ink, marginTop: 1 },
  keyRow: { flexDirection: 'row', alignItems: 'center', marginTop: 5, marginBottom: 6 },
  keyLabel: { fontSize: 6.8, color: COLOR.muted, marginRight: 6 },
  twoCols: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  card: { backgroundColor: COLOR.card, border: `0.8pt solid ${COLOR.line}`, borderRadius: 5, overflow: 'hidden' },
  dHead: { flexDirection: 'row', backgroundColor: SBC_HEX.total, paddingVertical: 4, paddingHorizontal: 6 },
  dGroup: { flexDirection: 'row', backgroundColor: SBC_HEX.group, paddingVertical: 3, paddingHorizontal: 6, borderBottom: `0.4pt solid ${COLOR.line}` },
  dGroupText: { fontSize: 7, fontWeight: 700, color: NAVY },
  dGroupRight: { marginLeft: 'auto', fontSize: 6.4, color: COLOR.muted },
  dRow: { flexDirection: 'row', alignItems: 'center', minHeight: 15, paddingHorizontal: 6, borderBottom: `0.4pt solid ${COLOR.line}` },
  dText: { fontSize: 6.8, color: COLOR.ink },
  read: { flexDirection: 'row', marginTop: 10, backgroundColor: COLOR.card, border: `0.8pt solid ${COLOR.line}`, borderRadius: 6, overflow: 'hidden' },
  readCol: { flex: 1, paddingVertical: 6, paddingHorizontal: 9, borderLeft: `0.4pt solid ${COLOR.line}` },
  readTitle: { fontSize: 7.4, fontWeight: 700, color: NAVY, marginBottom: 2 },
  readText: { fontSize: 6.4, color: COLOR.ink, lineHeight: 1.35 },
  empty: { fontSize: 7, color: COLOR.muted, padding: 10 },
});

/* ------------------------------------------------------------------------------------------ */
/* Parts                                                                                        */
/* ------------------------------------------------------------------------------------------ */

/** The white section icons: a calendar, four squares, and a calendar with a tick. */
function SectionIcon({ cadence, size = 10 }: { cadence: Cadence; size?: number }) {
  const w = { stroke: COLOR.white, strokeWidth: 1.1, fill: 'none' } as const;
  return (
    <Svg width={size} height={size} viewBox="0 0 12 12">
      {cadence === 'quarterly' ? (
        <>
          <Rect x={1} y={1} width={4} height={4} rx={0.8} {...w} />
          <Rect x={7} y={1} width={4} height={4} rx={0.8} {...w} />
          <Rect x={1} y={7} width={4} height={4} rx={0.8} {...w} />
          <Rect x={7} y={7} width={4} height={4} rx={0.8} {...w} />
        </>
      ) : (
        <>
          <Rect x={1} y={2} width={10} height={9} rx={1.4} {...w} />
          <Line x1={1} x2={11} y1={4.8} y2={4.8} {...w} />
          {cadence === 'yearly' ? <Path d="M4,8 L5.4,9.3 L8,6.8" {...w} /> : <Rect x={3.4} y={6.6} width={1.6} height={1.6} fill={COLOR.white} />}
        </>
      )}
    </Svg>
  );
}

/** The Profitability banner: navy, a slanted orange block with a white icon, then the title. */
function Banner({ cadence, title, right, height = 22 }: { cadence: Cadence; title: string; right?: string; height?: number }) {
  const w = 30;
  return (
    <View style={[s.band, { height }]}>
      <View style={{ width: w, height }}>
        <Svg width={w} height={height} viewBox={`0 0 ${w} ${height}`} style={{ position: 'absolute', top: 0, left: 0 }}>
          <Polygon points={`0,0 ${w},0 ${w * 0.8},${height} 0,${height}`} fill={ORANGE} />
        </Svg>
        <View style={{ position: 'absolute', top: 0, left: 0, width: w * 0.88, height, alignItems: 'center', justifyContent: 'center' }}>
          <SectionIcon cadence={cadence} />
        </View>
      </View>
      <Text style={s.bandTitle}>{title}</Text>
      {right ? <Text style={s.bandRight}>{right}</Text> : null}
    </View>
  );
}

function Pill({ status }: { status: DashStatus }) {
  const c = DASH_HEX[status];
  return <Text style={[s.pill, { color: c.text, backgroundColor: c.soft }]}>{DASH_WORD[status]}</Text>;
}

function arc(cx: number, cy: number, R: number, r: number, a0: number, a1: number): string {
  const p = (rad: number, a: number) => `${(cx + rad * Math.sin(a)).toFixed(2)},${(cy - rad * Math.cos(a)).toFixed(2)}`;
  const big = a1 - a0 > Math.PI ? 1 : 0;
  return `M${p(R, a0)} A${R},${R} 0 ${big} 1 ${p(R, a1)} L${p(r, a1)} A${r},${r} 0 ${big} 0 ${p(r, a0)} Z`;
}

/** The status pie of a panel: a ring of the four statuses, % on each part of 7% or more, the count in the middle. */
function Pie({ section, size = 76 }: { section: Section; size?: number }) {
  const total = section.total;
  const R = size / 2 - 1;
  const r = R * 0.56;
  const c = size / 2;
  const parts = DASH_STATUSES.map((st) => ({ st, n: section.counts[st] })).filter((p) => p.n > 0);
  let a = 0;
  const marks: Array<{ key: string; x: number; y: number; text: string }> = [];
  const paths = parts.map((p) => {
    const a0 = a;
    const a1 = a + (p.n / total) * Math.PI * 2;
    a = a1;
    const share = p.n / total;
    if (share >= 0.07) {
      const mid = (a0 + a1) / 2;
      const rad = (R + r) / 2;
      marks.push({ key: p.st, x: c + rad * Math.sin(mid), y: c - rad * Math.cos(mid), text: `${Math.round(share * 100)}%` });
    }
    return { st: p.st, d: parts.length === 1 ? null : arc(c, c, R, r, a0, a1 - 0.0001) };
  });
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {total === 0 ? <Circle cx={c} cy={c} r={(R + r) / 2} fill="none" stroke={COLOR.line} strokeWidth={R - r} /> : null}
        {paths.map((p) =>
          p.d ? (
            <Path key={p.st} d={p.d} fill={DASH_HEX[p.st].mid} />
          ) : (
            <Circle key={p.st} cx={c} cy={c} r={(R + r) / 2} fill="none" stroke={DASH_HEX[p.st].mid} strokeWidth={R - r} />
          ),
        )}
      </Svg>
      {marks.map((m) => (
        <Text key={m.key} style={{ position: 'absolute', left: m.x - 9, top: m.y - 3.4, width: 18, textAlign: 'center', fontSize: 5.4, fontWeight: 700, color: COLOR.white }}>
          {m.text}
        </Text>
      ))}
      <View style={{ position: 'absolute', top: 0, left: 0, width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: 13, fontWeight: 700, color: NAVY }}>{String(total)}</Text>
        <Text style={{ fontSize: 5.6, color: COLOR.muted }}>filings</Text>
      </View>
    </View>
  );
}

const LATEST_COLS = { filing: 3.1, due: 1.4, filed: 2, status: 1.6 };

/** A panel of page 1: banner, pie and legend, the latest period's table with its total row, and the note. */
function Panel({ section, fyLabel, rowsShown }: { section: Section; fyLabel: string; rowsShown: number }) {
  const pad = section.latest.length ? Math.max(0, rowsShown - section.latest.length) : 0;
  return (
    <View style={s.panel} wrap={false}>
      <Banner cadence={section.cadence} title={section.title} right={section.ranged ? section.rangeLabel : undefined} />
      <View style={s.chartRow}>
        <Pie section={section} />
        <View style={s.legend}>
          {DASH_STATUSES.map((st) => (
            <View key={st} style={s.legendRow}>
              <View style={[s.swatch, { backgroundColor: DASH_HEX[st].mid }]} />
              <Text style={s.legendWord}>{DASH_WORD[st]}</Text>
              <Text style={[s.legendNum, st === 'overdue' && section.counts[st] ? { color: DASH_HEX.overdue.text } : {}]}>{String(section.counts[st])}</Text>
              <Text style={s.legendPct}>{`${pct(section.counts[st], section.total)}%`}</Text>
            </View>
          ))}
        </View>
      </View>
      <Text style={s.tableTitle}>{section.latestLabel}</Text>
      <View style={s.tHead}>
        <Text style={[s.tHeadText, { flex: LATEST_COLS.filing }]}>Filing</Text>
        <Text style={[s.tHeadText, { flex: LATEST_COLS.due }]}>Due</Text>
        <Text style={[s.tHeadText, { flex: LATEST_COLS.filed }]}>Filed on</Text>
        <Text style={[s.tHeadText, { flex: LATEST_COLS.status, textAlign: 'right' }]}>Status</Text>
      </View>
      {section.latest.length === 0 ? <Text style={s.empty}>{`No ${section.noun} filings in ${fyLabel}.`}</Text> : null}
      {section.latest.map((line) => {
        const f = filedOnText(line);
        return (
          <View key={line.key} style={s.tRow}>
            <View style={{ flex: LATEST_COLS.filing, paddingRight: 3 }}>
              <Text style={[s.cellMain, { fontWeight: 500 }]}>{line.filing}</Text>
              <Text style={s.cellSub}>{[line.client, line.period].filter(Boolean).join(' · ')}</Text>
            </View>
            <Text style={[s.cellMain, { flex: LATEST_COLS.due }]}>{shortDate(line.dueDate)}</Text>
            <Text style={[s.cellMain, { flex: LATEST_COLS.filed, color: f.tone === 'danger' ? DASH_HEX.overdue.text : f.tone === 'muted' ? COLOR.muted : COLOR.ink }]}>
              {f.text}
              {f.late ? <Text style={{ color: DASH_HEX.overdue.text }}>{` ${f.late}`}</Text> : null}
            </Text>
            <View style={{ flex: LATEST_COLS.status, alignItems: 'flex-end' }}>
              <Pill status={line.status} />
            </View>
          </View>
        );
      })}
      {Array.from({ length: pad }, (_, i) => (
        <View key={`pad-${i}`} style={s.tRow} />
      ))}
      <View style={s.tTotal}>
        <Text style={[s.tTotalText, { flex: LATEST_COLS.filing + LATEST_COLS.due }]}>{`Total · ${section.latestFiled + section.latestOpen}`}</Text>
        <Text style={[s.tTotalText, { flex: LATEST_COLS.filed }]}>{`${section.latestFiled} filed`}</Text>
        <Text style={[s.tTotalText, { flex: LATEST_COLS.status, textAlign: 'right' }]}>{`${section.latestOpen} open`}</Text>
      </View>
      <Text style={s.note}>{pieNote(section, fyLabel)}</Text>
    </View>
  );
}

function AttentionIcon({ kind }: { kind: 'overdue' | 'soon' | 'late' }) {
  const colour = kind === 'overdue' ? DASH_HEX.overdue.mid : kind === 'soon' ? AMBER_TEXT : NAVY;
  return (
    <Svg width={9} height={9} viewBox="0 0 12 12" style={{ marginRight: 3 }}>
      {kind === 'overdue' ? <Polygon points="6,1 11,10.5 1,10.5" fill="none" stroke={colour} strokeWidth={1.2} /> : null}
      {kind === 'soon' ? <Circle cx={6} cy={6} r={4.8} fill="none" stroke={colour} strokeWidth={1.2} /> : null}
      {kind === 'late' ? <Path d="M2.5,11 L2.5,1.5 L9.5,1.5 L8,4 L9.5,6.5 L2.5,6.5" fill="none" stroke={colour} strokeWidth={1.2} /> : null}
    </Svg>
  );
}

/** The Needs attention strip: overdue, due in 7 days, and filed late this FY, three lines each. */
function Attention({ dash }: { dash: FilingDashboard }) {
  const cols = [
    { kind: 'overdue' as const, title: 'Overdue', colour: DASH_HEX.overdue.text, items: dash.attention.overdue },
    { kind: 'soon' as const, title: 'Due in 7 days', colour: AMBER_TEXT, items: dash.attention.dueIn7 },
    { kind: 'late' as const, title: 'Filed late this FY', colour: NAVY, items: dash.attention.filedLate },
  ];
  return (
    <View style={s.attn} wrap={false}>
      <View style={s.attnHead}>
        <View style={s.attnIcon}>
          <Svg width={10} height={10} viewBox="0 0 12 12">
            <Polygon points="6,1 11,10.5 1,10.5" fill="none" stroke={COLOR.white} strokeWidth={1.3} />
            <Line x1={6} x2={6} y1={4.5} y2={7.3} stroke={COLOR.white} strokeWidth={1.3} />
          </Svg>
        </View>
        <Text style={s.attnTitle}>Needs attention</Text>
      </View>
      {cols.map((c) => (
        <View key={c.kind} style={s.attnCol}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 2 }}>
            <AttentionIcon kind={c.kind} />
            <Text style={[s.attnColTitle, { color: c.colour }]}>{`${c.title} · ${c.items.length}`}</Text>
          </View>
          {c.items.length === 0 ? <Text style={[s.attnLine, { color: COLOR.muted }]}>None</Text> : null}
          {c.items.slice(0, 3).map((it) => (
            <Text key={it.key} style={s.attnLine}>
              {attentionLine(it, c.kind, dash.oneClient)}
            </Text>
          ))}
          {c.items.length > 3 ? <Text style={[s.attnLine, { color: COLOR.muted }]}>{`+${c.items.length - 3} more`}</Text> : null}
        </View>
      ))}
    </View>
  );
}

function StatusKey() {
  return (
    <View style={s.keyRow}>
      <Text style={s.keyLabel}>Status key</Text>
      {DASH_STATUSES.map((st) => (
        <View key={st} style={{ marginRight: 5 }}>
          <Pill status={st} />
        </View>
      ))}
      <Text style={[s.keyLabel, { marginLeft: 8 }]}>Days: green is early or on the due date, red is late.</Text>
    </View>
  );
}

type Col = { key: string; label: string; flex: number; right?: boolean };

function detailCols(cadence: Cadence, oneClient: boolean): Col[] {
  return [
    ...(oneClient ? [] : [{ key: 'client', label: 'Client', flex: 2.6 }]),
    { key: 'filing', label: 'Filing', flex: 2.4 },
    ...(cadence === 'yearly'
      ? [
          { key: 'area', label: 'Area', flex: 1.1 },
          { key: 'period', label: 'Period', flex: 1.4 },
        ]
      : []),
    { key: 'due', label: 'Due date', flex: 1.2 },
    { key: 'filed', label: 'Filed on', flex: 1.2 },
    { key: 'days', label: 'Days', flex: 1.4 },
    { key: 'status', label: 'Status', flex: 1.2, right: true },
  ];
}

/** "11 Dec 26". */
const dated = (iso: string) => `${shortDate(iso)} ${iso.slice(2, 4)}`;

/** One table of a detail page: the light orange head, then each period as a group row with its filings. */
function DetailTable({ groups, cols }: { groups: DetailGroup[]; cols: Col[] }) {
  return (
    <View style={s.card}>
      <View style={s.dHead} fixed>
        {cols.map((c) => (
          <Text key={c.key} style={[s.tHeadText, { flex: c.flex, textAlign: c.right ? 'right' : 'left' }]}>
            {c.label}
          </Text>
        ))}
      </View>
      {groups.map((g) => {
        const filed = g.rows.filter((r) => r.filedOn).length;
        return (
          <Fragment key={g.key}>
            {g.label ? (
              <View style={s.dGroup} wrap={false} minPresenceAhead={30}>
                <Text style={s.dGroupText}>{g.label}</Text>
                <Text style={s.dGroupRight}>{`${filed} filed · ${g.rows.length - filed} open`}</Text>
              </View>
            ) : null}
            {g.rows.map((r) => (
              <View key={r.key} style={s.dRow} wrap={false}>
                {cols.map((c) => {
                  if (c.key === 'status')
                    return (
                      <View key={c.key} style={{ flex: c.flex, alignItems: 'flex-end' }}>
                        <Pill status={r.status} />
                      </View>
                    );
                  const text =
                    c.key === 'client'
                      ? r.client
                      : c.key === 'filing'
                        ? r.filing
                        : c.key === 'area'
                          ? r.area
                          : c.key === 'period'
                            ? r.period
                            : c.key === 'due'
                              ? dated(r.dueDate)
                              : c.key === 'filed'
                                ? r.filedOn
                                  ? dated(r.filedOn)
                                  : r.status === 'overdue'
                                    ? 'Not filed'
                                    : '—'
                                : r.days.text;
                  const colour =
                    c.key === 'days'
                      ? r.days.tone === 'positive'
                        ? SBC_HEX.green
                        : r.days.tone === 'danger'
                          ? DASH_HEX.overdue.text
                          : COLOR.muted
                      : c.key === 'filed' && !r.filedOn
                        ? r.status === 'overdue'
                          ? DASH_HEX.overdue.text
                          : COLOR.muted
                        : COLOR.ink;
                  return (
                    <Text key={c.key} style={[s.dText, { flex: c.flex, color: colour, paddingRight: 3 }, c.key === 'filing' ? { fontWeight: 500 } : {}]}>
                      {text}
                    </Text>
                  );
                })}
              </View>
            ))}
          </Fragment>
        );
      })}
    </View>
  );
}

/** Lines a page holds in two side-by-side tables; a longer list is one full-width table that runs on. */
const TWO_COLUMN_LINES = 46;

/** Split the groups into two halves of about the same number of lines. */
export function halves(groups: readonly DetailGroup[]): [DetailGroup[], DetailGroup[]] {
  const lines = (g: DetailGroup) => g.rows.length + 1;
  const total = groups.reduce((n, g) => n + lines(g), 0);
  let run = 0;
  let cut = groups.length;
  for (let i = 0; i < groups.length; i += 1) {
    run += lines(groups[i]!);
    if (run >= total / 2) {
      cut = i + 1;
      break;
    }
  }
  return [groups.slice(0, cut), groups.slice(cut)];
}

const bandRight = (section: Section, fyLabel: string): string =>
  [`${section.total} ${section.total === 1 ? 'filing' : 'filings'} in ${section.ranged ? section.scopeLabel : fyLabel}`, `${section.counts.filed} filed`, section.counts.overdue ? `${section.counts.overdue} overdue` : null]
    .filter(Boolean)
    .join(' · ');

function DetailPage({ section, dash }: { section: Section; dash: FilingDashboard }) {
  const cols = detailCols(section.cadence, dash.oneClient);
  const lines = section.groups.reduce((n, g) => n + g.rows.length + (g.label ? 1 : 0), 0);
  const two = section.cadence !== 'yearly' && dash.oneClient && section.groups.length > 1 && lines <= TWO_COLUMN_LINES;
  const [left, right] = halves(section.groups);
  return (
    <Fragment>
      <View break />
      <View style={{ borderRadius: 6, overflow: 'hidden' }}>
        <Banner cadence={section.cadence} title={`${section.title} · ${section.rangeLabel}`} right={bandRight(section, dash.fyLabel)} height={24} />
      </View>
      <StatusKey />
      {two ? (
        <View style={s.twoCols}>
          <View style={{ flex: 1 }}>
            <DetailTable groups={left} cols={cols} />
          </View>
          <View style={{ flex: 1 }}>{right.length ? <DetailTable groups={right} cols={cols} /> : null}</View>
        </View>
      ) : (
        <DetailTable groups={section.groups} cols={cols} />
      )}
      {section.laterRows ? (
        <Text style={[s.note, { paddingHorizontal: 0 }]}>
          {`${section.laterRows} ${section.noun} ${section.laterRows === 1 ? 'filing is' : 'filings are'} for later periods. Nothing in them is due yet.`}
        </Text>
      ) : null}
    </Fragment>
  );
}

function HowToRead({ today }: { today: string }) {
  const cols = [
    {
      title: 'Status',
      text: `Filed: a filed date is recorded. Overdue: not filed and the due date has passed. Due soon: due in 15 days or less. Upcoming: due later. As on ${shortDate(today)} ${today.slice(0, 4)}.`,
    },
    { title: 'On time %', text: 'Filings filed on or before the due date, divided by all filings that are due so far. Filings not due yet are not counted.' },
    { title: 'Days', text: 'Filed filings: days before (green) or after (red) the due date. Open filings: days to the due date, or days late in red.' },
  ];
  return (
    <View style={s.read} wrap={false}>
      <View style={[s.attnHead, { paddingVertical: 8 }]}>
        <Text style={s.attnTitle}>How to read this report</Text>
      </View>
      {cols.map((c) => (
        <View key={c.title} style={s.readCol}>
          <Text style={s.readTitle}>{c.title}</Text>
          <Text style={s.readText}>{c.text}</Text>
        </View>
      ))}
    </View>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* The document                                                                                */
/* ------------------------------------------------------------------------------------------ */

/** The KPI tiles as the document kit draws them. */
export function dashKpiData(dash: FilingDashboard): KpiData[] {
  const icons: Record<string, string> = { month: 'M', filed: 'F', week: '7', late: '!', ontime: '%' };
  return kpiTiles(dash.kpis).map((t) => ({
    label: t.label,
    value: t.value,
    change: t.sub,
    trend: t.arrow === 'up' ? 'up' : t.arrow === 'down' ? 'down' : 'flat',
    tone: t.tone ?? 'muted',
    icon: icons[t.key],
    negative: t.key === 'late' && t.value !== '0',
  }));
}

export type FilingStatusDocProps = { rows: readonly ReportRow[]; options: ReportOptions; today: string };

export function FilingStatusDoc({ rows, options, today }: FilingStatusDocProps) {
  const report = buildFilingReport(rows, options, today);
  const dash = buildFilingDashboard(rows, options.fyLabel, today, { ranges: options.ranges, otherYears: options.otherYears });
  const filters = options.filters?.filter(Boolean) ?? [];
  const meta = {
    ...report.meta,
    client: dash.clientLine,
    period: { label: dash.fyLabel, lines: [`As on ${shortDate(today)} ${today.slice(0, 4)}`, filters.length ? `Filters: ${filters.join(' · ')}` : 'All filings in view'] },
  };
  const running = [meta.title, meta.client, dash.fyLabel].filter(Boolean).join(' · ');
  // Every panel's table gets the same number of lines, so the three total rows line up.
  const rowsShown = Math.max(1, ...SECTION_ORDER.map((c) => dash.sections[c].latest.length));
  const detail = SECTION_ORDER.map((c) => dash.sections[c]).filter((sec) => sec.groups.length > 0);
  return (
    <DocFrame title={meta.title} orientation="landscape" header={<DocHeader {...meta} />} runningTitle={running}>
      <KpiRow tiles={dashKpiData(dash)} />
      <View style={s.panels}>
        {SECTION_ORDER.map((c) => (
          <Panel key={c} section={dash.sections[c]} fyLabel={dash.fyLabel} rowsShown={rowsShown} />
        ))}
      </View>
      <Attention dash={dash} />
      {detail.map((sec) => (
        <DetailPage key={sec.cadence} section={sec} dash={dash} />
      ))}
      <HowToRead today={today} />
    </DocFrame>
  );
}
