'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { istClock, istDay, istDayKey } from '@/lib/growth/demo-slots';
import { cn } from '@/lib/utils';

/**
 * "Pick a time" for a VCFO Suite demo (17 Dec 2026): the free 30-minute slots from
 * `/api/public/demo-slots`, as a row of days and the times of the chosen day, all in IST.
 * `refreshKey` reloads the list, for when a slot was just taken by someone else.
 */
export function DemoSlotPicker({
  value,
  onChange,
  refreshKey = 0,
}: {
  value: string | null;
  onChange: (slot: string | null) => void;
  refreshKey?: number;
}) {
  const [slots, setSlots] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch('/api/public/demo-slots', { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as { slots?: string[]; error?: string };
      if (!res.ok || !data.slots) throw new Error(data.error || 'Could not load the times. Try again.');
      setSlots(data.slots);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the times. Try again.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const byDay = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const s of slots ?? []) {
      const k = istDayKey(s);
      map.set(k, [...(map.get(k) ?? []), s]);
    }
    return map;
  }, [slots]);

  const days = [...byDay.keys()];
  const shownDay = day && byDay.has(day) ? day : value && byDay.has(istDayKey(value)) ? istDayKey(value) : days[0] ?? null;

  if (error) return <p className="text-[13px] text-danger" role="alert">{error}</p>;
  if (!slots) return <p className="text-[13px] text-ink-muted">Loading times…</p>;
  if (days.length === 0) return <p className="text-[13px] text-ink-muted">No time is free in the next two weeks. Skip this, and we will email you to fix one.</p>;

  return (
    <div className="grid gap-3">
      <div role="group" aria-label="Day" className="flex gap-2 overflow-x-auto pb-1">
        {days.map((k) => {
          const first = byDay.get(k)![0]!;
          const [wd, ...rest] = istDay(first).replace(',', '').split(' ');
          return (
            <button
              key={k}
              type="button"
              aria-pressed={k === shownDay}
              onClick={() => setDay(k)}
              className={cn(
                'flex min-w-[64px] flex-none flex-col items-center rounded-md border px-2 py-1.5 text-[12px] leading-tight',
                k === shownDay ? 'border-brand bg-brand-soft text-ink' : 'border-line bg-surface-raised text-ink-2 hover:border-line-strong',
              )}
            >
              <span className="font-medium">{wd}</span>
              <span>{rest.slice(0, 2).join(' ')}</span>
            </button>
          );
        })}
      </div>
      <div role="radiogroup" aria-label="Time (IST)" className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {(shownDay ? byDay.get(shownDay)! : []).map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={value === s}
            onClick={() => onChange(value === s ? null : s)}
            className={cn(
              'rounded-md border px-2 py-2 text-[13px] tabular-nums',
              value === s ? 'border-brand bg-brand text-on-brand' : 'border-line bg-surface-raised text-ink hover:border-line-strong',
            )}
          >
            {istClock(s)}
          </button>
        ))}
      </div>
      <p className="text-[12px] text-ink-muted">Times are India time (IST). Each demo is 30 minutes, online.</p>
    </div>
  );
}
