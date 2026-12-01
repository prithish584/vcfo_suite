'use client';

import { useEffect, useState } from 'react';
import { DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import { useDraftMonth, useMisActions } from '@/hooks/use-mis';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { rupees } from '../format';

/**
 * Corporate overhead allocation (docs/specs/mis/PLAN.md, section 4): the share of the corporate
 * pool each revenue line carries this month. All blank is "Not allocated" (the pool shows as its
 * own row); otherwise the shares must total 100%, or the checks stop publishing.
 */
export function OhAllocCard({ bookId, month, className }: { bookId: string; month: string; className?: string }) {
  const draft = useDraftMonth(bookId, month);
  const actions = useMisActions(bookId, month);
  const snap = draft.data?.snapshot;
  const lines = (snap?.serviceLines ?? []).filter((l) => l.kind === 'line');
  const pool = snap?.statement?.corporateOverheads ?? 0;
  const [pcts, setPcts] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!snap?.statement) return;
    const now: Record<string, string> = {};
    for (const l of snap.statement.lines) {
      if (pool && l.allocatedOverheads) now[l.serviceLineId] = String(Math.round((l.allocatedOverheads / pool) * 10000) / 100);
    }
    setPcts(now);
  }, [snap, pool]);

  if (!snap?.statement || !lines.length || !draft.data?.uploads.tb) return null;
  const total = lines.reduce((t, l) => t + (Number(pcts[l.id]) || 0), 0);
  const state = total === 0 ? 'Not allocated' : Math.abs(total - 100) < 0.01 ? 'OK' : 'Must total 100%';
  const save = () =>
    actions.setAlloc.mutate(Object.fromEntries(lines.filter((l) => Number(pcts[l.id]) > 0).map((l) => [l.id, Number(pcts[l.id]) / 100])), {
      onSuccess: () => toastSuccess('Overhead allocation saved'),
      onError: (e) => toastError('Could not save', e.message),
    });

  return (
    <DashSection title="Corporate overhead allocation" meta={`Pool ${rupees(pool)}`} className={className}>
      <ul className="flex flex-col gap-1.5">
        {lines.map((l) => (
          <li key={l.id} className="grid grid-cols-[minmax(0,1fr)_6rem_8rem] items-center gap-2 text-[13.5px]">
            <span className="truncate text-ink">{l.name}</span>
            <span className="flex items-center gap-1">
              <input
                aria-label={`${l.name} share`}
                inputMode="decimal"
                className="h-control-sm w-16 rounded-md border-1.5 border-line-strong bg-surface-raised px-2 text-right text-[13px]"
                value={pcts[l.id] ?? ''}
                onChange={(e) => setPcts({ ...pcts, [l.id]: e.target.value.replace(/[^\d.]/g, '') })}
              />
              %
            </span>
            <span className="text-right font-mono text-ink-muted">{rupees(((Number(pcts[l.id]) || 0) / 100) * pool)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex items-center gap-3">
        <span className={`text-[13px] font-medium ${state === 'Must total 100%' ? 'text-danger' : 'text-ink-2'}`}>
          Total {Math.round(total * 100) / 100}% · {state}
        </span>
        <Button size="sm" className="ml-auto" disabled={actions.setAlloc.isPending} onClick={save}>
          Save
        </Button>
      </div>
    </DashSection>
  );
}
