'use client';

import { useEffect, useRef, useState } from 'react';
import { FilterSelect } from '@/components/ui/native-select';
import { errorMessage } from '@/lib/toast-errors';
import { showDay } from '@/views/onboarding/format';
import { CalendarWorkbookImport } from '@/views/onboarding/import/CalendarWorkbookImport';
import { ImportPreview } from '@/views/onboarding/import/ImportPreview';
import { ImportSource } from '@/views/onboarding/import/ImportSource';
import { useTrackerImport } from '@/views/onboarding/import/use-tracker-import';
import type { OnboardingStepProps } from '@/views/onboarding/types';

const STATUS_WORD = { preview: 'preview', publishing: 'publishing', published: 'published', failed: 'stopped' } as const;

/**
 * Step 5, Import tracker: the client's monthly compliance tracker (.xlsx), uploaded or picked in
 * SharePoint, is read into a preview that says what each row does. A manager or admin maps rows
 * no mapping covers, switches on the filings it names, and publishes: the calendar is built, then
 * each filing with a filed date is marked filed on that date, as the person who published.
 * Filings already filed are never changed. A project lead uploads and previews. Below it, the
 * client's calendar input workbook can be compared with the calendar and applied (CalendarWorkbookImport).
 */
export function ImportStep({ engagementId, onboarding, canEdit, canPublish, refresh }: OnboardingStepProps) {
  const [chosen, setChosen] = useState<string | null>(null);
  const { state, listLoading, listError } = useTrackerImport(engagementId, null);
  const imports = state?.imports ?? [];
  const selected = chosen && imports.some((i) => i.id === chosen) ? chosen : imports[0]?.id ?? null;
  const { view, viewLoading, settleOnboarding } = useTrackerImport(engagementId, selected);

  // When a publish finishes, the onboarding step and the calendar counts change: reload them.
  const lastStatus = useRef<string | null>(null);
  useEffect(() => {
    const status = view?.status ?? null;
    if (lastStatus.current === 'publishing' && status && status !== 'publishing') {
      settleOnboarding();
      refresh();
    }
    lastStatus.current = status;
  }, [view?.status, settleOnboarding, refresh]);

  const ready = Boolean(onboarding.onboarding);
  return (
    <div className="space-y-4">
      <p className="text-[13px] text-ink-muted">
        {onboarding.complianceStartOn
          ? `Rows for periods before ${showDay(onboarding.complianceStartOn)} are left out. A preview changes nothing; a manager or admin publishes it.`
          : 'A preview changes nothing; a manager or admin publishes it.'}
      </p>

      {canEdit && ready ? <ImportSource engagementId={engagementId} onRead={(v) => setChosen(v.id)} /> : null}
      {!ready ? <p className="text-[13px] text-ink-muted">Apply the start point first.</p> : null}

      {listLoading ? <p className="text-[13px] text-ink-muted">Loading the imports…</p> : null}
      {listError ? <p className="text-[13px] text-danger">{errorMessage(listError)}</p> : null}

      {imports.length > 1 ? (
        <FilterSelect
          aria-label="Import shown"
          value={selected ?? ''}
          onChange={(e) => setChosen(e.target.value)}
          options={imports.map((i) => ({
            value: i.id,
            label: `${i.fileName ?? 'Tracker'} · ${showDay(i.createdAt.slice(0, 10))} · ${STATUS_WORD[i.status]}`,
          }))}
        />
      ) : null}

      {viewLoading ? <p className="text-[13px] text-ink-muted">Loading the preview…</p> : null}
      {view ? <ImportPreview view={view} canPublish={canPublish && Boolean(state?.canPublish)} canMap={Boolean(state?.canMapAliases)} /> : null}
      {!listLoading && !imports.length && ready ? <p className="text-[13px] text-ink-muted">No tracker has been read for this project yet.</p> : null}

      {canEdit && ready ? <CalendarWorkbookImport engagementId={engagementId} canPublish={canPublish} refresh={refresh} /> : null}
    </div>
  );
}
