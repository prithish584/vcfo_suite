'use client';

import { ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/spectrum-chip';
import type { UploadDto } from '@/lib/mis/wire';
import { monthLabel } from '../format';

/**
 * Every file uploaded for the month, newest first, behind a disclosure that starts closed. Each
 * says where it came from ("Uploaded" or "From Zoho") and whether it is applied; a staged file
 * can be applied from here.
 */
export function FilesThisMonth({ files, month, onApply }: { files: UploadDto[]; month: string; onApply: (id: string) => void }) {
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 px-4 py-2 text-[13px] font-medium text-ink-2 md:px-5 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-4 w-4 text-ink-muted transition-transform group-open:rotate-90" aria-hidden />
        Files this month
        <span className="font-normal text-ink-muted">({files.length})</span>
      </summary>
      {files.length === 0 ? (
        <p className="px-4 pb-2 text-[13px] text-ink-muted md:px-5">Nothing uploaded for {monthLabel(month)} yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line-soft px-4 pb-1 md:px-5">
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
      )}
    </details>
  );
}
