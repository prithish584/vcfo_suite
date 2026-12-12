import { Fragment } from 'react';
import { Circle, Line, Path, Rect, StyleSheet, Svg, Text, View } from '@react-pdf/renderer';
import { toTableRows } from '@/lib/doc-kit';
import { DataTable, DocFrame, DocHeader, KpiRow, NotesBox, SectionBand } from '@/lib/doc-kit/pdf';
import { COLOR } from '@/lib/doc-kit/tokens';
import type { DocCells, DocColumn } from '@/lib/doc-kit/types';
import { buildFilingReport, classifyFiling, type ReportOptions, type ReportRow } from './filing-report';
import {
  CADENCE_TITLE,
  CADENCES,
  cadenceOf,
  countOutcomes,
  currentMonthSlot,
  daysBetween,
  FY_MONTHS,
  FY_QUARTERS,
  monthlyGrid,
  needsAttention,
  nextDue,
  onTimeShare,
  quarterlyGrid,
  reportFyStart,
  type Cadence,
  type Counts,
  type GridCell,
  type GridRow,
  type SlotOutcome,
} from './cadence';

/**
 * The Filing Status Report PDF, frequency first (owner, 11 Dec 2026). Page 1 answers "how are we
 * doing": the five counts, one card per frequency (Monthly, Quarterly, Yearly) with a donut of
 * outcomes and the next due date, and the filings that need attention. Then one grid per
 * frequency: monthly filings as rows of twelve month cells, quarterly filings as rows of four
 * quarter cells, yearly filings as a list. It follows the MIS profitability report's look through
 * the shared document kit: navy bands, one orange, white cards on a pale blue page, Roboto.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "28 Jul" from an ISO date. */
const short = (iso: string) => `${iso.slice(8, 10)} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pctText = (share: number | null) => (share === null ? '–' : `${Math.round(share * 100)}%`);

/** Each outcome's colour and word. Colour is information only: green on time, amber late, red overdue, grey pending. */
const OUTCOME: Record<SlotOutcome, { colour: string; word: string }> = {
  'on-time': { colour: COLOR.positive, word: 'On time' },
  late: { colour: COLOR.warning, word: 'Filed late' },
  overdue: { colour: COLOR.danger, word: 'Overdue' },
  pending: { colour: COLOR.muted, word: 'Pending' },
  none: { colour: COLOR.line, word: 'No filing' },
};
const LEGEND_ORDER: SlotOutcome[] = ['on-time', 'late', 'overdue', 'pending'];

const s = StyleSheet.create({
  cards: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  card: { flex: 1, backgroundColor: COLOR.card, border: `0.8pt solid ${COLOR.line}`, borderRadius: 5, overflow: 'hidden' },
  cardHead: { backgroundColor: COLOR.navy, borderBottom: `2pt solid ${COLOR.orange}`, paddingVertical: 4, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' },
  cardTitle: { fontSize: 9.5, fontWeight: 700, color: COLOR.white },
  cardCount: { marginLeft: 'auto', fontSize: 7, color: COLOR.white },
  cardBody: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingTop: 8, paddingBottom: 6 },
  donutBox: { width: 70, height: 70, marginRight: 12 },
  donutCentre: { position: 'absolute', top: 0, left: 0, width: 70, height: 70, alignItems: 'center', justifyContent: 'center' },
  donutPct: { fontSize: 13, fontWeight: 700, color: COLOR.navy },
  donutWord: { fontSize: 5.8, color: COLOR.muted, marginTop: 1 },
  legend: { flex: 1 },
  legendRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 1.6, borderBottom: `0.4pt solid ${COLOR.line}` },
  legendWord: { fontSize: 7.4, color: COLOR.ink, marginLeft: 5, flex: 1 },
  legendNum: { fontSize: 8.2, fontWeight: 700, color: COLOR.navy, width: 22, textAlign: 'right' },
  legendPct: { fontSize: 6.4, color: COLOR.muted, width: 24, textAlign: 'right' },
  cardFoot: { flexDirection: 'row', alignItems: 'center', borderTop: `0.4pt solid ${COLOR.line}`, backgroundColor: COLOR.rowAlt, paddingVertical: 4, paddingHorizontal: 10 },
  footLabel: { fontSize: 6.4, color: COLOR.muted, marginRight: 5 },
  footValue: { fontSize: 7.2, fontWeight: 700, color: COLOR.navy },
  footRest: { fontSize: 7, color: COLOR.ink, marginLeft: 4, flexShrink: 1 },
  more: { fontSize: 6.8, color: COLOR.muted, marginTop: -4, marginBottom: 8 },
  grid: { backgroundColor: COLOR.card, border: `0.8pt solid ${COLOR.line}`, borderRadius: 4, overflow: 'hidden' },
  gHead: { flexDirection: 'row', backgroundColor: COLOR.navy, minHeight: 20, alignItems: 'stretch' },
  gHeadText: { fontSize: 7, fontWeight: 700, color: COLOR.white },
  gHeadSub: { fontSize: 5.4, color: '#C9D4E6', marginTop: 0.5 },
  gRow: { flexDirection: 'row', borderBottom: `0.4pt solid ${COLOR.line}`, minHeight: 15, alignItems: 'stretch' },
  gClientEdge: { borderTop: `0.9pt solid ${COLOR.navy}` },
  cell: { paddingHorizontal: 4, justifyContent: 'center' },
  name: { fontSize: 7.2, color: COLOR.ink },
  client: { fontSize: 7.2, fontWeight: 700, color: COLOR.navy },
  slot: { paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', borderLeft: `0.4pt solid ${COLOR.line}` },
  slotDays: { fontSize: 5.4, fontWeight: 700, marginLeft: 1.5 },
  qText: { fontSize: 6.4, marginLeft: 4, flexShrink: 1 },
  result: { flexDirection: 'row', alignItems: 'center', borderLeft: `0.4pt solid ${COLOR.line}`, paddingHorizontal: 4 },
  bar: { height: 4, borderRadius: 2, backgroundColor: COLOR.mutedSoft, flex: 1, overflow: 'hidden', flexDirection: 'row' },
  resultPct: { fontSize: 7, fontWeight: 700, color: COLOR.navy, width: 22, textAlign: 'right' },
  keyRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: -1, marginBottom: 6 },
  keyItem: { flexDirection: 'row', alignItems: 'center', marginRight: 12 },
  keyText: { fontSize: 6.6, color: COLOR.muted, marginLeft: 3 },
});

/* ------------------------------------------------------------------------------------------ */
/* Marks and the donut                                                                         */
/* ------------------------------------------------------------------------------------------ */

/** The status mark of a grid cell. Each outcome has its own shape as well as its own colour, so it reads in black and white. */
export function Mark({ outcome, size = 8 }: { outcome: SlotOutcome; size?: number }) {
  const c = OUTCOME[outcome].colour;
  return (
    <Svg width={size} height={size} viewBox="0 0 8 8">
      {outcome === 'on-time' ? <Circle cx={4} cy={4} r={3.6} fill={c} /> : null}
      {outcome === 'late' ? (
        <>
          <Circle cx={4} cy={4} r={3.2} fill="none" stroke={c} strokeWidth={0.9} />
          <Path d="M4,0.8 A3.2,3.2 0 0 0 4,7.2 Z" fill={c} />
        </>
      ) : null}
      {outcome === 'overdue' ? (
        <>
          <Rect x={0.4} y={0.4} width={7.2} height={7.2} rx={1.6} fill={c} />
          <Line x1={2.4} y1={2.4} x2={5.6} y2={5.6} stroke={COLOR.white} strokeWidth={1.1} />
          <Line x1={5.6} y1={2.4} x2={2.4} y2={5.6} stroke={COLOR.white} strokeWidth={1.1} />
        </>
      ) : null}
      {outcome === 'pending' ? <Circle cx={4} cy={4} r={3.1} fill="none" stroke={c} strokeWidth={0.9} /> : null}
      {outcome === 'none' ? <Circle cx={4} cy={4} r={0.9} fill="#B8C3D3" /> : null}
    </Svg>
  );
}

function arc(cx: number, cy: number, R: number, r: number, a0: number, a1: number): string {
  const p = (rad: number, a: number) => `${(cx + rad * Math.sin(a)).toFixed(2)},${(cy - rad * Math.cos(a)).toFixed(2)}`;
  const big = a1 - a0 > Math.PI ? 1 : 0;
  return `M${p(R, a0)} A${R},${R} 0 ${big} 1 ${p(R, a1)} L${p(r, a1)} A${r},${r} 0 ${big} 0 ${p(r, a0)} Z`;
}

/** A ring of the four outcomes, with the on-time share in the middle. */
function Donut({ counts }: { counts: Counts }) {
  const parts = LEGEND_ORDER.map((o) => ({ o, n: counts[o as keyof Counts] as number })).filter((p) => p.n > 0);
  const total = parts.reduce((a, p) => a + p.n, 0);
  let a = 0;
  return (
    <View style={s.donutBox}>
      <Svg width={70} height={70} viewBox="0 0 70 70">
        {total === 0 ? <Circle cx={35} cy={35} r={30} fill="none" stroke={COLOR.line} strokeWidth={9} /> : null}
        {parts.length === 1 ? <Circle cx={35} cy={35} r={30.5} fill="none" stroke={OUTCOME[parts[0]!.o].colour} strokeWidth={9} /> : null}
        {parts.length > 1
          ? parts.map((p) => {
              const a0 = a;
              a += (p.n / total) * Math.PI * 2;
              // A hairline of white between slices keeps them apart.
              return <Path key={p.o} d={arc(35, 35, 35, 26, a0, a)} fill={OUTCOME[p.o].colour} stroke={COLOR.white} strokeWidth={0.8} />;
            })
          : null}
      </Svg>
      <View style={s.donutCentre}>
        <Text style={s.donutPct}>{pctText(onTimeShare(counts))}</Text>
        <Text style={s.donutWord}>on time</Text>
      </View>
    </View>
  );
}

/** The key under a grid: every mark with its word. */
function MarkKey({ withNone = true, note }: { withNone?: boolean; note?: string }) {
  return (
    <View style={s.keyRow} wrap={false}>
      {[...LEGEND_ORDER, ...(withNone ? (['none'] as const) : [])].map((o) => (
        <View key={o} style={s.keyItem}>
          <Mark outcome={o} size={7} />
          <Text style={s.keyText}>{o === 'none' ? 'Not in this report' : OUTCOME[o].word}</Text>
        </View>
      ))}
      {note ? <Text style={[s.keyText, { marginLeft: 'auto' }]}>{note}</Text> : null}
    </View>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Page 1                                                                                      */
/* ------------------------------------------------------------------------------------------ */

function CadenceCard({ cadence, rows, today }: { cadence: Cadence; rows: readonly ReportRow[]; today: string }) {
  const counts = countOutcomes(rows, today);
  const next = nextDue(rows, today);
  return (
    <View style={s.card} wrap={false}>
      <View style={s.cardHead}>
        <Text style={s.cardTitle}>{CADENCE_TITLE[cadence]}</Text>
        <Text style={s.cardCount}>{plural(counts.total, 'filing')}</Text>
      </View>
      <View style={s.cardBody}>
        <Donut counts={counts} />
        <View style={s.legend}>
          {LEGEND_ORDER.map((o) => {
            const n = counts[o as keyof Counts] as number;
            return (
              <View key={o} style={s.legendRow}>
                <Mark outcome={o} size={7} />
                <Text style={s.legendWord}>{OUTCOME[o].word}</Text>
                <Text style={[s.legendNum, o === 'overdue' && n > 0 ? { color: COLOR.danger } : {}]}>{n}</Text>
                <Text style={s.legendPct}>{counts.total ? `${Math.round((n / counts.total) * 100)}%` : ''}</Text>
              </View>
            );
          })}
        </View>
      </View>
      <View style={s.cardFoot}>
        <Text style={s.footLabel}>Next due</Text>
        {next ? (
          <>
            <Text style={s.footValue}>{short(next.date)}</Text>
            <Text style={s.footRest}>{`· ${next.filing} · ${plural(next.clients, 'client')}`}</Text>
          </>
        ) : (
          <Text style={s.footRest}>Nothing open</Text>
        )}
      </View>
    </View>
  );
}

const ATTENTION_MAX = 10;

function Attention({ rows, today, oneClient }: { rows: readonly ReportRow[]; today: string; oneClient: boolean }) {
  const all = needsAttention(rows, today);
  const overdue = all.filter((a) => a.kind === 'overdue').length;
  const soon = all.length - overdue;
  const shown = all.slice(0, ATTENTION_MAX);
  const columns: DocColumn[] = [
    { key: 'cadence', label: 'Frequency', width: 0.9 },
    ...(oneClient ? [] : [{ key: 'client', label: 'Client', width: 2.2 }]),
    { key: 'filing', label: 'Filing', width: 2 },
    { key: 'period', label: 'Period', width: 1.2 },
    { key: 'due', label: 'Due', width: 1, kind: 'date' as const },
    { key: 'days', label: 'Days', width: 1, align: 'right' as const },
    { key: 'status', label: 'Status', width: 1, kind: 'status' as const },
  ];
  const cells: DocCells[] = shown.map((a) => ({
    cadence: CADENCE_TITLE[a.cadence],
    client: a.row.client,
    filing: a.row.filing,
    period: a.row.period,
    due: a.row.dueDate,
    days: a.kind === 'overdue' ? `${plural(a.days, 'day')} late` : a.days === 0 ? 'Today' : `in ${plural(a.days, 'day')}`,
    status: a.kind === 'overdue' ? 'Overdue' : 'Due soon',
  }));
  return (
    <>
      <SectionBand title="Needs attention" right={`${overdue} overdue · ${soon} due in the next 14 days`} />
      <DataTable columns={columns} rows={toTableRows(columns, { rows: cells })} head="navy" density="dense" emptyText="Nothing is overdue or due in the next 14 days." />
      {all.length > shown.length ? <Text style={s.more}>{`${all.length - shown.length} more are marked in the grids that follow.`}</Text> : null}
    </>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* The grids                                                                                   */
/* ------------------------------------------------------------------------------------------ */

const W = { client: 1.55, filing: 1.45, month: 0.47, quarter: 1.3, result: 1.05 };

/** On time as a share of what is due in a row, as a short bar and a figure. */
function Result({ counts }: { counts: Counts }) {
  const share = onTimeShare(counts);
  const due = counts['on-time'] + counts.late + counts.overdue;
  const part = (n: number) => (due ? n / due : 0);
  return (
    <View style={[s.result, { flexGrow: W.result, flexBasis: 0 }]}>
      <View style={s.bar}>
        <View style={{ width: `${part(counts['on-time']) * 100}%`, backgroundColor: COLOR.positive }} />
        <View style={{ width: `${part(counts.late) * 100}%`, backgroundColor: COLOR.warning }} />
        <View style={{ width: `${part(counts.overdue) * 100}%`, backgroundColor: COLOR.danger }} />
      </View>
      <Text style={s.resultPct}>{pctText(share)}</Text>
    </View>
  );
}

function NameCells({ row, first, oneClient }: { row: GridRow; first: boolean; oneClient: boolean }) {
  return (
    <>
      {oneClient ? null : (
        <View style={[s.cell, { flexGrow: W.client, flexBasis: 0 }]}>
          <Text style={s.client}>{first ? row.client : ''}</Text>
        </View>
      )}
      <View style={[s.cell, { flexGrow: W.filing + (oneClient ? W.client : 0), flexBasis: 0 }]}>
        <Text style={s.name}>{row.filing}</Text>
      </View>
    </>
  );
}

function HeadNames({ oneClient }: { oneClient: boolean }) {
  return (
    <>
      {oneClient ? null : (
        <View style={[s.cell, { flexGrow: W.client, flexBasis: 0 }]}>
          <Text style={s.gHeadText}>Client</Text>
        </View>
      )}
      <View style={[s.cell, { flexGrow: W.filing + (oneClient ? W.client : 0), flexBasis: 0 }]}>
        <Text style={s.gHeadText}>Filing</Text>
      </View>
    </>
  );
}

function HeadResult() {
  return (
    <View style={[s.cell, { flexGrow: W.result, flexBasis: 0, alignItems: 'flex-end' }]}>
      <Text style={s.gHeadText}>On time</Text>
      <Text style={s.gHeadSub}>of filings due</Text>
    </View>
  );
}

const CURRENT = COLOR.orangeSoft;

function MonthCell({ cell, current }: { cell: GridCell; current: boolean }) {
  const late = cell.outcome === 'late' || cell.outcome === 'overdue';
  return (
    <View style={[s.slot, { flexGrow: W.month, flexBasis: 0 }, current ? { backgroundColor: CURRENT } : {}]}>
      <Mark outcome={cell.outcome} />
      {late ? <Text style={[s.slotDays, { color: OUTCOME[cell.outcome].colour }]}>{`${cell.daysLate}d`}</Text> : null}
    </View>
  );
}

function MonthlyGrid({ rows, fyStart, today, oneClient }: { rows: GridRow[]; fyStart: number; today: string; oneClient: boolean }) {
  const now = currentMonthSlot(fyStart, today);
  return (
    <View style={s.grid}>
      <View style={s.gHead} fixed>
        <HeadNames oneClient={oneClient} />
        {FY_MONTHS.map((m, i) => (
          <View key={m} style={[s.cell, { flexGrow: W.month, flexBasis: 0, alignItems: 'center' }, i === now ? { backgroundColor: COLOR.orange } : {}]}>
            <Text style={s.gHeadText}>{m}</Text>
            <Text style={[s.gHeadSub, i === now ? { color: COLOR.white } : {}]}>{String((i < 9 ? fyStart : fyStart + 1) % 100).padStart(2, '0')}</Text>
          </View>
        ))}
        <HeadResult />
      </View>
      {rows.map((r, n) => {
        const first = n === 0 || rows[n - 1]!.client !== r.client;
        return (
          <View key={`${r.client}-${r.filing}`} style={[s.gRow, first && n > 0 && !oneClient ? s.gClientEdge : {}]} wrap={false}>
            <NameCells row={r} first={first} oneClient={oneClient} />
            {r.cells.map((c, i) => (
              <MonthCell key={i} cell={c} current={i === now} />
            ))}
            <Result counts={r.counts} />
          </View>
        );
      })}
    </View>
  );
}

function quarterText(cell: GridCell): { text: string; colour: string } {
  const r = cell.row;
  const half = cell.half ? `${cell.half} · ` : '';
  if (!r) return { text: '', colour: COLOR.muted };
  if (cell.outcome === 'on-time') return { text: `${half}Filed ${short(r.filedOn!)}`, colour: COLOR.ink };
  if (cell.outcome === 'late') return { text: `${half}Filed ${short(r.filedOn!)} · ${cell.daysLate}d late`, colour: COLOR.warning };
  if (cell.outcome === 'overdue') return { text: `${half}Due ${short(r.dueDate)} · ${cell.daysLate}d late`, colour: COLOR.danger };
  return { text: `${half}Due ${short(r.dueDate)}`, colour: COLOR.muted };
}

function currentQuarterSlot(fyStart: number, today: string): number {
  const m = currentMonthSlot(fyStart, today);
  return m < 0 ? -1 : Math.floor(m / 3);
}

function QuarterlyGrid({ rows, fyStart, today, oneClient }: { rows: GridRow[]; fyStart: number; today: string; oneClient: boolean }) {
  const now = currentQuarterSlot(fyStart, today);
  return (
    <View style={s.grid}>
      <View style={s.gHead} fixed>
        <HeadNames oneClient={oneClient} />
        {FY_QUARTERS.map((q, i) => (
          <View key={q.label} style={[s.cell, { flexGrow: W.quarter, flexBasis: 0 }, i === now ? { backgroundColor: COLOR.orange } : {}]}>
            <Text style={s.gHeadText}>{q.label}</Text>
            <Text style={[s.gHeadSub, i === now ? { color: COLOR.white } : {}]}>{q.months}</Text>
          </View>
        ))}
        <HeadResult />
      </View>
      {rows.map((r, n) => {
        const first = n === 0 || rows[n - 1]!.client !== r.client;
        return (
          <View key={`${r.client}-${r.filing}`} style={[s.gRow, { minHeight: 16 }, first && n > 0 && !oneClient ? s.gClientEdge : {}]} wrap={false}>
            <NameCells row={r} first={first} oneClient={oneClient} />
            {r.cells.map((c, i) => {
              const t = quarterText(c);
              return (
                <View key={i} style={[s.slot, { flexGrow: W.quarter, flexBasis: 0, justifyContent: 'flex-start' }, i === now ? { backgroundColor: CURRENT } : {}]}>
                  <Mark outcome={c.outcome} />
                  <Text style={[s.qText, { color: t.colour }]}>{t.text}</Text>
                </View>
              );
            })}
            <Result counts={r.counts} />
          </View>
        );
      })}
    </View>
  );
}

const STATUS_WORD = { 'on-time': 'Filed', late: 'Filed late', pending: 'Pending', overdue: 'Overdue' } as const;

function YearlyList({ rows, today, oneClient, title, right }: { rows: readonly ReportRow[]; today: string; oneClient: boolean; title: string; right: string }) {
  const columns: DocColumn[] = [
    { key: 'filing', label: 'Filing', width: 2.4 },
    { key: 'area', label: 'Area', width: 1 },
    { key: 'period', label: 'Period', width: 1.2 },
    { key: 'due', label: 'Due', width: 1.05, kind: 'date' as const },
    { key: 'filedOn', label: 'Filed on', width: 1.05, kind: 'date' as const },
    { key: 'reference', label: 'Reference (ARN)', width: 1.8 },
    { key: 'days', label: 'Days', width: 1, align: 'right' as const },
    { key: 'status', label: 'Status', width: 1, kind: 'status' as const },
  ];
  const sorted = [...rows].sort((a, b) => a.client.localeCompare(b.client) || a.dueDate.localeCompare(b.dueDate) || a.filing.localeCompare(b.filing));
  const cellsOf = (r: ReportRow): DocCells => {
    const o = classifyFiling(r.dueDate, r.filedOn, today);
    const gap = daysBetween(r.dueDate, r.filedOn ?? today);
    return {
      client: r.client,
      filing: r.filing,
      area: r.area,
      period: r.period,
      due: r.dueDate,
      filedOn: r.filedOn,
      reference: r.reference,
      days: o === 'late' || o === 'overdue' ? `${plural(gap, 'day')} late` : o === 'pending' ? `in ${plural(-gap, 'day')}` : '',
      status: STATUS_WORD[o],
    };
  };
  const clients = [...new Set(sorted.map((r) => r.client))];
  const table = oneClient ? { rows: sorted.map(cellsOf) } : { groups: clients.map((c) => ({ label: c, rows: sorted.filter((r) => r.client === c).map(cellsOf) })) };
  return (
    <>
      <SectionBand title={title} right={right} />
      <DataTable columns={columns} rows={toTableRows(columns, table)} head="navy" density="dense" emptyText="No yearly filings in this report." />
    </>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* The document                                                                                */
/* ------------------------------------------------------------------------------------------ */

const bandRight = (c: Counts) => [plural(c.total, 'filing'), c.overdue ? `${c.overdue} overdue` : null, `${pctText(onTimeShare(c))} on time`].filter(Boolean).join(' · ');

export type FilingStatusDocProps = { rows: readonly ReportRow[]; options: ReportOptions; today: string };

export function FilingStatusDoc({ rows, options, today }: FilingStatusDocProps) {
  const report = buildFilingReport(rows, options, today);
  const fyStart = reportFyStart(rows, options.fyLabel, today);
  const fyLabel = options.fyLabel ?? `FY ${fyStart}-${String((fyStart + 1) % 100).padStart(2, '0')}`;
  const oneClient = new Set(rows.map((r) => r.client)).size <= 1;
  const by: Record<Cadence, ReportRow[]> = { monthly: [], quarterly: [], yearly: [] };
  for (const r of rows) by[cadenceOf(r.frequency)].push(r);
  const monthly = monthlyGrid(by.monthly, fyStart, today);
  const quarterly = quarterlyGrid(by.quarterly, fyStart, today);
  const outside = [...monthly.outside, ...quarterly.outside];
  const filters = options.filters?.filter(Boolean) ?? [];
  const meta = { ...report.meta, period: { label: fyLabel, lines: [`As on ${short(today)} ${today.slice(0, 4)}`, filters.length ? `Filters: ${filters.length} applied` : 'All filings in view'] } };
  const counts = { monthly: countOutcomes(by.monthly, today), quarterly: countOutcomes(by.quarterly, today), yearly: countOutcomes(by.yearly, today) };
  const title = [meta.title, meta.client].filter(Boolean).join(' · ');
  return (
    <DocFrame title={meta.title} orientation="landscape" header={<DocHeader {...meta} />} runningTitle={title}>
      <KpiRow tiles={report.kpis} />
      <View style={s.cards}>
        {CADENCES.map((c) => (
          <CadenceCard key={c} cadence={c} rows={by[c]} today={today} />
        ))}
      </View>
      <Attention rows={rows} today={today} oneClient={oneClient} />

      {monthly.rows.length ? (
        <Fragment>
          <View break />
          <SectionBand title={`Monthly · ${fyLabel}`} right={bandRight(counts.monthly)} />
          <MarkKey note="The figure beside a mark is days late. The orange column is this month." />
          <MonthlyGrid rows={monthly.rows} fyStart={fyStart} today={today} oneClient={oneClient} />
          <View style={{ height: 10 }} />
        </Fragment>
      ) : null}

      {quarterly.rows.length ? (
        <Fragment>
          <SectionBand title={`Quarterly · ${fyLabel}`} right={bandRight(counts.quarterly)} />
          <MarkKey note="Half-yearly filings show H1 in Q2 and H2 in Q4. The orange column is this quarter." />
          <QuarterlyGrid rows={quarterly.rows} fyStart={fyStart} today={today} oneClient={oneClient} />
          <View style={{ height: 10 }} />
        </Fragment>
      ) : null}

      {by.yearly.length ? <YearlyList rows={by.yearly} today={today} oneClient={oneClient} title={`Yearly · ${fyLabel}`} right={bandRight(counts.yearly)} /> : null}
      {outside.length ? <YearlyList rows={outside} today={today} oneClient={oneClient} title="Other periods" right={`${plural(outside.length, 'filing')} for a period outside ${fyLabel}`} /> : null}

      <NotesBox
        title="How to read this report"
        notes={[
          `On time: filed on or before the due date. Filed late: filed after it. Overdue: not filed and the due date has passed. Pending: not filed, and the due date has not passed (as on ${short(today)} ${today.slice(0, 4)}).`,
          'On time % counts only filings that are already due: on time ÷ (on time + filed late + overdue). Pending filings are left out.',
          'Monthly and quarterly filings sit in the month or quarter they report on, not the month they are due. Half-yearly filings are in the quarterly grid; one-time filings are in the yearly list.',
          ...(filters.length ? [`Filters applied: ${filters.join(' · ')}.`] : []),
        ]}
      />
    </DocFrame>
  );
}
