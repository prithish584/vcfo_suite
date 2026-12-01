'use client';

import { CHART_DATA, DashDonutChart, DashProfitLine } from '@/components/charts';
import type { ChartItem, ProfitStep } from '@/lib/mis/sections';
import { CHART_KINDS, type MisChartKind } from '@/lib/mis/views';
import { INPUT } from '../ui';
import { exact } from '../format';

/**
 * One section's chart in the kind the viewer chose (src/lib/mis/views.ts): a bar graph, a donut
 * chart or the crypto line. `steps` draws the organisation's crypto line from revenue down to PAT;
 * without it the items are drawn as plain figures, each segment green where the next is higher and
 * red where it is lower. Every figure is exact (owner, 1 Dec 2026).
 *
 * The bar graph is a ranked list of bars with each exact amount printed beside its bar, not the
 * recharts `DashBarChart`: in a third of the screen its axis labels drop out and a figure is only
 * readable on hover, while the owner asked to see the exact number everywhere. A crypto line needs
 * two figures or more; with one it is drawn as a bar.
 */
export function SectionChart({ kind, items, steps, centre }: { kind: MisChartKind; items: ChartItem[]; steps?: ProfitStep[]; centre?: string }) {
  if (!items.length) return <p className="py-8 text-center text-[13px] text-ink-muted">Nothing to draw this month.</p>;
  if (kind === 'donut') {
    return <DashDonutChart items={items.map((i) => ({ label: i.label, value: i.value }))} valueFormatter={exact} size={132} centre={centre ? <b className="px-2 text-center text-[12px] font-semibold tabular-nums text-ink">{centre}</b> : undefined} />;
  }
  if (kind === 'line' && (steps || items.length > 1)) {
    return steps ? (
      <DashProfitLine compact steps={steps} valueFormatter={exact} />
    ) : (
      <DashProfitLine compact header={false} legend="change" steps={items.map((i) => ({ label: i.label, value: i.value, kind: 'total' as const }))} valueFormatter={exact} />
    );
  }
  const top = Math.max(...items.map((i) => Math.abs(i.value)), 1);
  return (
    <ul className="flex flex-col gap-2 py-1" aria-label="Bar graph">
      {items.map((i, n) => (
        <li key={i.label} className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5 text-[12.5px]">
          <span className="truncate text-ink-2" title={i.label}>
            {i.label}
          </span>
          <span className="flex min-w-0 items-center gap-2">
            <i
              className="block h-3.5 shrink-0 rounded-r-[3px]"
              style={{ width: `${Math.max(2, (Math.abs(i.value) / top) * 62)}%`, backgroundColor: i.value < 0 ? 'oklch(var(--danger))' : CHART_DATA[n % CHART_DATA.length] }}
              aria-hidden
            />
            <b className={`shrink-0 font-mono text-[12px] font-semibold tabular-nums ${i.value < 0 ? 'text-danger' : 'text-ink'}`}>{exact(i.value)}</b>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The section's "View as" menu. */
export function ViewAs({ value, onChange, section }: { value: MisChartKind; onChange: (kind: MisChartKind) => void; section: string }) {
  return (
    <label className="flex items-center gap-2 text-[12.5px] font-medium text-ink-2">
      View as
      <select aria-label={`View ${section} as`} className={INPUT.replace('w-full', 'w-36').replace('h-control-md', 'h-control-sm').replace('text-[14px]', 'text-[13px]')} value={value} onChange={(e) => onChange(e.target.value as MisChartKind)}>
        {CHART_KINDS.map((c) => (
          <option key={c.kind} value={c.kind}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  );
}
