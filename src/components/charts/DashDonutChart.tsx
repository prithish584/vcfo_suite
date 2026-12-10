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
 * left out of the ring keep their amount, since they have no share to show. `legendValue` replaces the
 * share column with another figure, such as each part's own margin on a donut of margins, where a
 * share of the slices' total would mean nothing.
 *
 * `ringLabel` (the MIS dashboard and Expand page, owner, 3 Dec 2026) writes a figure on the ring,
 * only on parts of at least `minRingShare` of the ring (5% by default), so small slices never pile
 * their labels on top of each other; their exact figure stays in the legend, which lists every part.
 */

export function DashDonutChart({
  items,
  valueFormatter = (v) => String(v),
  centre,
  size = 120,
  hideValues = false,
  legendValue = (_value, share) => `${Math.round(share * 100)}%`,
  ringLabel,
  minRingShare = 0.05,
  className,
}: {
  items: DonutItem[];
  valueFormatter?: (v: number) => string;
  centre?: ReactNode;
  size?: number;
  hideValues?: boolean;
  /** The legend's figure beside each label; by default the part's share of the ring, rounded to a whole per cent. */
  legendValue?: (value: number, share: number) => string;
  /** A figure on the ring for each part of at least `minRingShare`; left out, the ring has no labels. A labelled ring is drawn thicker (22% of its size) so the figure sits inside its slice. */
  ringLabel?: (value: number, share: number) => string;
  minRingShare?: number;
  className?: string;
}) {
  const { parts, left, total } = donutParts(items);
  return (
    <div className={cn('flex flex-wrap items-center gap-4', className)}>
      <DonutRing size={size} thickness={ringLabel ? Math.round(size * 0.22) : Math.round((size * 12) / 84)} parts={parts.map((p) => ({ value: p.value, stroke: p.color, label: p.label, textColor: p.textColor, text: ringLabel && p.share >= minRingShare ? ringLabel(p.value, p.share) : undefined }))}>
        {centre ?? <b className="text-[15px] font-semibold tabular-nums text-ink">{valueFormatter(total)}</b>}
      </DonutRing>
      <ul className="flex min-w-[12rem] flex-1 flex-col gap-1.5">
        {parts.map((p) => (
          <li key={p.label} className={cn('flex min-w-0 gap-2 text-[13px] text-ink-2', p.note ? 'items-start' : 'items-center')} title={p.title}>
            <i className={cn('inline-block h-2 w-2 shrink-0 rounded-[2px]', p.note && 'mt-[5px]')} style={{ backgroundColor: p.color }} aria-hidden />
            {p.note ? (
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-medium text-ink" title={p.title ? undefined : p.label}>
                  {p.label}
                </span>
                <span className="truncate text-[11.5px] text-ink-muted">{p.note}</span>
              </span>
            ) : (
              <span className="min-w-0 truncate" title={p.label}>
                {p.label}
              </span>
            )}
            <span className="ml-auto pl-3 tabular-nums text-ink-muted">{legendValue(p.value, p.share)}</span>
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
