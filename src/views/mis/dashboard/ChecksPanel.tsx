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

export function ChecksPanel({ bookId, month }: { bookId: string; month: string }) {
  const draft = useDraftMonth(bookId, month);
  const actions = useMisActions(bookId, month);
  const [np, setNp] = useState('');
  const checks = draft.data?.snapshot.checks ?? [];
  const saveNp = () =>
    actions.setMonthChecks.mutate({ tallyNetProfit: np.trim() ? Number(np.replace(/[,\s₹]/g, '')) : null }, { onError: (e) => toastError('Could not save', e.message) });
  return (
    <DashSection title="Checks" meta={draft.data ? (draft.data.publishable ? 'Ready to publish' : 'Not ready to publish') : undefined} loading={draft.isLoading}>
      <ul className="flex flex-col divide-y divide-line-soft">
        {checks.map((c) => (
          <li key={c.code} className="flex items-start gap-3 py-2">
            <Chip tone={TONE[c.status]}>{WORD[c.status]}</Chip>
            <div className="min-w-0">
              <p className="text-[14px] text-ink">{c.label}</p>
              {c.detail ? <p className="text-[12.5px] text-ink-muted">{c.detail}</p> : null}
              {c.note ? <p className="text-[12.5px] italic text-ink-muted">Note: {c.note}</p> : null}
              {NOTEABLE.has(c.code) && (c.status === 'fail' || c.status === 'noted') ? <NoteBox check={c} onSave={(note) => actions.setMonthChecks.mutate({ checkNotes: { [c.code]: note } }, { onError: (e) => toastError('Could not save the note', e.message) })} /> : null}
            </div>
          </li>
        ))}
      </ul>
      {checks.some((c) => c.code === 'net_profit') ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line-soft pt-3 text-[13px]">
          <label htmlFor="mis-np" className="text-ink-2">
            Net profit in Tally for the month
          </label>
          <input id="mis-np" inputMode="decimal" className="h-control-sm w-36 rounded-md border-1.5 border-line-strong bg-surface-raised px-2 text-right" value={np} onChange={(e) => setNp(e.target.value)} />
          <Button size="sm" variant="secondary" onClick={saveNp}>
            Check
          </Button>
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
