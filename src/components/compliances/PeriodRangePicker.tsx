'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PopoverCard } from '@/components/ui/popover';
import type { PeriodOption, PeriodRange } from '@/lib/compliance/filing-report/filing-dashboard';
import { cn } from '@/lib/utils';

type End = 'from' | 'to';
const END_WORD: Record<End, string> = { from: 'From', to: 'To' };

/**
 * The From / To buttons on a Filings dashboard panel's navy banner (owner, 14 Dec 2026). Each button
 * opens a grid of months, quarters or financial years. Periods with nothing due yet cannot be
 * picked, and To cannot be before From. Picking a From later than To moves To up with it.
 */
export function PeriodRangePicker({
  title,
  unit,
  options,
  range,
  columns,
  onChange,
  onReset,
}: {
  /** The panel's name, for the pop-over title and the screen reader label. */
  title: string;
  /** "month", "quarter" or "year". */
  unit: string;
  options: readonly PeriodOption[];
  range: PeriodRange;
  columns: number;
  onChange: (range: PeriodRange) => void;
  /** Back to the default range; shown only when a range is set. */
  onReset?: () => void;
}) {
  const [open, setOpen] = useState<End | null>(null);
  const from = Math.max(0, options.findIndex((o) => o.key === range.from));
  const to = Math.max(from, options.findIndex((o) => o.key === range.to));

  const pick = (end: End, i: number) => {
    let f = from;
    let t = to;
    if (end === 'from') {
      f = i;
      if (t < i) t = i;
    } else {
      t = i;
      if (f > i) f = i;
    }
    onChange({ from: options[f]!.key, to: options[t]!.key });
    setOpen(null);
  };

  const trigger = (end: End) => {
    const option = options[end === 'from' ? from : to];
    return (
      <button
        type="button"
        aria-label={`${END_WORD[end]} ${unit}: ${option?.label ?? ''}`}
        className="flex h-8 items-center gap-1 rounded-md border border-white/30 bg-white/10 pl-2 pr-1.5 text-left text-white transition-colors hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white data-[state=open]:border-[#f58220] data-[state=open]:bg-[#f58220]/25"
      >
        <span className="flex flex-col leading-none">
          <span className="text-[9.5px] font-medium text-white/80">{END_WORD[end]}</span>
          <span className="mt-0.5 whitespace-nowrap text-[12px] font-semibold tabular-nums">{option?.short ?? '—'}</span>
        </span>
        <ChevronDown size={13} strokeWidth={2.2} aria-hidden />
      </button>
    );
  };

  const notDue = options.some((o) => !o.due);
  return (
    <div className="flex items-center gap-1" role="group" aria-label={`${title} period`}>
      {(['from', 'to'] as const).map((end) => (
        <PopoverCard
          key={end}
          open={open === end}
          onOpenChange={(next) => setOpen(next ? end : null)}
          align="end"
          width={columns >= 3 ? 268 : 244}
          label={`${title}: ${END_WORD[end].toLowerCase()} ${unit}`}
          title={`${END_WORD[end]} ${unit}`}
          trigger={trigger(end)}
          footer={
            onReset ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  onReset();
                  setOpen(null);
                }}
              >
                Reset to the whole year
              </Button>
            ) : undefined
          }
        >
          <div className="grid gap-1.5 p-3" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
            {options.map((o, i) => {
              const disabled = !o.due || (end === 'to' && i < from);
              const selected = end === 'from' ? i === from : i === to;
              const inRange = !selected && i >= from && i <= to;
              return (
                <button
                  key={o.key}
                  type="button"
                  disabled={disabled}
                  aria-pressed={selected}
                  title={o.due ? o.label : `${o.label}: nothing due yet`}
                  onClick={() => pick(end, i)}
                  className={cn(
                    'flex h-11 flex-col items-center justify-center rounded-md border text-ink transition-colors',
                    selected
                      ? 'border-[#0b2a5b] bg-[#0b2a5b] text-white'
                      : inRange
                        ? 'border-transparent bg-[#fde7cf] text-[#0b2a5b]'
                        : 'border-line bg-surface-raised hover:bg-surface-sunken',
                    disabled && 'cursor-not-allowed border-line-soft bg-surface-sunken text-ink-muted hover:bg-surface-sunken',
                  )}
                >
                  <span className="text-[13px] font-semibold leading-tight">{o.cell}</span>
                  <span className="text-[10.5px] leading-tight opacity-85">{o.sub}</span>
                </button>
              );
            })}
          </div>
          {notDue ? <p className="px-3 pb-3 text-[11.5px] text-ink-muted">Periods with nothing due yet cannot be picked.</p> : null}
        </PopoverCard>
      ))}
    </div>
  );
}
