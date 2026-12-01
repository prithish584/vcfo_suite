'use client';

import { useState } from 'react';
import { DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import { Chip, type ChipTone } from '@/components/ui/spectrum-chip';
import { useDraftMonth, useMisActions } from '@/hooks/use-mis';
import type { Check, CheckStatus } from '@/lib/mis/model';
import { NOTEABLE } from '@/lib/mis/statement/checks';
import { toastError } from '@/lib/toast-errors';

/**
 * The month's data checks (wireframe 1, "CHECKS"). A month can be published only when none fails.
 * A profit or salary difference can be explained with a note, which turns it into "Noted"; the
 * Tally net profit for the cross-check is typed in here.
 */

const TONE: Record<CheckStatus, ChipTone> = { ok: 'ok', warn: 'warn', fail: 'bad', noted: 'prog' };
const WORD: Record<CheckStatus, string> = { ok: 'OK', warn: 'Check', fail: 'Fix', noted: 'Noted' };

export function ChecksPanel({ bookId, month, className }: { bookId: string; month: string; className?: string }) {
  const draft = useDraftMonth(bookId, month);
  const actions = useMisActions(bookId, month);
  const [np, setNp] = useState('');
  const checks = draft.data?.snapshot.checks ?? [];
  const saveNp = () =>
    actions.setMonthChecks.mutate({ tallyNetProfit: np.trim() ? Number(np.replace(/[,\s₹]/g, '')) : null }, { onError: (e) => toastError('Could not save', e.message) });
  const ok = checks.filter((c) => c.status === 'ok').length;
  const meta = draft.data ? `${ok} of ${checks.length} OK · ${draft.data.publishable ? 'Ready to export' : 'Not ready to export'}` : undefined;
  return (
    <DashSection title="Checks" meta={meta} loading={draft.isLoading} className={className}>
      <ul className="flex flex-col divide-y divide-line-soft">
        {checks.map((c) => {
          // A passing check is one line; a check that needs attention opens up with its detail and note.
          const open = c.status !== 'ok';
          return (
            <li key={c.code} className="py-1.5">
              <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                <Chip tone={TONE[c.status]}>{WORD[c.status]}</Chip>
                <p className="truncate text-[13.5px] text-ink" title={c.label}>
                  {c.label}
                </p>
                {c.detail && !open ? (
                  <p className="col-span-2 truncate text-[12.5px] text-ink-muted sm:col-span-1 sm:max-w-[12rem] sm:text-right" title={c.detail}>
                    {c.detail}
                  </p>
                ) : null}
              </div>
              {open ? (
                <div className="mt-1 pl-0 sm:pl-[calc(104px+0.75rem)]">
                  {c.detail ? <p className="text-[12.5px] text-ink-muted">{c.detail}</p> : null}
                  {c.note ? <p className="text-[12.5px] italic text-ink-muted">Note: {c.note}</p> : null}
                  {NOTEABLE.has(c.code) && (c.status === 'fail' || c.status === 'noted') ? <NoteBox check={c} onSave={(note) => actions.setMonthChecks.mutate({ checkNotes: { [c.code]: note } }, { onError: (e) => toastError('Could not save the note', e.message) })} /> : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {checks.some((c) => c.code === 'net_profit') ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line-soft pt-2.5 text-[13px]">
          <label htmlFor="mis-np" className="text-ink-2">
            Net profit in Tally for the month
          </label>
          <span className="flex items-center gap-2">
            <input id="mis-np" inputMode="decimal" className="h-control-sm w-32 rounded-md border-1.5 border-line-strong bg-surface-raised px-2 text-right" value={np} onChange={(e) => setNp(e.target.value)} />
            <Button size="sm" variant="secondary" onClick={saveNp}>
              Check
            </Button>
          </span>
        </div>
      ) : null}
    </DashSection>
  );
}

function NoteBox({ check, onSave }: { check: Check; onSave: (note: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(check.note ?? '');
  if (!open)
    return (
      <button type="button" className="mt-1 text-[12.5px] font-medium text-brand-text hover:underline" onClick={() => setOpen(true)}>
        {check.note ? 'Edit note' : 'Explain with a note'}
      </button>
    );
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2">
      <input aria-label={`Note for ${check.label}`} className="h-control-sm min-w-[16rem] flex-1 rounded-md border-1.5 border-line-strong bg-surface-raised px-2 text-[13px]" value={text} onChange={(e) => setText(e.target.value)} />
      <Button
        size="sm"
        onClick={() => {
          onSave(text);
          setOpen(false);
        }}
      >
        Save note
      </Button>
    </div>
  );
}
