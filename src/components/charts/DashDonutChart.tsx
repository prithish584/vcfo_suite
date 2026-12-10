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
 * only where it fits inside its part (owner, 10 Dec 2026; `ringTextFits`) and the part is at least
 * `minRingShare` of the ring (no floor by default), so small slices never pile their labels on top of
 * each other; their exact figure stays in the legend, which lists every part.
 *
 * An item with `onClick` (the MIS donut pop-up, owner, 10 Dec 2026) opens its details from its slice
 * and from its legend row, which is then a button, so the keyboard reaches it too.
 */

export function DashDonutChart({
  items,
  valueFormatter = (v) => String(v),
  centre,
  size = 120,
  hideValues = false,
  legendValue = (_value, share) => `${Math.round(share * 100)}%`,
  ringLabel,
  minRingShare = 0,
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
      <DonutRing size={size} thickness={ringLabel ? Math.round(size * 0.22) : Math.round((size * 12) / 84)} parts={parts.map((p) => ({ value: p.value, stroke: p.color, label: p.label, textColor: p.textColor, text: ringLabel && p.share >= minRingShare ? ringLabel(p.value, p.share) : undefined, onClick: p.onClick }))}>
        {centre ?? <b className="text-[15px] font-semibold tabular-nums text-ink">{valueFormatter(total)}</b>}
      </DonutRing>
      <ul className="flex min-w-[12rem] flex-1 flex-col gap-1.5">
        {parts.map((p) => (
          <LegendRow key={p.label} item={p} className={cn('text-ink-2', p.note ? 'items-start' : 'items-center')}>
            <i className={cn('inline-block h-2 w-2 shrink-0 rounded-[2px]', p.note && 'mt-[5px]')} style={{ backgroundColor: p.color }} aria-hidden />
            <LegendName item={p} />
            <span className="ml-auto pl-3 tabular-nums text-ink-muted">{legendValue(p.value, p.share)}</span>
            {hideValues ? null : <b className="w-24 text-right font-medium tabular-nums text-ink">{valueFormatter(p.value)}</b>}
            {p.onClick ? <Chevron top={Boolean(p.note)} /> : null}
          </LegendRow>
        ))}
        {left.map((p) => (
          <LegendRow key={p.label} item={p} className={cn('text-ink-muted', p.note ? 'items-start' : 'items-center')}>
            <i className={cn('inline-block h-2 w-2 shrink-0 rounded-[2px]', p.note && 'mt-[5px]', p.color ? null : 'bg-line-strong')} style={p.color ? { backgroundColor: p.color } : undefined} aria-hidden />
            <LegendName item={p} />
            <b className={cn('ml-auto w-28 shrink-0 text-right font-medium tabular-nums', p.onClick && 'text-danger')}>{valueFormatter(p.value)}</b>
            {p.onClick ? <Chevron top={Boolean(p.note)} /> : null}
          </LegendRow>
        ))}
      </ul>
    </div>
  );
}

/** A legend row: a plain line, or a button that opens the part's details when it has `onClick`. */
function LegendRow({ item, className, children }: { item: DonutItem; className?: string; children: ReactNode }) {
  const base = 'flex min-w-0 gap-2 text-[13px]';
  if (!item.onClick) {
    return (
      <li className={cn(base, className)} title={item.title}>
        {children}
      </li>
    );
  }
  return (
    <li>
      <button
        type="button"
        onClick={item.onClick}
        title={item.title ?? `${item.label}: see the details`}
        className={cn(base, '-mx-1.5 w-[calc(100%+0.75rem)] rounded-md px-1.5 py-0.5 text-left hover:bg-surface-sunken focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand', className)}
      >
        {children}
      </button>
    </li>
  );
}

/** The part's name and, under it, its note (for a group: "See 11 clients"). */
function LegendName({ item }: { item: DonutItem }) {
  if (!item.note) {
    return (
      <span className="min-w-0 truncate" title={item.title ? undefined : item.label}>
        {item.label}
      </span>
    );
  }
  return (
    <span className="flex min-w-0 flex-col">
      <span className="truncate font-medium text-ink" title={item.title ? undefined : item.label}>
        {item.label}
      </span>
      <span className={cn('truncate text-[11.5px]', item.onClick ? 'font-medium text-brand-text' : 'text-ink-muted')}>{item.note}</span>
    </span>
  );
}

/** The › that says a row opens; on a two-line row it sits on the first line, beside the figure. */
function Chevron({ top }: { top: boolean }) {
  return (
    <span className={cn('shrink-0 text-[14px] leading-none text-ink-muted', top ? 'mt-[3px] self-start' : 'self-center')} aria-hidden>
      ›
    </span>
  );
}
