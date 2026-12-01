'use client';

import { useRef, useState } from 'react';
import { ChevronDown, FileStack, RefreshCw, Upload } from 'lucide-react';
import { ActionMenu, type ActionItem } from '@/components/ui/action-menu';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useDraftMonth, useMisActions, useMisUploads } from '@/hooks/use-mis';
import type { StagedUploadDto, UploadDto } from '@/lib/mis/wire';
import { toastError } from '@/lib/toast-errors';
import { monthLabel } from '../format';
import { FilesThisMonth } from './FilesThisMonth';

/**
 * "Upload data" in the MIS header (owner, 1 Dec 2026: the "Data for <month>" card did not look
 * good; the buttons moved to the top). One menu holds every way a month's files come in, grouped
 * by kind, each group naming the month's applied file:
 *
 *  - Timesheet: Upload entomo, Upload Zoho export (the same sheet exported from Zoho, `source:
 *    'zoho'`), Sync from Zoho (says it is not set up until a Zoho source is).
 *  - Trial balance: Upload Tally.
 *  - Client revenue: Upload Tally sales register or Upload Zoho sales export (one reader tells them
 *    apart, src/lib/mis/sales/parse-client-revenue.ts).
 *  - Files this month opens the month's uploads, where a staged file can be applied.
 *
 * What a file holds (Discard or Apply) is shown on the Dashboard by `onStaged`.
 */

type Kind = 'tb' | 'timesheet' | 'sales';
type Pick = { key: string; kind: Kind; source?: 'upload' | 'zoho'; accept: string; label: string };

const PICKS: Pick[] = [
  { key: 'entomo', kind: 'timesheet', source: 'upload', accept: '.xlsx,.xls', label: 'Choose entomo report' },
  { key: 'zoho-ts', kind: 'timesheet', source: 'zoho', accept: '.xlsx,.xls', label: 'Choose Zoho export' },
  { key: 'tally-tb', kind: 'tb', accept: '.xlsx,.xls', label: 'Choose Tally trial balance' },
  { key: 'tally-sales', kind: 'sales', accept: '.xlsx,.xls', label: 'Choose Tally sales register' },
  { key: 'zoho-sales', kind: 'sales', accept: '.xlsx,.xls,.csv', label: 'Choose Zoho Books sales export' },
];

const applied = (u: UploadDto | null | undefined) => (u ? `✓ ${u.fileName}` : 'Nothing yet');

export function UploadMenu({ bookId, month, onStaged }: { bookId: string; month: string; onStaged: (staged: StagedUploadDto) => void }) {
  const draft = useDraftMonth(bookId, month);
  const uploads = useMisUploads(bookId, month);
  const actions = useMisActions(bookId, month);
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});
  const [filesOpen, setFilesOpen] = useState(false);
  const busy = actions.upload.isPending || actions.syncZoho.isPending;
  const u = draft.data?.uploads;
  const files = uploads.data ?? [];

  const send = (p: Pick, file: File) =>
    actions.upload.mutate(
      { kind: p.kind, file, month: p.kind === 'tb' ? undefined : month, source: p.kind === 'timesheet' ? p.source : undefined },
      { onSuccess: onStaged, onError: (e) => toastError('The file could not be read', e.message) },
    );
  const sync = () =>
    actions.syncZoho.mutate(undefined, {
      onSuccess: onStaged,
      onError: (e) => {
        const code = (e as { code?: string }).code;
        toastError(code === 'zoho_not_set_up' || code === 'zoho_source_not_ready' ? 'Zoho sync is not ready' : 'Could not sync from Zoho', e.message);
      },
    });
  const pick = (key: string) => () => inputs.current[key]?.click();
  const apply = (id: string) => actions.applyUpload.mutate(id, { onSuccess: () => setFilesOpen(false), onError: (e) => toastError('Could not apply', e.message) });

  const items: ActionItem[] = [
    { heading: true, label: 'Timesheet', hint: applied(u?.timesheet) },
    { label: 'Upload entomo', Icon: Upload, onSelect: pick('entomo') },
    { label: 'Upload Zoho export', Icon: Upload, onSelect: pick('zoho-ts') },
    { label: 'Sync from Zoho', Icon: RefreshCw, hint: 'Coming later', onSelect: sync },
    'separator',
    { heading: true, label: 'Trial balance', hint: applied(u?.tb) },
    { label: 'Upload Tally', Icon: Upload, onSelect: pick('tally-tb') },
    'separator',
    { heading: true, label: 'Client revenue', hint: applied(u?.sales) },
    { label: 'Upload Tally sales register', Icon: Upload, onSelect: pick('tally-sales') },
    { label: 'Upload Zoho sales export', Icon: Upload, onSelect: pick('zoho-sales') },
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
