'use client';

import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/spectrum-chip';
import type { UploadDto } from '@/lib/mis/wire';
import { monthLabel } from '../format';

/**
 * Every file uploaded for the month, newest first, shown in the Upload data menu's "Files this
 * month" dialog. Each says what it is, where it came from ("Uploaded" or "From Zoho") and whether
 * it is applied; a staged file can be applied from here.
 */
export function FilesThisMonth({ files, month, onApply }: { files: UploadDto[]; month: string; onApply: (id: string) => void }) {
  const list =
    files.length === 0 ? (
      <p className="text-[13px] text-ink-muted">Nothing uploaded for {monthLabel(month)} yet.</p>
    ) : (
      <ul className="flex flex-col divide-y divide-line-soft">
        {files.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-2 py-1.5 text-[13px]">
            <span className="w-32 shrink-0 text-ink-muted">{u.kind === 'tb' ? 'Trial balance' : u.kind === 'sales' ? 'Client revenue' : 'Timesheet'}</span>
            <span className="min-w-0 flex-1 truncate text-ink">{u.fileName}</span>
            <span className="text-[12px] text-ink-muted">{u.stats.source === 'zoho' ? 'From Zoho' : 'Uploaded'}</span>
            <Chip raw tone={u.status === 'applied' ? 'ok' : u.status === 'staged' ? 'warn' : 'idle'}>
              {u.status === 'applied' ? 'Applied' : u.status === 'staged' ? 'Not applied' : 'Set aside'}
            </Chip>
            {u.status === 'staged' ? (
              <Button size="sm" variant="secondary" onClick={() => onApply(u.id)}>
                Apply
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    );
  return list;
}
