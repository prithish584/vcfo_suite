'use client';

import { useState, type ReactNode } from 'react';
import { CHART_DATA, DashDonutChart, DashProfitLine } from '@/components/charts';
import type { ViewChart } from '@/lib/mis/section-views';
import { BAND_ORDER, BAND_TEXT, bandHex, bandRuleText, type BandRule } from '@/lib/mis/bands';
import type { ChartItem } from '@/lib/mis/sections';
import { CHART_KIND_LABELS, visibleViewOptions, type MisChartKind, type MisSectionKey, type MisViews } from '@/lib/mis/views';
import { INPUT } from '../ui';
import { exact, pct } from '../format';
import { SliceDialog, type PickedSlice } from './SliceDialog';
import type { ChartDetails } from './slice-details';

/**
 * One section's chart, as the chosen view draws it (src/lib/mis/section-views.ts): a donut, ranked
 * bars, the crypto line from revenue to PAT, or paired bars (this month against the YTD monthly
 * average). Every figure is exact (owner, 1 Dec 2026). Items keep the order the table uses, so a
 * client or line has the same colour in the chart and in every view of the section.
 *
 * The bars are a ranked list with each exact amount printed beside its bar, not the recharts
 * `DashBarChart`: in a third of the screen its axis labels drop out and a figure is only readable
 * on hover, while the owner asked to see the exact number everywhere.
 */
/**
 * The MIS chart palette in the seniors' reference order: green, blue, purple, pink, then amber and
 * lime. A chart item's `tone` picks its slot; without one its position does.
 */
const MIS_SLOTS = [0, 2, 1, 3, 4, 5];
const misColour = (tone: number) => CHART_DATA[MIS_SLOTS[tone % MIS_SLOTS.length]];
/** An item's colour: its band's when it has one (Client and Service line sections), else its palette slot. */
const itemColour = (i: ChartItem, n: number) => (i.band ? bandHex(i.band) : misColour(i.tone ?? n));
/** A slice's share of the ring to one decimal: "49.9%". */
const share1 = (_value: number, share: number) => `${(share * 100).toFixed(1)}%`;

/**
 * `compact` (the dashboard): the donut legend shows label and share only, so names are not cut short; the table has the amounts.
 * `bare` (the branded trial look, demo books): the donut's centre shows the amount only, without its caption.
 * `details` (owner, 10 Dec 2026; `detailsOf`): a donut's slices and legend rows open a pop-up with the section table's rows for that slice.
 */
export function SectionChart({ chart, bands, large = false, compact = false, money = exact, bare = false, details }: { chart: ViewChart; bands?: BandRule; large?: boolean; compact?: boolean; money?: (n: number) => string; bare?: boolean; details?: ChartDetails }) {
  const drawn = <SectionChartBody chart={chart} bands={bands} large={large} compact={compact} money={money} bare={bare} details={details} />;
  // The band key sits under bars only: donuts carry no band colours (owner, 10 Dec 2026).
  if (!bands || chart.kind !== 'bar') return drawn;
  return (
    <div className="flex flex-col gap-2">
      {drawn}
      <BandKey bands={bands} dashed={chart.format === 'pct' && bands.average > 0} />
    </div>
  );
}

/** The line under a banded chart: the three colours and how this month's bands were set. */
export function BandKey({ bands, dashed = false }: { bands: BandRule; dashed?: boolean }) {
  return (
    <p className="flex items-start gap-2 text-[11px] leading-snug text-ink-muted">
      <span className="mt-[3px] flex shrink-0 gap-0.5" aria-hidden>
        {BAND_ORDER.map((b) => (
          <i key={b} className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: bandHex(b) }} />
        ))}
      </span>
      <span>
        {bandRuleText(bands)}
        {dashed ? ' · The dashed line is the average.' : ''}
      </span>
    </p>
  );
}

function SectionChartBody({ chart, bands, large, compact, money, bare, details }: { chart: ViewChart; bands?: BandRule; large: boolean; compact: boolean; money: (n: number) => string; bare: boolean; details?: ChartDetails }) {
  if (chart.kind === 'line') {
    const fmt = chart.format === 'pct' ? (v: number) => pct(v, 2) : money;
    return chart.plain ? (
      <DashProfitLine compact={!large} header={false} legend="change" steps={chart.steps} valueFormatter={fmt} />
    ) : (
      <DashProfitLine compact={!large} steps={chart.steps} valueFormatter={fmt} />
    );
  }
  if (chart.kind === 'pair') return <PairBars chart={chart} money={money} />;
  if (!chart.items.length) return <p className="py-8 text-center text-[13px] text-ink-muted">Nothing to draw this month.</p>;
  if (chart.kind === 'donut') return <SectionDonut chart={chart} large={large} compact={compact} money={money} bare={bare} details={details} />;
  const fmt = chart.format === 'pct' ? (v: number) => pct(v, 2) : money;
  // Banded bars with a loss draw it to the left of a zero line, so a loss never looks like a long bar
  // of profit. Other bars keep one direction, sized by their amount.
  const signed = Boolean(bands) && chart.items.some((i) => i.value < 0);
  const hi = Math.max(...chart.items.map((i) => (signed ? Math.max(0, i.value) : Math.abs(i.value))), chart.format === 'pct' ? 0.0001 : 1);
  const lo = signed ? Math.max(...chart.items.map((i) => Math.max(0, -i.value))) : 0;
  const span = (v: number) => (Math.abs(v) / (hi + lo)) * 62;
  const zero = span(lo);
  // Margin bars with bands carry a dashed line at the group's average margin, the line between Good and Average.
  const average = bands && chart.format === 'pct' && bands.average > 0 && bands.average <= hi ? zero + span(bands.average) : null;
  return (
    <ul className="flex flex-col gap-2 py-1" aria-label="Bar graph">
      {chart.items.map((i, n) => (
        <li key={i.label} className={`grid ${large ? 'grid-cols-[minmax(0,14rem)_minmax(0,1fr)]' : 'grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)]'} items-center gap-x-3 text-[12.5px]`}>
          <span className="truncate text-ink-2" title={i.members?.length ? `${i.label}: ${i.members.join(', ')}` : i.label}>
            {i.label}
          </span>
          <span className="relative flex min-w-0 items-center gap-2">
            <i
              className={`block h-3.5 shrink-0 ${signed && i.value < 0 ? 'rounded-l-[3px]' : 'rounded-r-[3px]'}`}
              style={{
                width: `${Math.max(signed ? 0.5 : 2, span(i.value))}%`,
                marginLeft: signed ? `${i.value < 0 ? zero - span(i.value) : zero}%` : undefined,
                backgroundColor: i.band ? bandHex(i.band) : i.value < 0 ? 'oklch(var(--danger))' : misColour(i.tone ?? n),
              }}
              aria-hidden
            />
            {signed ? <i className="pointer-events-none absolute -bottom-1 -top-1 border-l border-ink-muted" style={{ left: `${zero}%` }} aria-hidden /> : null}
            {average !== null ? <i className="pointer-events-none absolute -bottom-1 -top-1 border-l-[1.5px] border-ink-muted/70" style={{ left: `${average}%` }} aria-hidden /> : null}
            <b className={`shrink-0 font-mono text-[12px] font-semibold tabular-nums ${i.value < 0 ? 'text-danger' : 'text-ink'}`}>{fmt(i.value)}</b>
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * A section's donut. The ring carries a figure only where it fits its slice (`ringTextFits`); the
 * legend keeps every slice with its exact share (or margin), to one decimal as on the ring.
 *
 * With `details` (owner, 10 Dec 2026) the legend stays short and the rest is one click away: every
 * slice and legend row opens `SliceDialog`; "Others (11)" shows "See 11 clients" in place of its names
 * (a margin range, already counted in its label, shows only its ›); and two or more items below zero (loss-making clients, left off
 * the ring) are one red "Loss-making (17)" row with their total, not a long list.
 */
function SectionDonut({ chart, large, compact, money, bare, details }: { chart: Extract<ViewChart, { kind: 'donut' }>; large: boolean; compact: boolean; money: (n: number) => string; bare: boolean; details?: ChartDetails }) {
  const [picked, setPicked] = useState<PickedSlice | null>(null);
  // A margin donut (`format: 'pct'`): the slices are sized by margin, but the legend shows each
  // item's own margin and the centre the firm's, since a share of the margins' total means nothing.
  const margins = chart.format === 'pct';
  // A donut of counts (a Profitability % view drawn as margin ranges) shows whole numbers.
  const formatOf = (f: 'money' | 'pct' | 'count' | undefined) => (f === 'pct' ? (v: number) => pct(v, 2) : f === 'count' ? (v: number) => String(Math.round(v)) : money);
  const fmt = formatOf(chart.format);
  // The centre may be written another way, e.g. the firm's margin in the middle of a donut of margin ranges.
  const centreFmt = formatOf(chart.centreFormat ?? chart.format);
  const noun = details?.noun ?? ['item', 'items'];
  const ring = chart.items.filter((i) => i.value > 0);
  const total = ring.reduce((t, i) => t + i.value, 0);
  const below = chart.items.filter((i) => i.value <= 0);
  const count = (n: number) => `${n} ${n === 1 ? noun[0] : noun[1]}`;
  const pick = (i: ChartItem, title = i.label): PickedSlice => {
    const share = i.value > 0 && total ? `${((i.value / total) * 100).toFixed(1)}% of the ring` : 'Not on the ring';
    // A range's title already holds its count ("40% – 50% · 6 clients"), so its only chip is the share.
    const figure = chart.format === 'count' ? null : margins ? `Margin ${pct(i.value, 2)}` : fmt(i.value);
    const group = Boolean(i.members?.length);
    return { title, names: group ? i.members! : [i.label], group, chips: [{ text: share }, ...(figure ? [{ text: figure, danger: i.value < 0 }] : [])] };
  };
  const item = (i: ChartItem, n: number) => ({
    label: i.label,
    value: i.value,
    color: itemColour(i, n),
    // A group's names wait in the pop-up; the legend only says how many there are.
    // A range's label already holds its count, so it needs no second line; its › says it opens.
    note: details && i.members?.length ? (i.label.includes(' · ') ? undefined : `See ${count(i.members.length)}`) : i.note,
    title: details ? undefined : i.members?.length ? `${i.label}: ${i.members.join(', ')}` : undefined,
    textColor: i.band ? `#${BAND_TEXT[i.band]}` : undefined,
    onClick: details ? () => setPicked(pick(i)) : undefined,
  });
  const losses = details && below.length > 1 ? below : [];
  const lossItem: ChartItem | null = losses.length ? { label: `Loss-making (${losses.length})`, value: losses.reduce((t, i) => t + i.value, 0), members: losses.map((i) => i.label) } : null;
  const items = [
    ...ring.map(item),
    ...(lossItem
      ? [{ label: lossItem.label, value: lossItem.value, color: 'oklch(var(--danger))', note: `See ${count(losses.length)}`, onClick: () => setPicked(pick(lossItem, `Loss-making ${noun[1]} (${losses.length})`)) }]
      : // A loss is listed under the ring in grey, as before, not in a slice colour.
        below.map((i, n) => ({ ...item(i, ring.length + n), color: undefined }))),
  ];
  return (
    <>
      <DashDonutChart
        items={items}
        valueFormatter={fmt}
        hideValues={compact || margins}
        legendValue={margins ? (v) => pct(v, 2) : share1}
        // A donut of margin ranges writes each range's count on the ring; the legend keeps its share.
        ringLabel={margins ? (v) => pct(v, 1) : chart.format === 'count' ? (v) => String(Math.round(v)) : share1}
        size={large ? 220 : 152}
        centre={
          <span className="flex flex-col items-center px-2 text-center">
            {bare ? null : <span className="text-[10px] font-semibold uppercase tracking-[0.05em] text-ink-muted">{chart.centreLabel}</span>}
            <b className="text-[12px] font-semibold tabular-nums text-ink">{centreFmt(chart.centre)}</b>
          </span>
        }
      />
      {details ? <SliceDialog picked={picked} table={details.table} eyebrow={details.eyebrow} onClose={() => setPicked(null)} /> : null}
    </>
  );
}

/** This month against the YTD monthly average, two bars per measure. */
function PairBars({ chart, money }: { chart: Extract<ViewChart, { kind: 'pair' }>; money: (n: number) => string }) {
  const top = Math.max(...chart.items.flatMap((i) => [Math.abs(i.a), Math.abs(i.b)]), 1);
  const bar = (v: number, colour: string) => (
    <span className="flex min-w-0 items-center gap-2">
      <i
        className="block h-3 shrink-0 rounded-r-[3px]"
        style={{
          width: `${Math.max(2, (Math.abs(v) / top) * 60)}%`,
          backgroundColor: v < 0 ? 'oklch(var(--danger))' : colour,
        }}
        aria-hidden
      />
      <b className={`shrink-0 font-mono text-[11.5px] font-semibold tabular-nums ${v < 0 ? 'text-danger' : 'text-ink'}`}>{money(v)}</b>
    </span>
  );
  return (
    <div className="flex flex-col gap-3 py-1">
      <ul className="flex flex-col gap-3" aria-label="Paired bar graph">
        {chart.items.map((i) => (
          <li key={i.label} className="grid grid-cols-[minmax(0,5rem)_minmax(0,1fr)] items-center gap-x-3 text-[12.5px]">
            <span className="text-ink-2">{i.label}</span>
            <span className="flex flex-col gap-1">
              {bar(i.a, misColour(1))}
              {bar(i.b, 'oklch(var(--ink-muted) / 0.45)')}
            </span>
          </li>
        ))}
      </ul>
      <p className="flex flex-wrap items-center gap-3 text-[11.5px] text-ink-muted">
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-2 w-2 rounded-[2px]" style={{ backgroundColor: misColour(1) }} aria-hidden />
          {chart.aLabel}
        </span>
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-2 w-2 rounded-[2px]" style={{ backgroundColor: 'oklch(var(--ink-muted) / 0.45)' }} aria-hidden />
          {chart.bLabel}
        </span>
      </p>
    </div>
  );
}

/**
 * The menu's look. The full form has its label beside the box ("Chart view [ … ]"). `compact` (the
 * dashboard's section heads, owner, 3 Dec 2026: view, type and Expand on one row in a third of a
 * 1440px screen) puts a small label inside the box as a prefix ("VIEW P&L Composition ▾"); the
 * select keeps its full name for screen readers.
 */
function MenuBox({ label, short, compact, children }: { label: string; short: string; compact?: boolean; children: ReactNode }) {
  if (!compact)
    return (
      <label className="flex items-center gap-2 text-[12.5px] font-medium text-ink-2">
        {label}
        {children}
      </label>
    );
  return (
    <label className="flex h-control-sm min-w-0 items-center rounded-md border-1.5 border-line-strong bg-surface-raised pl-2 focus-within:border-brand" title={label}>
      <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.05em] text-ink-muted">{short}</span>
      {children}
    </label>
  );
}

const FULL_SELECT = (width: string) => INPUT.replace('w-full', width).replace('h-control-md', 'h-control-sm').replace('text-[14px]', 'text-[13px]');
/** The select inside a compact box: no border of its own, as wide as its longest option. */
const COMPACT_SELECT = 'h-full min-w-0 max-w-full cursor-pointer rounded-md border-0 bg-transparent pl-1.5 pr-1 text-[12.5px] font-medium text-ink outline-none disabled:cursor-default disabled:opacity-100';

/** The section's "Chart view" menu: the section's views, less any hidden one. */
export function ViewSelect<K extends MisSectionKey>({ section, value, onChange, label, compact, options }: { section: K; value: MisViews[K]; onChange: (view: MisViews[K]) => void; label: string; compact?: boolean; options?: Array<{ key: string; label: string }> }) {
  return (
    <MenuBox label="Chart view" short="View" compact={compact}>
      <select aria-label={`Chart view for ${label}`} className={compact ? COMPACT_SELECT : FULL_SELECT('w-48')} value={value} onChange={(e) => onChange(e.target.value as MisViews[K])}>
        {((options ?? visibleViewOptions(section)) as Array<{ key: MisViews[K]; label: string }>).map((o) => (
          <option key={o.key} value={o.key}>
            {o.label}
          </option>
        ))}
      </select>
    </MenuBox>
  );
}

/** The section's "Chart type" menu: the types that suit the current view (one type: shown, not a menu). */
export function ChartTypeSelect({ kinds, value, onChange, label, compact }: { kinds: MisChartKind[]; value: MisChartKind; onChange: (kind: MisChartKind) => void; label: string; compact?: boolean }) {
  return (
    <MenuBox label="Chart type" short="Type" compact={compact}>
      <select
        aria-label={`Chart type for ${label}`}
        className={compact ? COMPACT_SELECT : FULL_SELECT('w-24')}
        value={value}
        disabled={kinds.length < 2}
        title={kinds.length < 2 ? 'Only this chart type suits this view' : undefined}
        onChange={(e) => onChange(e.target.value as MisChartKind)}
      >
        {kinds.map((k) => (
          <option key={k} value={k}>
            {CHART_KIND_LABELS[k]}
          </option>
        ))}
      </select>
    </MenuBox>
  );
}
