'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, CalendarCheck, CalendarDays, CircleCheck, Clock, Flag, LayoutGrid, Maximize2, Target, type LucideIcon } from 'lucide-react';
import { DashDonut } from '@/components/dash/DashSection';
import { Modal } from '@/components/ui/modal';
import { FilterSelect } from '@/components/ui/native-select';
import { OnTimeColumns } from '@/components/compliances/OnTimeColumns';
import { PeriodRangePicker } from '@/components/compliances/PeriodRangePicker';
import { shortDate, type Cadence } from '@/lib/compliance/filing-report/cadence';
import {
  attentionLine,
  buildFilingDashboard,
  DASH_STATUSES,
  DASH_WORD,
  filedOnText,
  kpiTiles,
  PANEL_VIEWS,
  pct,
  pieNote,
  SECTION_ORDER,
  type DashRanges,
  type DashStatus,
  type FilingDashboard,
  type PeriodRange,
  type YearRows,
  type PanelView,
  type Section,
} from '@/lib/compliance/filing-report/filing-dashboard';
import type { ReportRow } from '@/lib/compliance/filing-report/filing-report';
import { STATUS_STROKE } from '@/lib/compliance/spectrum-status';
import { cn } from '@/lib/utils';
import { SBC, SbcBand } from '@/views/mis/dashboard/SbcStyle';

/**
 * The Dashboard tab of the Filings page (owner, 12 Dec 2026, design v3). It uses the Profitability
 * look (SbcStyle): KPI tiles with a round orange icon, navy section banners with the slanted orange
 * block, light orange table heads and total rows. Page 1 of the Filing Status Report PDF draws the
 * same model (`buildFilingDashboard`), so the download is what the screen shows.
 */

const NAVY_TEXT = 'text-[#0b2a5b] dark:text-ink';
const SECTION_ICON: Record<Cadence, LucideIcon> = { monthly: CalendarDays, quarterly: LayoutGrid, yearly: CalendarCheck };
/** The From / To picker per panel: what it picks, and the columns of its grid. */
const RANGE_UNIT: Record<Cadence, { unit: string; columns: number }> = {
  monthly: { unit: 'month', columns: 3 },
  quarterly: { unit: 'quarter', columns: 2 },
  yearly: { unit: 'year', columns: 2 },
};
const KPI_ICON: Record<string, LucideIcon> = { month: CalendarDays, filed: CircleCheck, week: Clock, late: AlertTriangle, ontime: Target };

/** Status pills in the app's status colours: soft background, dark text. */
const PILL: Record<DashStatus, string> = {
  filed: 'bg-positive-soft text-positive',
  'due-soon': 'bg-warning-soft text-warning',
  overdue: 'bg-danger-soft text-danger',
  upcoming: 'bg-upcoming-soft text-ink-muted',
};
const SWATCH: Record<DashStatus, string> = { filed: 'bg-positive-mid', 'due-soon': 'bg-warning-mid', overdue: 'bg-danger-mid', upcoming: 'bg-upcoming-mid' };

export function StatusPill({ status }: { status: DashStatus }) {
  return <span className={cn('inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold', PILL[status])}>{DASH_WORD[status]}</span>;
}

function KpiTiles({ dash }: { dash: FilingDashboard }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      {kpiTiles(dash.kpis).map((t) => {
        const Icon = KPI_ICON[t.key] ?? Target;
        return (
          <div key={t.key} className="flex items-center gap-3 rounded-xl border border-line bg-surface-raised px-3.5 py-3 shadow-sm">
            <span className={cn('flex size-11 shrink-0 items-center justify-center rounded-full', SBC.orange)} aria-hidden>
              <Icon size={22} strokeWidth={2.1} />
            </span>
            <div className="min-w-0">
              <div className={cn('text-[13px] font-semibold', NAVY_TEXT)}>{t.label}</div>
              <div className={cn('truncate text-[21px] font-bold leading-tight tabular-nums', NAVY_TEXT, t.tone === 'danger' && 'text-danger dark:text-danger')}>{t.value}</div>
              <div className={cn('truncate text-[11.5px] font-medium tabular-nums', t.tone === 'positive' ? 'text-[#138a3e]' : t.tone === 'danger' ? 'text-danger' : 'text-ink-muted')}>
                {t.arrow === 'up' ? '▲ ' : t.arrow === 'down' ? '▼ ' : ''}
                {t.sub}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** The status pie with the share of each part of 7% or more written on the ring. */
function StatusPie({ section, size = 136 }: { section: Section; size?: number }) {
  const total = section.total;
  const thickness = Math.round((size * 12) / 84);
  const rad = (size - thickness) / 2;
  let a = 0;
  const marks = DASH_STATUSES.flatMap((st) => {
    const n = section.counts[st];
    if (!total || !n) return [];
    const a0 = a;
    a += (n / total) * Math.PI * 2;
    if (n / total < 0.07) return [];
    const mid = (a0 + a) / 2;
    return [{ st, x: size / 2 + rad * Math.sin(mid), y: size / 2 - rad * Math.cos(mid), text: `${pct(n, total)}%` }];
  });
  return (
    <div className="relative flex-none" style={{ width: size, height: size }}>
      <DashDonut
        size={size}
        centerLabel={total}
        centerCaption="filings"
        segments={total ? DASH_STATUSES.map((st) => ({ n: section.counts[st], color: STATUS_STROKE[st] })) : [{ n: 1, color: 'oklch(var(--line-soft))' }]}
      />
      {marks.map((m) => (
        <span key={m.st} className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 text-[9.5px] font-bold text-white" style={{ left: m.x, top: m.y }} aria-hidden>
          {m.text}
        </span>
      ))}
    </div>
  );
}

function StatusLegend({ section }: { section: Section }) {
  return (
    <ul className="grid min-w-0 flex-1 gap-0.5">
      {DASH_STATUSES.map((st) => (
        <li key={st} className="flex items-center gap-2 border-b border-line-soft py-1 text-[12.5px] text-ink-2 last:border-b-0">
          <i className={cn('h-2 w-2 flex-none rounded-[2px]', SWATCH[st])} aria-hidden />
          <span className="flex-1">{DASH_WORD[st]}</span>
          <b className={cn('font-semibold tabular-nums text-ink', st === 'overdue' && section.counts[st] > 0 && 'text-danger')}>{section.counts[st]}</b>
          <span className="w-9 text-right tabular-nums text-ink-muted">{pct(section.counts[st], section.total)}%</span>
        </li>
      ))}
    </ul>
  );
}

const HEAD = 'bg-[#fde7cf] text-[11.5px] font-semibold text-[#0b2a5b]';
const CELL = 'px-3 py-1.5 align-middle';

/** The panel's table for the Status view: the latest period's filings, padded so the three total rows line up. */
function LatestTable({ section, rowsShown }: { section: Section; rowsShown: number }) {
  const pad = section.latest.length ? Math.max(0, rowsShown - section.latest.length) : 0;
  return (
    <table className="w-full text-[12.5px]">
      <thead>
        <tr className={HEAD}>
          <th className={cn(CELL, 'text-left')}>Filing</th>
          <th className={cn(CELL, 'text-left')}>Due</th>
          <th className={cn(CELL, 'text-left')}>Filed on</th>
          <th className={cn(CELL, 'text-right')}>Status</th>
        </tr>
      </thead>
      <tbody>
        {section.latest.length === 0 ? (
          <tr>
            <td colSpan={4} className={cn(CELL, 'py-4 text-ink-muted')}>
              No {section.noun} filings this year
            </td>
          </tr>
        ) : null}
        {section.latest.map((line) => {
          const f = filedOnText(line);
          return (
            <tr key={line.key} className="h-[42px] border-b border-line-soft">
              <td className={CELL}>
                <div className="font-medium text-ink">{line.filing}</div>
                <div className="text-[11px] text-ink-muted">{[line.client, line.period].filter(Boolean).join(' · ')}</div>
              </td>
              <td className={cn(CELL, 'tabular-nums text-ink-2')}>{shortDate(line.dueDate)}</td>
              <td className={cn(CELL, 'tabular-nums', f.tone === 'danger' ? 'text-danger' : f.tone === 'muted' ? 'text-ink-muted' : 'text-ink-2')}>
                {f.text}
                {f.late ? <span className="ml-1 text-danger">{f.late}</span> : null}
              </td>
              <td className={cn(CELL, 'text-right')}>
                <StatusPill status={line.status} />
              </td>
            </tr>
          );
        })}
        {Array.from({ length: pad }, (_, i) => (
          <tr key={`pad-${i}`} className="h-[42px] border-b border-line-soft" aria-hidden>
            <td colSpan={4} />
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className={cn(SBC.totalRow, 'text-[12.5px]')}>
          <td className={CELL} colSpan={2}>
            Total · {section.latestFiled + section.latestOpen}
          </td>
          <td className={CELL}>{section.latestFiled} filed</td>
          <td className={cn(CELL, 'text-right')}>{section.latestOpen} open</td>
        </tr>
      </tfoot>
    </table>
  );
}

function OnTimeTable({ section }: { section: Section }) {
  const on = section.onTime.reduce((n, m) => n + m.onTime, 0);
  const late = section.onTime.reduce((n, m) => n + m.late, 0);
  return (
    <table className="w-full text-[12.5px]">
      <thead>
        <tr className={HEAD}>
          <th className={cn(CELL, 'text-left')}>Month due</th>
          <th className={cn(CELL, 'text-right')}>On time</th>
          <th className={cn(CELL, 'text-right')}>Late</th>
          <th className={cn(CELL, 'text-right')}>On time %</th>
        </tr>
      </thead>
      <tbody>
        {section.onTime.map((m) => (
          <tr key={m.key} className="border-b border-line-soft">
            <td className={CELL}>{m.label}</td>
            <td className={cn(CELL, 'text-right tabular-nums text-positive')}>{m.onTime}</td>
            <td className={cn(CELL, 'text-right tabular-nums', m.late ? 'text-danger' : 'text-ink-muted')}>{m.late}</td>
            <td className={cn(CELL, 'text-right tabular-nums')}>{m.onTime + m.late ? `${pct(m.onTime, m.onTime + m.late)}%` : '–'}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className={SBC.totalRow}>
          <td className={CELL}>Total</td>
          <td className={cn(CELL, 'text-right tabular-nums')}>{on}</td>
          <td className={cn(CELL, 'text-right tabular-nums')}>{late}</td>
          <td className={cn(CELL, 'text-right tabular-nums')}>{on + late ? `${pct(on, on + late)}%` : '–'}</td>
        </tr>
      </tfoot>
    </table>
  );
}

function AreaView({ section }: { section: Section }) {
  const filed = section.areas.reduce((n, a) => n + a.filed, 0);
  const due = section.areas.reduce((n, a) => n + a.due, 0);
  return (
    <>
      <div className="grid gap-2 px-4 pb-3">
        {section.areas.length === 0 ? <p className="text-[12.5px] text-ink-muted">Nothing is due yet</p> : null}
        {section.areas.map((a) => (
          <div key={a.area} className="flex items-center gap-2.5 text-[12.5px]">
            <span className="w-24 truncate text-ink">{a.area}</span>
            <span className="relative h-2 flex-1 overflow-hidden rounded-bar bg-surface-sunken" aria-hidden>
              <i className="absolute inset-y-0 left-0 rounded-bar bg-positive-mid" style={{ width: `${pct(a.filed, a.due)}%` }} />
            </span>
            <span className="w-10 text-right tabular-nums text-ink-muted">{pct(a.filed, a.due)}%</span>
          </div>
        ))}
      </div>
      <table className="w-full text-[12.5px]">
        <thead>
          <tr className={HEAD}>
            <th className={cn(CELL, 'text-left')}>Area</th>
            <th className={cn(CELL, 'text-right')}>Filed</th>
            <th className={cn(CELL, 'text-right')}>Due</th>
            <th className={cn(CELL, 'text-right')}>Filed %</th>
          </tr>
        </thead>
        <tbody>
          {section.areas.map((a) => (
            <tr key={a.area} className="border-b border-line-soft">
              <td className={CELL}>{a.area}</td>
              <td className={cn(CELL, 'text-right tabular-nums')}>{a.filed}</td>
              <td className={cn(CELL, 'text-right tabular-nums')}>{a.due}</td>
              <td className={cn(CELL, 'text-right tabular-nums')}>{pct(a.filed, a.due)}%</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className={SBC.totalRow}>
            <td className={CELL}>Total</td>
            <td className={cn(CELL, 'text-right tabular-nums')}>{filed}</td>
            <td className={cn(CELL, 'text-right tabular-nums')}>{due}</td>
            <td className={cn(CELL, 'text-right tabular-nums')}>{pct(filed, due)}%</td>
          </tr>
        </tfoot>
      </table>
      <p className="px-4 py-2 text-[11.5px] text-ink-muted">Due counts {section.noun} filings with a due date on or before today.</p>
    </>
  );
}

/** Every filing of a section, by period: the Expand view, and the same list as the PDF's later pages. */
function FullTable({ section, oneClient }: { section: Section; oneClient: boolean }) {
  const yearly = section.cadence === 'yearly';
  const cols = (oneClient ? 0 : 1) + (yearly ? 2 : 0) + 5;
  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className="w-full text-[12.5px]">
        <thead>
          <tr className={HEAD}>
            {oneClient ? null : <th className={cn(CELL, 'text-left')}>Client</th>}
            <th className={cn(CELL, 'text-left')}>Filing</th>
            {yearly ? <th className={cn(CELL, 'text-left')}>Area</th> : null}
            {yearly ? <th className={cn(CELL, 'text-left')}>Period</th> : null}
            <th className={cn(CELL, 'text-left')}>Due date</th>
            <th className={cn(CELL, 'text-left')}>Filed on</th>
            <th className={cn(CELL, 'text-left')}>Days</th>
            <th className={cn(CELL, 'text-right')}>Status</th>
          </tr>
        </thead>
        <tbody>
          {section.groups.map((g) => {
            const filed = g.rows.filter((r) => r.filedOn).length;
            return [
              g.label ? (
                <tr key={`${g.key}-head`} className={SBC.subtotalRow}>
                  <td className={cn(CELL, NAVY_TEXT)} colSpan={cols - 1}>
                    {g.label}
                  </td>
                  <td className={cn(CELL, 'text-right text-[11.5px] font-normal text-ink-muted')}>
                    {filed} filed · {g.rows.length - filed} open
                  </td>
                </tr>
              ) : null,
              ...g.rows.map((r) => (
                <tr key={r.key} className="border-b border-line-soft">
                  {oneClient ? null : <td className={cn(CELL, 'text-ink-2')}>{r.client}</td>}
                  <td className={cn(CELL, 'font-medium text-ink')}>{r.filing}</td>
                  {yearly ? <td className={cn(CELL, 'text-ink-2')}>{r.area}</td> : null}
                  {yearly ? <td className={cn(CELL, 'text-ink-2')}>{r.period}</td> : null}
                  <td className={cn(CELL, 'tabular-nums text-ink-2')}>{`${shortDate(r.dueDate)} ${r.dueDate.slice(0, 4)}`}</td>
                  <td className={cn(CELL, 'tabular-nums', r.filedOn ? 'text-ink-2' : r.status === 'overdue' ? 'text-danger' : 'text-ink-muted')}>
                    {r.filedOn ? `${shortDate(r.filedOn)} ${r.filedOn.slice(0, 4)}` : r.status === 'overdue' ? 'Not filed' : '—'}
                  </td>
                  <td className={cn(CELL, 'tabular-nums', r.days.tone === 'positive' ? 'text-[#138a3e]' : r.days.tone === 'danger' ? 'text-danger' : 'text-ink-muted')}>{r.days.text}</td>
                  <td className={cn(CELL, 'text-right')}>
                    <StatusPill status={r.status} />
                  </td>
                </tr>
              )),
            ];
          })}
        </tbody>
      </table>
      {section.laterRows ? (
        <p className="px-3 py-2 text-[11.5px] text-ink-muted">
          {section.laterRows} {section.noun} {section.laterRows === 1 ? 'filing is' : 'filings are'} for later periods. Nothing in them is due yet.
        </p>
      ) : null}
    </div>
  );
}

function Panel({
  section,
  dash,
  rowsShown,
  onRange,
}: {
  section: Section;
  dash: FilingDashboard;
  rowsShown: number;
  /** Set (or with null, clear) the panel's From / To range. Without it the banner has no picker. */
  onRange?: (range: PeriodRange | null) => void;
}) {
  const [view, setView] = useState<PanelView>('status');
  const [open, setOpen] = useState(false);
  const { unit, columns } = RANGE_UNIT[section.cadence];
  return (
    <section className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-surface-raised shadow-sm" aria-label={section.title}>
      <SbcBand
        title={section.title}
        icon={SECTION_ICON[section.cadence]}
        className="rounded-none [&_h3]:text-[14px]"
        right={
          onRange ? (
            <PeriodRangePicker
              title={section.title}
              unit={unit}
              options={section.options}
              range={section.range}
              columns={columns}
              onChange={onRange}
              onReset={section.ranged ? () => onRange(null) : undefined}
            />
          ) : undefined
        }
      />
      <div className="flex items-center justify-center gap-2 px-4 pt-3">
        <FilterSelect
          aria-label={`${section.title} view`}
          value={view}
          onChange={(e) => setView(e.target.value as PanelView)}
          options={PANEL_VIEWS.map((v) => ({ value: v.key, label: v.label }))}
        />
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex h-control-sm items-center gap-1.5 rounded-md border-1.5 border-line-strong bg-surface-raised px-2.5 text-[13px] font-medium text-ink shadow-control hover:bg-surface-sunken"
        >
          <Maximize2 size={13} strokeWidth={1.8} aria-hidden />
          Expand
        </button>
      </div>
      {view === 'status' ? (
        <>
          <div className="flex items-center gap-4 px-4 py-3">
            <StatusPie section={section} />
            <StatusLegend section={section} />
          </div>
          <h4 className={cn('px-3 pb-1.5 text-[13px] font-semibold', NAVY_TEXT)}>{section.latestLabel}</h4>
          <LatestTable section={section} rowsShown={rowsShown} />
          <p className="mt-auto px-3 py-2 text-[11.5px] text-ink-muted">{pieNote(section, dash.fyLabel)}</p>
        </>
      ) : null}
      {view === 'on-time' ? (
        <>
          <div className="px-4 py-3">
            <OnTimeColumns data={section.onTime} height={120} />
          </div>
          <OnTimeTable section={section} />
          <p className="mt-auto px-3 py-2 text-[11.5px] text-ink-muted">Filed {section.noun} filings by the month they were due, last 6 months.</p>
        </>
      ) : null}
      {view === 'area' ? (
        <div className="pt-3">
          <AreaView section={section} />
        </div>
      ) : null}
      <Modal
        open={open}
        onOpenChange={setOpen}
        size="xl"
        title={`${section.title} · ${section.rangeLabel}`}
        sub={<span>{`${section.total} ${section.total === 1 ? 'filing' : 'filings'} in ${section.scopeLabel}`}</span>}
      >
        {section.groups.length ? <FullTable section={section} oneClient={dash.oneClient} /> : <p className="text-[13px] text-ink-muted">No {section.noun} filings in {section.scopeLabel}</p>}
      </Modal>
    </section>
  );
}

function AttentionStrip({ dash }: { dash: FilingDashboard }) {
  const cols = [
    { kind: 'overdue' as const, title: 'Overdue', Icon: AlertTriangle, tone: 'text-danger', items: dash.attention.overdue },
    { kind: 'soon' as const, title: 'Due in 7 days', Icon: Clock, tone: 'text-[#c26a00]', items: dash.attention.dueIn7 },
    { kind: 'late' as const, title: 'Filed late this FY', Icon: Flag, tone: NAVY_TEXT, items: dash.attention.filedLate },
  ];
  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface-raised shadow-sm md:flex-row">
      <div className={cn('flex shrink-0 items-center gap-2.5 px-4 py-3 md:w-56', SBC.navy)}>
        <span className={cn('flex size-9 items-center justify-center rounded-lg', SBC.orange)} aria-hidden>
          <AlertTriangle size={18} />
        </span>
        <span className="text-[14px] font-semibold leading-tight">Needs attention</span>
      </div>
      <ul className="grid flex-1 divide-y divide-line-soft md:grid-flow-col md:auto-cols-fr md:divide-x md:divide-y-0">
        {cols.map((c) => (
          <li key={c.kind} className="flex gap-2.5 px-4 py-3">
            <c.Icon size={20} className={cn('mt-0.5 shrink-0', c.tone)} aria-hidden />
            <div className="min-w-0">
              <div className={cn('text-[13px] font-semibold', c.tone)}>
                {c.title} · {c.items.length}
              </div>
              {c.items.length === 0 ? <p className="text-[12px] text-ink-muted">None</p> : null}
              {c.items.slice(0, 3).map((it) => (
                <p key={it.key} className="truncate text-[12px] leading-snug text-ink-2" title={attentionLine(it, c.kind, dash.oneClient)}>
                  {attentionLine(it, c.kind, dash.oneClient)}
                </p>
              ))}
              {c.items.length > 3 ? <p className="text-[12px] text-ink-muted">+{c.items.length - 3} more</p> : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The whole Dashboard tab: KPI tiles, the three panels, and the Needs attention strip. Each panel's
 * banner has From / To buttons when `onRangesChange` is given; the Export PDF uses the same ranges.
 */
export function FilingsDashboard({
  rows,
  fyLabel,
  today,
  loading,
  ranges,
  onRangesChange,
  otherYears,
}: {
  rows: readonly ReportRow[];
  fyLabel: string;
  today: string;
  loading?: boolean;
  ranges?: DashRanges;
  onRangesChange?: (ranges: DashRanges) => void;
  /** Annual filings of earlier years, loaded for an Annual range that spans years. */
  otherYears?: readonly YearRows[];
}) {
  const dash = useMemo(() => buildFilingDashboard(rows, fyLabel, today, { ranges, otherYears }), [rows, fyLabel, today, ranges, otherYears]);
  const setRange = (c: Cadence) =>
    onRangesChange
      ? (range: PeriodRange | null) => {
          const next = { ...ranges };
          if (range) next[c] = range;
          else delete next[c];
          onRangesChange(next);
        }
      : undefined;
  const rowsShown = Math.max(1, ...SECTION_ORDER.map((c) => dash.sections[c].latest.length));
  if (loading) return <div className="h-[520px] animate-pulse rounded-xl bg-surface-sunken" aria-label="Loading the dashboard" />;
  return (
    <div className="grid gap-4">
      <KpiTiles dash={dash} />
      <div className="grid gap-4 lg:grid-cols-3">
        {SECTION_ORDER.map((c) => (
          <Panel key={c} section={dash.sections[c]} dash={dash} rowsShown={rowsShown} onRange={setRange(c)} />
        ))}
      </div>
      <AttentionStrip dash={dash} />
    </div>
  );
}
