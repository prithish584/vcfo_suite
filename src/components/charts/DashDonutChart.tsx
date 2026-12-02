'use client';

import type { ReactNode } from 'react';
import { DonutRing } from '@/components/dash/charts';
import { donutParts, type DonutItem } from '@/components/charts/chart-math';
import { cn } from '@/lib/utils';

/**
 * A donut of amounts (revenue by service line, staff cost by customer) with its legend: the ring
 * from `DonutRing`, the six `data-*` colours in order, and each part's value and share in the
 * legend. Parts at or below zero are left out of the ring and listed under it, so a loss-making
 * line never bends the picture. `hideValues` leaves the amounts out of the legend (label and share
 * only) where a table beside the chart already carries them, so long labels are not cut short. Parts
 * left out of the ring keep their amount, since they have no share to show.
 */

export function DashDonutChart({
  items,
  valueFormatter = (v) => String(v),
  centre,
  size = 120,
  hideValues = false,
  className,
}: {
  items: DonutItem[];
  valueFormatter?: (v: number) => string;
  centre?: ReactNode;
  size?: number;
  hideValues?: boolean;
  className?: string;
}) {
  const { parts, left, total } = donutParts(items);
  return (
    <div className={cn('flex flex-wrap items-center gap-4', className)}>
      <DonutRing size={size} thickness={Math.round((size * 12) / 84)} parts={parts.map((p) => ({ value: p.value, stroke: p.color, label: p.label }))}>
        {centre ?? <b className="text-[15px] font-semibold tabular-nums text-ink">{valueFormatter(total)}</b>}
      </DonutRing>
      <ul className="flex min-w-[12rem] flex-1 flex-col gap-1.5">
        {parts.map((p) => (
          <li key={p.label} className="flex min-w-0 items-center gap-2 text-[13px] text-ink-2">
            <i className="inline-block h-2 w-2 shrink-0 rounded-[2px]" style={{ backgroundColor: p.color }} aria-hidden />
            <span className="min-w-0 truncate" title={p.label}>
              {p.label}
            </span>
            <span className="ml-auto pl-3 tabular-nums text-ink-muted">{Math.round(p.share * 100)}%</span>
            {hideValues ? null : <b className="w-24 text-right font-medium tabular-nums text-ink">{valueFormatter(p.value)}</b>}
          </li>
        ))}
        {left.map((p) => (
          <li key={p.label} className="flex min-w-0 items-center gap-2 text-[13px] text-ink-muted">
            <i className="inline-block h-2 w-2 shrink-0 rounded-[2px] bg-line-strong" aria-hidden />
            <span className="min-w-0 truncate" title={p.label}>
              {p.label}
            </span>
            <b className="ml-auto w-24 text-right font-medium tabular-nums">{valueFormatter(p.value)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}
