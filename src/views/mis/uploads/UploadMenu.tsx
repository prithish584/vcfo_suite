'use client';

import { useRef, useState } from 'react';
import { ChevronDown, FileStack, Upload } from 'lucide-react';
import { ActionMenu, type ActionItem } from '@/components/ui/action-menu';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { misErrorText, misUploadErrorText, useDraftMonth, useMisActions, useMisUploads } from '@/hooks/use-mis';
import type { SkippedFileDto, StagedUploadDto, UploadDto } from '@/lib/mis/wire';
import { toastError, toastInfo } from '@/lib/toast-errors';
import { monthLabel } from '../format';
import { FilesThisMonth } from './FilesThisMonth';

/**
 * "Upload data" in the MIS header. Two imports, one per platform the month's files come from
 * (owner, 2 Dec 2026):
 *
 *  - **Import Tally / Zoho Books Excel**: the accounts files. The server works out what each file is
 *    (`stageAccountsUpload`): a Tally Trial Balance becomes the month's trial balance; a Tally Sales
 *    Register or a Zoho Books Sales by Customer export becomes its client revenue. A Zoho Books
 *    trial balance is recognised and refused for now with a clear message. The trial balance and
 *    the sales file can be picked together.
 *  - **Import entomo Excel**: salaries and hours per client. entomo gives them as two files, the pay
 *    register and the day-by-day "Timesheet Comprehensive" export, so the file window takes both
 *    together (owner, 3 Dec 2026). One file still works: the older single Cost-Centre TimeSheet
 *    Allocation sheet.
 *  - Files this month opens the month's uploads, where a staged file can be applied.
 *
 * Both file windows follow one rule. One file goes up as `file`, two as `file` and `file2`, and one
 * zip goes up as `file` alone and is opened by the server. More than two files, or a zip beside
 * other files, is refused before sending. A zip may hold any of the month's files (trial balance,
 * sales file, pay register, timesheets) whichever import it is sent from; the server sorts them.
 *
 * Each import names the month's applied files. One import can stage several uploads, each for its
 * own month: the answer carries the first at the top and the rest in `others`, and `onStaged` gets
 * them as one list for the Dashboard to show with Discard and Apply. Files in a zip that could not
 * be used come back in `skipped`; they are named in one toast and handed on with the staged uploads, so the
 * Dashboard can keep them on screen.
 */

type Pick = { key: string; kind: 'accounts' | 'timesheet'; accept: string; label: string };

const PICKS: Pick[] = [
  { key: 'accounts', kind: 'accounts', accept: '.xlsx,.xls,.csv,.zip', label: 'Choose the Tally or Zoho Books files, or one zip holding them' },
  { key: 'entomo', kind: 'timesheet', accept: '.xlsx,.xls,.zip', label: 'Choose the entomo pay register and timesheet files together, or one zip holding them' },
];

const applied = (u: UploadDto | null | undefined) => (u ? `✓ ${u.fileName}` : null);

export function UploadMenu({ bookId, month, onStaged }: { bookId: string; month: string; onStaged: (staged: StagedUploadDto[], skipped: SkippedFileDto[]) => void }) {
  const draft = useDraftMonth(bookId, month);
  const uploads = useMisUploads(bookId, month);
  const actions = useMisActions(bookId, month);
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});
  const [filesOpen, setFilesOpen] = useState(false);
  const busy = actions.upload.isPending;
  const u = draft.data?.uploads;
  const files = uploads.data ?? [];

  const send = (p: Pick, picked: File[]) => {
    // One zip goes up alone and the server opens it; a zip beside other files, or a third file, is refused here.
    const zips = picked.filter((f) => /\.zip$/i.test(f.name)).length;
    if (picked.length > 2 || (zips > 0 && picked.length > 1)) return toastError(zips ? 'A zip goes up on its own' : 'Too many files', misErrorText('too_many_files'));
    actions.upload.mutate(
      { kind: p.kind, files: picked, month },
      {
        onSuccess: ({ others = [], skipped = [], ...first }) => {
          if (skipped.length) {
            const left = `${skipped.length} ${skipped.length === 1 ? 'file' : 'files'}${zips ? ' in the zip' : ''} ${skipped.length === 1 ? 'was' : 'were'} left out`;
            toastInfo(left, skipped.map((f) => `${f.fileName}: ${misErrorText(f.error)}`).join(' '));
          }
          onStaged([first, ...others], skipped);
        },
        onError: (e) => toastError(picked.length > 1 ? 'The files could not be read' : 'The file could not be read', misUploadErrorText(e, month)),
      },
    );
  };
  const pick = (key: string) => () => inputs.current[key]?.click();
  const apply = (id: string) => actions.applyUpload.mutate(id, { onSuccess: () => setFilesOpen(false), onError: (e) => toastError('Could not apply', e.message) });
  // A month read from the two entomo files names both of them.
  const timesheet = u?.timesheet ? `✓ ${u.timesheet.stats.files?.length ? u.timesheet.stats.files.join(' + ') : u.timesheet.fileName}` : null;
  const accounts = [applied(u?.tb) && `TB ${applied(u?.tb)}`, applied(u?.sales) && `Sales ${applied(u?.sales)}`].filter(Boolean).join(' · ');

  const items: ActionItem[] = [
    { heading: true, label: 'Accounts: trial balance and client sales', hint: accounts || 'Nothing yet' },
    { label: 'Import Tally / Zoho Books Excel', Icon: Upload, hint: 'One or two files, or one zip', onSelect: pick('accounts') },
    'separator',
    { heading: true, label: 'Salaries and hours', hint: timesheet ?? 'Nothing yet' },
    { label: 'Import entomo Excel', Icon: Upload, hint: 'Both files, or one zip', onSelect: pick('entomo') },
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
          multiple
          className="hidden"
          aria-label={p.label}
          onChange={(e) => {
            const picked = Array.from(e.target.files ?? []);
            if (picked.length) send(p, picked);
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
