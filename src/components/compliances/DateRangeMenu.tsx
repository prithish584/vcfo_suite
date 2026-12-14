'use client';

import { useId, useState } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PopoverCard } from '@/components/ui/popover';
import {
  DATE_RANGE_OPTIONS,
  MAX_RANGE_YEARS,
  dateRangeLabel,
  fyStartsInRange,
  isIsoDate,
  presetRange,
  rangeDatesLabel,
  rangeFromDates,
  type DateRange,
} from '@/lib/compliance/date-range';
import { cn } from '@/lib/utils';

/**
 * The Date Range filter of the Filings pages (owner, 14 Dec 2026; Zoho Books' report filter):
 * previous and next arrows around a "Date Range : This Month" button. The button opens the list
 * of presets; Custom opens From and To dates. Quarters and years are financial ones (April to
 * March). `size` is `md` (36px, staff head) or `sm` (30px, client portal filter row).
 */
export function DateRangeMenu({
  value,
  today,
  onChange,
  onStep,
  canNext = true,
  disabled = false,
  size = 'md',
}: {
  value: DateRange;
  /** Today in IST, `YYYY-MM-DD`. */
  today: string;
  onChange: (range: DateRange) => void;
  /** One range earlier (-1) or later (1). Leave out to hide the arrows. */
  onStep?: (dir: 1 | -1) => void;
  canNext?: boolean;
  /** A KPI tile replaces the range, so the control rests until the tile is cleared. */
  disabled?: boolean;
  size?: 'md' | 'sm';
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const [from, setFrom] = useState(value.from);
  const [to, setTo] = useState(value.to);

  const openMenu = (next: boolean) => {
    setOpen(next);
    if (next) {
      setCustom(value.key === 'custom');
      setFrom(value.from);
      setTo(value.to);
    }
  };

  const error = !isIsoDate(from) || !isIsoDate(to)
    ? 'Pick both dates'
    : from > to
      ? 'The From date is after the To date'
      : fyStartsInRange({ from, to }).length > MAX_RANGE_YEARS
        ? `Pick at most ${MAX_RANGE_YEARS} financial years`
        : '';

  const pick = (range: DateRange) => {
    onChange(range);
    setOpen(false);
  };

  const h = size === 'sm' ? 'h-control-sm text-[13px]' : 'h-control-md text-[14px]';
  const arrow = cn(
    'grid place-items-center text-ink-muted hover:bg-hover hover:text-ink disabled:pointer-events-none disabled:opacity-40',
    size === 'sm' ? 'w-control-sm' : 'w-control-md',
  );
  const name = dateRangeLabel(value.key);

  const trigger = (
    <button
      type="button"
      disabled={disabled}
      aria-label={`Date range: ${name}, ${rangeDatesLabel(value)}`}
      title={rangeDatesLabel(value)}
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap px-2.5 font-medium text-ink hover:bg-hover disabled:pointer-events-none disabled:opacity-50 data-[state=open]:bg-brand-soft',
        onStep && 'border-x-1.5 border-line-strong',
        h,
      )}
    >
      <span className="text-ink-2">Date Range :</span>
      <span>{name}</span>
      <ChevronDown className="h-4 w-4 text-ink-muted" strokeWidth={1.6} aria-hidden />
    </button>
  );

  return (
    <span
      role="group"
      aria-label="Date range"
      className={cn('inline-flex items-stretch overflow-hidden rounded-md border-1.5 border-line-strong bg-surface-raised shadow-control', h)}
    >
      {onStep ? (
        <button type="button" className={arrow} disabled={disabled} aria-label="Previous range" onClick={() => onStep(-1)}>
          <ChevronLeft className="h-4 w-4" strokeWidth={1.6} aria-hidden />
        </button>
      ) : null}
      <PopoverCard open={open} onOpenChange={openMenu} align="start" width={custom ? 280 : 220} label="Date range" trigger={trigger}>
        <ul className="py-1" role="listbox" aria-label="Date range">
          {DATE_RANGE_OPTIONS.map((o) => {
            const selected = o.key === 'custom' ? custom || value.key === 'custom' : !custom && o.key === value.key;
            return (
              <li key={o.key} role="option" aria-selected={selected}>
                <button
                  type="button"
                  onClick={() => (o.key === 'custom' ? setCustom(true) : pick(presetRange(o.key, today)))}
                  className={cn(
                    'flex h-[34px] w-full items-center gap-2.5 px-4 text-left text-[14px] text-ink hover:bg-hover',
                    selected && 'font-medium text-brand-text',
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{o.label}</span>
                  {selected ? <Check className="h-3.5 w-3.5 flex-none" strokeWidth={1.6} aria-hidden /> : null}
                </button>
              </li>
            );
          })}
        </ul>
        {custom ? (
          <form
            className="grid gap-2.5 border-t border-line-soft px-4 py-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!error) pick(rangeFromDates(from, to, today));
            }}
          >
            <div className="grid grid-cols-2 gap-2">
              <label htmlFor={`${id}-from`} className="grid gap-1 text-[12px] text-ink-2">
                From
                <Input id={`${id}-from`} type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="h-control-sm px-2 text-[13px]" />
              </label>
              <label htmlFor={`${id}-to`} className="grid gap-1 text-[12px] text-ink-2">
                To
                <Input id={`${id}-to`} type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="h-control-sm px-2 text-[13px]" />
              </label>
            </div>
            {error ? (
              <p className="text-[12px] text-danger" role="status">
                {error}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="quiet" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={!!error}>
                Apply
              </Button>
            </div>
          </form>
        ) : null}
      </PopoverCard>
      {onStep ? (
        <button type="button" className={arrow} disabled={disabled || !canNext} aria-label="Next range" onClick={() => onStep(1)}>
          <ChevronRight className="h-4 w-4" strokeWidth={1.6} aria-hidden />
        </button>
      ) : null}
    </span>
  );
}
