'use client';

import { CHART_DATA, DashDonutChart, DashProfitLine } from '@/components/charts';
import type { ViewChart } from '@/lib/mis/section-views';
import { VIEW_OPTIONS, type MisSectionKey, type MisViews } from '@/lib/mis/views';
import { INPUT } from '../ui';
import { exact, pct } from '../format';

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
export function SectionChart({ chart, large = false }: { chart: ViewChart; large?: boolean }) {
  if (chart.kind === 'line') return <DashProfitLine compact={!large} steps={chart.steps} valueFormatter={exact} />;
  if (chart.kind === 'pair') return <PairBars chart={chart} />;
  if (!chart.items.length) return <p className="py-8 text-center text-[13px] text-ink-muted">Nothing to draw this month.</p>;
  if (chart.kind === 'donut') {
    return (
      <DashDonutChart
        items={chart.items.map((i) => ({ label: i.label, value: i.value }))}
        valueFormatter={exact}
        size={large ? 200 : 132}
        centre={
          <span className="flex flex-col items-center px-2 text-center">
            <span className="text-[10px] font-semibold uppercase tracking-[0.05em] text-ink-muted">{chart.centreLabel}</span>
            <b className="text-[12px] font-semibold tabular-nums text-ink">{exact(chart.centre)}</b>
          </span>
        }
      />
    );
  }
  const fmt = chart.format === 'pct' ? (v: number) => pct(v, 2) : exact;
  const top = Math.max(...chart.items.map((i) => Math.abs(i.value)), chart.format === 'pct' ? 0.0001 : 1);
  return (
    <ul className="flex flex-col gap-2 py-1" aria-label="Bar graph">
      {chart.items.map((i, n) => (
        <li key={i.label} className={`grid ${large ? 'grid-cols-[minmax(0,14rem)_minmax(0,1fr)]' : 'grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)]'} items-center gap-x-3 text-[12.5px]`}>
          <span className="truncate text-ink-2" title={i.label}>
            {i.label}
          </span>
          <span className="flex min-w-0 items-center gap-2">
            <i
              className="block h-3.5 shrink-0 rounded-r-[3px]"
              style={{ width: `${Math.max(2, (Math.abs(i.value) / top) * 62)}%`, backgroundColor: i.value < 0 ? 'oklch(var(--danger))' : CHART_DATA[n % CHART_DATA.length] }}
              aria-hidden
            />
            <b className={`shrink-0 font-mono text-[12px] font-semibold tabular-nums ${i.value < 0 ? 'text-danger' : 'text-ink'}`}>{fmt(i.value)}</b>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** This month against the YTD monthly average, two bars per measure. */
function PairBars({ chart }: { chart: Extract<ViewChart, { kind: 'pair' }> }) {
  const top = Math.max(...chart.items.flatMap((i) => [Math.abs(i.a), Math.abs(i.b)]), 1);
  const bar = (v: number, colour: string) => (
    <span className="flex min-w-0 items-center gap-2">
      <i className="block h-3 shrink-0 rounded-r-[3px]" style={{ width: `${Math.max(2, (Math.abs(v) / top) * 60)}%`, backgroundColor: v < 0 ? 'oklch(var(--danger))' : colour }} aria-hidden />
      <b className={`shrink-0 font-mono text-[11.5px] font-semibold tabular-nums ${v < 0 ? 'text-danger' : 'text-ink'}`}>{exact(v)}</b>
    </span>
  );
  return (
    <div className="flex flex-col gap-3 py-1">
      <ul className="flex flex-col gap-3" aria-label="Paired bar graph">
        {chart.items.map((i) => (
          <li key={i.label} className="grid grid-cols-[minmax(0,5rem)_minmax(0,1fr)] items-center gap-x-3 text-[12.5px]">
            <span className="text-ink-2">{i.label}</span>
            <span className="flex flex-col gap-1">
              {bar(i.a, CHART_DATA[2])}
              {bar(i.b, 'oklch(var(--ink-muted) / 0.45)')}
            </span>
          </li>
        ))}
      </ul>
      <p className="flex flex-wrap items-center gap-3 text-[11.5px] text-ink-muted">
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-2 w-2 rounded-[2px]" style={{ backgroundColor: CHART_DATA[2] }} aria-hidden />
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

/** The section's "Chart view" menu: the section's four views. */
export function ViewSelect<K extends MisSectionKey>({ section, value, onChange, label }: { section: K; value: MisViews[K]; onChange: (view: MisViews[K]) => void; label: string }) {
  return (
    <label className="flex items-center gap-2 text-[12.5px] font-medium text-ink-2">
      Chart view
      <select
        aria-label={`Chart view for ${label}`}
        className={INPUT.replace('w-full', 'w-48').replace('h-control-md', 'h-control-sm').replace('text-[14px]', 'text-[13px]')}
        value={value}
        onChange={(e) => onChange(e.target.value as MisViews[K])}
      >
        {(VIEW_OPTIONS[section] as Array<{ key: MisViews[K]; label: string }>).map((o) => (
          <option key={o.key} value={o.key}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
