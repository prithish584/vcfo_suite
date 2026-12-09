'use client';

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { obligationById } from '@/lib/compliance/obligations-seed';
import { trackerObligations } from '@/lib/onboarding/import/profile';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';
import type { TrackerImportView } from '@/db/repositories/compliance-imports';
import { useTrackerImport } from './use-tracker-import';

/**
 * "Suggest profile from tracker": the filings the tracker names, each ticked, for a manager or
 * admin to switch on in the compliance profile in one go. Filings set by hand keep their setting.
 * The calendar is rebuilt and the preview checked again, so rows find their new periods.
 */
export function SuggestProfile({ view, engagementId }: { view: TrackerImportView; engagementId: string }) {
  const { suggestProfile } = useTrackerImport(engagementId, view.id);
  const named = useMemo(() => trackerObligations(view.rows), [view.rows]);
  const [open, setOpen] = useState(false);
  const [off, setOff] = useState<Set<string>>(new Set());

  if (!named.length) return null;
  const chosen = named.map((n) => n.obligationId).filter((id) => !off.has(id));

  const apply = () =>
    suggestProfile.mutate(
      { id: view.id, obligationIds: chosen },
      {
        onSuccess: (data) => {
          setOpen(false);
          const kept = data.keptManual.length ? ` ${data.keptManual.length} set by hand were kept.` : '';
          toastSuccess('Compliance profile updated', `${data.written} filings switched on from the tracker; the calendar was rebuilt.${kept}`);
        },
        onError: (err) => toastError('Could not change the compliance profile', errorMessage(err)),
      },
    );

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          Suggest profile from tracker
        </Button>
        <span className="text-[12px] text-ink-muted">The tracker names {named.length} filings.</span>
      </div>
    );
  }
  return (
    <section className="space-y-2 rounded-md border border-line-soft p-3">
      <h4 className="text-[13px] font-medium text-ink">Switch on the filings the tracker names</h4>
      <ul className="grid gap-1.5 sm:grid-cols-2">
        {named.map((n) => (
          <li key={n.obligationId}>
            <label className="flex items-center gap-2 text-[13px] text-ink">
              <Checkbox
                checked={!off.has(n.obligationId)}
                onCheckedChange={(v) =>
                  setOff((prev) => {
                    const next = new Set(prev);
                    if (v === true) next.delete(n.obligationId);
                    else next.add(n.obligationId);
                    return next;
                  })
                }
              />
              <span className="min-w-0 truncate">{obligationById(n.obligationId)?.particular ?? n.obligationId}</span>
              <span className="text-[12px] text-ink-muted">{n.rows}</span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={apply} disabled={!chosen.length || suggestProfile.isPending}>
          {suggestProfile.isPending ? 'Switching on…' : `Switch on ${chosen.length} and rebuild`}
        </Button>
        <Button size="sm" variant="quiet" onClick={() => setOpen(false)} disabled={suggestProfile.isPending}>
          Cancel
        </Button>
      </div>
    </section>
  );
}
