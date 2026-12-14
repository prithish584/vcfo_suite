'use client';

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { InlineConfirm } from '@/components/ui/inline-confirm';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FilterSelect } from '@/components/ui/native-select';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';
import { showDay, todayIst } from '@/views/onboarding/format';
import { useComplianceHistory, type ComplianceHistoryView } from '@/views/onboarding/use-compliance-history';
import { useProjectOnboarding } from '@/views/onboarding/use-project-onboarding';
import type { OnboardingStepProps } from '@/views/onboarding/types';

type Draft = { obligationId: string; month: string; filedOn: string; reference: string; proofUrl: string; note: string };

const EMPTY: Draft = { obligationId: '', month: '', filedOn: '', reference: '', proofUrl: '', note: '' };

/** "Apr 2026" from `2026-04-01`. */
function monthOf(iso: string): string {
  const [y, m] = iso.split('-').map(Number);
  return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][(m ?? 1) - 1]} ${y}`;
}

/** The month before the go-live month, `YYYY-MM`: the latest month a past filing can cover. */
function lastMonthBefore(goLive: string): string {
  const y = Number(goLive.slice(0, 4));
  const m = Number(goLive.slice(5, 7));
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/**
 * Step 6, Past filings (before go-live): the work done for the client before the project went
 * live in the app. Each row is a record only, with its filed date, reference and a proof link; it
 * makes no calendar row, task or reminder. Tracker rows before go-live that carry a filed date are
 * added here when the tracker is published.
 */
export function PastFilingsStep({ engagementId, onboarding, canEdit }: OnboardingStepProps) {
  const { state, isLoading, error, add, remove } = useComplianceHistory(engagementId);
  const { change } = useProjectOnboarding(engagementId);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [removing, setRemoving] = useState<ComplianceHistoryView | null>(null);
  const started = Boolean(onboarding.onboarding);
  const stepStatus = onboarding.onboarding?.steps.history?.status ?? 'todo';

  const options = useMemo(
    () => [{ value: '', label: 'Choose a filing' }, ...(state?.options ?? []).map((o) => ({ value: o.id, label: `${o.area}: ${o.particular}` }))],
    [state?.options],
  );

  if (onboarding.startPoint === 'incorporation') {
    return <p className="text-[13px] text-ink-muted">Not needed: a new company has no filings before go-live.</p>;
  }
  if (!started) return <p className="text-[13px] text-ink-muted">Apply the start point first.</p>;
  if (isLoading) return <p className="text-[13px] text-ink-muted">Loading the past filings…</p>;
  if (error || !state) return <p className="text-[13px] text-ink-muted">{errorMessage(error) || 'Could not load the past filings.'}</p>;

  const maxMonth = lastMonthBefore(state.goLive);
  const set = (patch: Partial<Draft>) => setDraft((prev) => ({ ...prev, ...patch }));

  const markStep = (status: 'done' | 'skipped', note: string) =>
    change.mutate(
      { action: 'step', key: 'history', status, note },
      { onError: (err) => toastError('Could not update the step', errorMessage(err)) },
    );

  const save = () => {
    add.mutate(
      {
        obligationId: draft.obligationId,
        month: draft.month,
        filedOn: draft.filedOn || null,
        reference: draft.reference || null,
        proofUrl: draft.proofUrl || null,
        note: draft.note || null,
      },
      {
        onSuccess: ({ row }) => {
          setDraft(EMPTY);
          toastSuccess('Filing recorded', `${row.particular} for ${row.periodLabel}. No task or reminder was made.`);
          if (stepStatus !== 'done') markStep('done', 'Past filings recorded.');
        },
        onError: (err) => toastError('Could not record the filing', errorMessage(err)),
      },
    );
  };

  const confirmRemove = () => {
    if (!removing) return;
    remove.mutate(removing.id, {
      onSuccess: () => {
        toastSuccess('Filing removed', `${removing.particular} for ${removing.periodLabel}.`);
        setRemoving(null);
      },
      onError: (err) => toastError('Could not remove the filing', errorMessage(err)),
    });
  };

  // Why Add filing is off, in form order; each reason moves to its field.
  const addBlocker = firstBlocker([
    { when: !draft.obligationId, reason: 'Pick the filing', to: 'history-filing' },
    { when: !draft.month, reason: 'Pick the period month', to: 'history-month' },
  ]);

  return (
    <div className="space-y-4">
      <p className="text-[13px] text-ink-muted">
        Go-live is {monthOf(state.goLive)}. Record work done before it here. These rows are history only: they make no task and send no reminder.
      </p>

      {state.rows.length ? (
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-left text-[12px] text-ink-muted">
              <th className="pb-2 font-medium">Filing</th>
              <th className="pb-2 font-medium">Period</th>
              <th className="pb-2 font-medium">Filed on</th>
              <th className="pb-2 font-medium">Reference</th>
              <th className="pb-2 font-medium">Proof</th>
              <th className="pb-2 font-medium">From</th>
              {state.canRemove ? <th className="pb-2" /> : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {state.rows.map((r) => (
              <tr key={r.id}>
                <td className="py-2 pr-3 font-medium text-ink">{r.particular}</td>
                <td className="py-2 pr-3 text-ink">{r.periodLabel}</td>
                <td className="py-2 pr-3 text-ink">{showDay(r.filedOn)}</td>
                <td className="py-2 pr-3 font-mono text-[12.5px] text-ink">{r.reference ?? '—'}</td>
                <td className="py-2 pr-3">
                  {r.proofUrl ? (
                    <a href={r.proofUrl} target="_blank" rel="noopener noreferrer" className="text-brand underline-offset-2 hover:underline">
                      View proof
                    </a>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="py-2 pr-3 text-ink-muted">{r.source === 'tracker' ? 'Tracker' : 'Added by hand'}</td>
                {state.canRemove ? (
                  <td className="py-2 text-right">
                    <Button variant="quiet" size="sm" onClick={() => setRemoving(r)} aria-label={`Remove ${r.particular} for ${r.periodLabel}`}>
                      Remove
                    </Button>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-[13px] text-ink-muted">No filings before go-live recorded yet.</p>
      )}

      {removing ? (
        <InlineConfirm
          className="rounded-md border border-line-soft"
          question={`Remove ${removing.particular} for ${removing.periodLabel} from the history?`}
          confirm="Remove"
          onConfirm={confirmRemove}
          onCancel={() => setRemoving(null)}
          busy={remove.isPending}
        />
      ) : null}

      {state.canAdd && canEdit ? (
        <div className="space-y-3 rounded-md border border-line-soft p-3">
          <p className="text-[13px] font-medium text-ink">Add a past filing</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1 sm:col-span-3">
              <Label htmlFor="history-filing" className="text-[12px] text-ink-muted">
                Filing
              </Label>
              <FilterSelect
                size="md"
                className="w-full"
                options={options}
                value={draft.obligationId}
                onChange={(e) => set({ obligationId: e.target.value })}
                id="history-filing"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="history-month" className="text-[12px] text-ink-muted">
                Period (any month in it)
              </Label>
              <Input type="month" value={draft.month} max={maxMonth} onChange={(e) => set({ month: e.target.value })} id="history-month" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="history-filed-on" className="text-[12px] text-ink-muted">
                Filed on
              </Label>
              <Input type="date" value={draft.filedOn} max={todayIst()} onChange={(e) => set({ filedOn: e.target.value })} id="history-filed-on" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="history-reference" className="text-[12px] text-ink-muted">
                Reference (ARN or SRN)
              </Label>
              <Input value={draft.reference} maxLength={120} onChange={(e) => set({ reference: e.target.value })} id="history-reference" />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="history-proof" className="text-[12px] text-ink-muted">
                Proof link (https)
              </Label>
              <Input type="url" value={draft.proofUrl} placeholder="https://" onChange={(e) => set({ proofUrl: e.target.value })} id="history-proof" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="history-note" className="text-[12px] text-ink-muted">
                Note
              </Label>
              <Input value={draft.note} maxLength={500} onChange={(e) => set({ note: e.target.value })} id="history-note" />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={save} disabled={Boolean(addBlocker) || add.isPending} aria-describedby={addBlocker ? 'history-add-why' : undefined}>
              {add.isPending ? 'Saving…' : 'Add filing'}
            </Button>
            {stepStatus === 'todo' && !state.rows.length ? (
              <Button variant="outline" onClick={() => markStep('skipped', 'Nothing before go-live.')} disabled={change.isPending}>
                Nothing before go-live
              </Button>
            ) : null}
            <SubmitBlockNote id="history-add-why" blocker={addBlocker} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
