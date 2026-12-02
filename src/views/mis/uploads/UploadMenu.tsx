'use client';

import { useRef, useState } from 'react';
import { ChevronDown, FileStack, Upload } from 'lucide-react';
import { ActionMenu, type ActionItem } from '@/components/ui/action-menu';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useDraftMonth, useMisActions, useMisUploads } from '@/hooks/use-mis';
import type { StagedUploadDto, UploadDto } from '@/lib/mis/wire';
import { toastError } from '@/lib/toast-errors';
import { monthLabel } from '../format';
import { FilesThisMonth } from './FilesThisMonth';

/**
 * "Upload data" in the MIS header. Two imports, one per platform the month's files come from
 * (owner, 2 Dec 2026):
 *
 *  - **Import Tally / Zoho Books Excel**: the accounts files. The server works out what the file is
 *    (`stageAccountsUpload`): a Tally Trial Balance becomes the month's trial balance; a Tally Sales
 *    Register or a Zoho Books Sales by Customer export becomes its client revenue. A Zoho Books
 *    trial balance is recognised and refused for now with a clear message.
 *  - **Import entomo Excel**: the Cost-Centre TimeSheet Allocation (salaries and hours per client).
 *  - Files this month opens the month's uploads, where a staged file can be applied.
 *
 * Each import names the month's applied files. What a file holds (Discard or Apply) is shown on the
 * Dashboard by `onStaged`.
 */

type Pick = { key: string; kind: 'accounts' | 'timesheet'; accept: string; label: string };

const PICKS: Pick[] = [
  { key: 'accounts', kind: 'accounts', accept: '.xlsx,.xls,.csv', label: 'Choose a Tally or Zoho Books Excel file' },
  { key: 'entomo', kind: 'timesheet', accept: '.xlsx,.xls', label: 'Choose the entomo Excel file' },
];

const applied = (u: UploadDto | null | undefined) => (u ? `✓ ${u.fileName}` : null);

export function UploadMenu({ bookId, month, onStaged }: { bookId: string; month: string; onStaged: (staged: StagedUploadDto) => void }) {
  const draft = useDraftMonth(bookId, month);
  const uploads = useMisUploads(bookId, month);
  const actions = useMisActions(bookId, month);
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});
  const [filesOpen, setFilesOpen] = useState(false);
  const busy = actions.upload.isPending;
  const u = draft.data?.uploads;
  const files = uploads.data ?? [];

  const send = (p: Pick, file: File) =>
    actions.upload.mutate({ kind: p.kind, file, month }, { onSuccess: onStaged, onError: (e) => toastError('The file could not be read', e.message) });
  const pick = (key: string) => () => inputs.current[key]?.click();
  const apply = (id: string) => actions.applyUpload.mutate(id, { onSuccess: () => setFilesOpen(false), onError: (e) => toastError('Could not apply', e.message) });
  const accounts = [applied(u?.tb) && `TB ${applied(u?.tb)}`, applied(u?.sales) && `Sales ${applied(u?.sales)}`].filter(Boolean).join(' · ');

  const items: ActionItem[] = [
    { heading: true, label: 'Accounts: trial balance and client sales', hint: accounts || 'Nothing yet' },
    { label: 'Import Tally / Zoho Books Excel', Icon: Upload, onSelect: pick('accounts') },
    'separator',
    { heading: true, label: 'Salaries and hours', hint: applied(u?.timesheet) ?? 'Nothing yet' },
    { label: 'Import entomo Excel', Icon: Upload, onSelect: pick('entomo') },
    'separator',
    { label: 'Files this month', Icon: FileStack, hint: String(files.length), onSelect: () => setFilesOpen(true) },
  ];

  return (
    <>
      {PICKS.map((p) => (
        <input
          key={p.key}
          ref={(el) => {
            inputs.current[p.key] = el;
          }}
          type="file"
          accept={p.accept}
          className="hidden"
          aria-label={p.label}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) send(p, f);
            e.target.value = '';
          }}
        />
      ))}
      <ActionMenu
        label="Upload data"
        align="start"
        trigger={
          <Button size="sm" variant="secondary" disabled={busy}>
            <Upload size={14} strokeWidth={1.8} aria-hidden />
            {busy ? 'Uploading…' : 'Upload data'}
            <ChevronDown size={14} strokeWidth={1.6} aria-hidden />
          </Button>
        }
        items={items}
      />
      <Modal open={filesOpen} onOpenChange={setFilesOpen} title={`Files for ${monthLabel(month)}`} sub="Every file uploaded this month, newest first. A file not applied yet can be applied here.">
        <FilesThisMonth files={files} month={month} onApply={apply} />
      </Modal>
    </>
  );
}
