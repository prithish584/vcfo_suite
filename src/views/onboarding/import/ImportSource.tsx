'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { MAX_TRACKER_BYTES, isTrackerFileName } from '@/lib/onboarding/import/constants';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';
import { showDay } from '@/views/onboarding/format';
import { useTrackerCandidates, useTrackerImport } from './use-tracker-import';
import type { TrackerImportView } from '@/db/repositories/compliance-imports';

/** "1.2 MB" or "84 KB". */
function size(bytes: number | null): string {
  if (!bytes) return '';
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Where a tracker comes from: the person's computer, or the project's "Statutory Payments &
 * Filings" folder in SharePoint (read with their own Microsoft 365 connection). Either way the
 * workbook is read into a preview; nothing changes on the calendar.
 */
export function ImportSource({ engagementId, onRead }: { engagementId: string; onRead: (view: TrackerImportView) => void }) {
  const { upload, pickSharepoint } = useTrackerImport(engagementId, null);
  const [picking, setPicking] = useState(false);
  const candidates = useTrackerCandidates(engagementId, picking);
  const input = useRef<HTMLInputElement>(null);
  const busy = upload.isPending || pickSharepoint.isPending;

  const done = (view: TrackerImportView) => {
    const totals = view.totals;
    toastSuccess('Tracker read', totals ? `${totals.rows} rows, ${totals.withFiledDate} with a filed date to publish.` : undefined);
    setPicking(false);
    onRead(view);
  };
  const failed = (err: unknown) => toastError('Could not read the tracker', errorMessage(err));

  const chooseFile = (file: File | undefined) => {
    if (!file) return;
    if (!isTrackerFileName(file.name)) return toastError('Upload the tracker as an .xlsx file.');
    if (file.size > MAX_TRACKER_BYTES) return toastError('The file is larger than 10 MB, so it is not a compliance tracker.');
    upload.mutate(file, { onSuccess: (data) => done(data.import), onError: failed });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={input}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          onChange={(e) => {
            chooseFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <Button onClick={() => input.current?.click()} disabled={busy}>
          {upload.isPending ? 'Reading…' : 'Upload from computer'}
        </Button>
        <Button variant="outline" onClick={() => setPicking((open) => !open)} disabled={busy}>
          {picking ? 'Close SharePoint' : 'Pick from SharePoint'}
        </Button>
      </div>

      {picking ? (
        <div className="rounded-md border border-line-soft p-3">
          {candidates.isLoading ? <p className="text-[13px] text-ink-muted">Reading the SharePoint folder…</p> : null}
          {candidates.error ? <p className="text-[13px] text-danger">{errorMessage(candidates.error)}</p> : null}
          {candidates.data ? (
            <div className="space-y-2">
              <p className="text-[12.5px] text-ink-muted">
                {candidates.data.folder ? `Excel files in ${candidates.data.folder.path ?? candidates.data.folder.name}.` : null}
                {candidates.data.note ? ` ${candidates.data.note}` : null}
              </p>
              {candidates.data.files.length ? (
                <ul className="divide-y divide-line-soft">
                  {candidates.data.files.map((f) => (
                    <li key={f.itemId} className="flex items-center justify-between gap-3 py-2">
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium text-ink">{f.name}</div>
                        <div className="text-[12px] text-ink-muted">
                          {[size(f.size), f.lastModified ? `changed ${showDay(f.lastModified.slice(0, 10))}` : ''].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => pickSharepoint.mutate({ driveId: f.driveId, itemId: f.itemId }, { onSuccess: (data) => done(data.import), onError: failed })}
                      >
                        {pickSharepoint.isPending && pickSharepoint.variables?.itemId === f.itemId ? 'Reading…' : 'Read this file'}
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-ink-muted">No Excel file is in this folder.</p>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
