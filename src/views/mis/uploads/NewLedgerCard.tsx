'use client';

import { useState } from 'react';
import { DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import { useMisActions } from '@/hooks/use-mis';
import type { ReportHead } from '@/lib/mis/model';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { INPUT } from '../ui';

/** Ledgers in the trial balance with no report head yet. Each is mapped once; the map is kept. */
export function NewLedgerCard({ bookId, month, ledgers, heads }: { bookId: string; month: string; ledgers: string[]; heads: ReportHead[] }) {
  const actions = useMisActions(bookId, month);
  const [pick, setPick] = useState<Record<string, string>>({});
  const chosen = Object.entries(pick).filter(([, h]) => h);
  const save = () =>
    actions.mapLedgers.mutate(
      chosen.map(([ledger, headId]) => ({ ledger, headId })),
      { onSuccess: (r) => toastSuccess(`${r.saved} ledgers mapped`), onError: (e) => toastError('Could not save the mapping', e.message) },
    );
  return (
    <DashSection title="New ledgers to map" meta={`${ledgers.length} with no report head`}>
      <ul className="flex flex-col gap-2">
        {ledgers.map((l) => (
          <li key={l} className="grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <span className="truncate text-[13.5px] text-ink">{l}</span>
            <select aria-label={`Report head for ${l}`} className={INPUT} value={pick[l] ?? ''} onChange={(e) => setPick({ ...pick, [l]: e.target.value })}>
              <option value="">Pick a report head</option>
              {heads.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      <Button className="mt-3" disabled={!chosen.length || actions.mapLedgers.isPending} onClick={save}>
        Save {chosen.length || ''} mappings
      </Button>
    </DashSection>
  );
}
