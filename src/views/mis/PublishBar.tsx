'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { ActionMenu } from '@/components/ui/action-menu';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { Chip } from '@/components/ui/spectrum-chip';
import { useDraftMonth, useMisActions, useMisVersions } from '@/hooks/use-mis';
import { fileNameFrom, saveBlob } from '@/lib/document-downloads/client';
import { useMisViews } from '@/hooks/use-mis-views';
import { exportQuery } from '@/lib/mis/views';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { monthLabel } from './format';
import { SendDialog } from './send/SendDialog';

/**
 * The page header's status and Export menu (wireframe 1): Draft or Published vN, and "Export ▾"
 * (owner, 1 Dec 2026: "in export option there should be 2 options, 1 is pdf and another is excel").
 * The menu offers the PDF, the Excel report or both. Each opens one dialog: "Download vN" downloads
 * the latest version as it is, for anyone who can read the book, and "Save as vN+1 and download"
 * (the book's manager or an admin, only when no check fails) freezes the month as its next version
 * first. Both files draw each section the way this viewer's dashboard does (`useMisViews`).
 */

export type ExportFormat = 'pdf' | 'excel' | 'both';

const FORMAT_NAME: Record<ExportFormat, string> = { pdf: 'PDF', excel: 'Excel', both: 'PDF and Excel' };
const DOWNLOADING: Record<ExportFormat, string> = {
  pdf: 'The PDF is downloading.',
  excel: 'The Excel report is downloading.',
  both: 'The PDF and the Excel report are downloading.',
};

/** The export route's address for one file of a version. */
function exportHref(bookId: string, versionId: string, kind: 'pdf' | 'report', query: string): string {
  return `/api/mis/books/${bookId}/export?kind=${kind}&version=${versionId}&${query}`;
}

/**
 * Fetches each file and saves it under the name the server gives (`fileNameFrom`, `saveBlob`).
 * Plain link clicks would navigate the page, and a second click within a moment cancels the first,
 * so "both" lost the PDF; fetching also lets a failure show as a message, not as a page of JSON.
 */
async function downloadVersion(bookId: string, versionId: string, format: ExportFormat, query: string): Promise<void> {
  const kinds: Array<'pdf' | 'report'> = format === 'both' ? ['pdf', 'report'] : [format === 'pdf' ? 'pdf' : 'report'];
  for (const kind of kinds) {
    const res = await fetch(exportHref(bookId, versionId, kind, query));
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(`The ${kind === 'pdf' ? 'PDF' : 'Excel report'} could not be made (${body.error ?? res.status}).`);
    }
    saveBlob(await res.blob(), fileNameFrom(res.headers.get('Content-Disposition'), kind === 'pdf' ? 'MIS report.pdf' : 'MIS report.xlsx'));
  }
}

export function PublishBar({ bookId, month }: { bookId: string; month: string }) {
  const draft = useDraftMonth(bookId, month);
  const versions = useMisVersions(bookId, month);
  const actions = useMisActions(bookId, month);
  const { views, charts, currency } = useMisViews();
  const query = exportQuery(views, charts, currency);
  const [format, setFormat] = useState<ExportFormat | null>(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const latest = versions.data?.[0];
  const d = draft.data;
  if (!d) return null;

  const why = !d.manages ? "Only the MIS's manager exports" : !d.publishable ? 'Fix or explain the failing checks first' : null;
  const canPublish = !why;
  const next = latest ? latest.seq + 1 : 1;
  const close = () => {
    setFormat(null);
    setNote('');
  };
  const downloadLatest = () => {
    if (!latest || !format) return;
    downloadVersion(bookId, latest.id, format, query).catch((e: Error) => toastError('Download failed', e.message));
    toastSuccess(`Downloading ${monthLabel(month)} v${latest.seq}`, DOWNLOADING[format]);
    close();
  };
  const saveAndDownload = () => {
    if (!format) return;
    const chosen = format;
    actions.publish.mutate(note, {
      onSuccess: (v) => {
        close();
        toastSuccess(`Exported ${monthLabel(month)} v${v.seq}`, DOWNLOADING[chosen]);
        downloadVersion(bookId, v.id, chosen, query).catch((e: Error) => toastError('Download failed', e.message));
      },
      onError: (e) => toastError('Could not export', e.message),
    });
  };
  const choose = (f: ExportFormat) => () => setFormat(f);
  const nothingToExport = !latest && !canPublish;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {latest ? <Chip tone="ok">{`Published v${latest.seq}`}</Chip> : <Chip tone="idle">Draft</Chip>}
      {nothingToExport ? (
        <Button size="sm" disabled title={why ?? undefined}>
          Export
          <ChevronDown size={14} strokeWidth={1.6} aria-hidden />
        </Button>
      ) : (
        <ActionMenu
          label="Export"
          align="end"
          trigger={
            <Button size="sm" title={why ?? undefined}>
              Export
              <ChevronDown size={14} strokeWidth={1.6} aria-hidden />
            </Button>
          }
          items={[
            { label: 'Export as PDF', onSelect: choose('pdf') },
            { label: 'Export as Excel', onSelect: choose('excel') },
            { label: 'Export both (PDF + Excel)', onSelect: choose('both') },
          ]}
        />
      )}
      {latest && d.manages ? (
        <Button size="sm" variant="secondary" onClick={() => setSending(true)}>
          Send email
        </Button>
      ) : null}
      {why && d.manages ? <span className="text-[12.5px] text-ink-muted">{why}</span> : null}
      {latest ? <SendDialog bookId={bookId} month={month} versionId={latest.id} seq={latest.seq} open={sending} onOpenChange={setSending} /> : null}
      <Modal
        open={format !== null}
        onOpenChange={(o) => (o ? null : close())}
        title={`Export ${monthLabel(month)} as ${format ? FORMAT_NAME[format] : ''}`}
        sub={
          canPublish
            ? `Save as v${next} freezes this month and downloads it.${latest ? ` Download v${latest.seq} gives the latest version as it is.` : ''}`
            : latest
              ? `Downloads v${latest.seq}, the latest published version.`
              : undefined
        }
        footer={
          <>
            {latest ? (
              <Button variant={canPublish ? 'secondary' : 'default'} onClick={downloadLatest} disabled={actions.publish.isPending}>
                {`Download v${latest.seq}`}
              </Button>
            ) : null}
            {canPublish ? (
              <Button onClick={saveAndDownload} disabled={actions.publish.isPending}>
                {actions.publish.isPending ? 'Saving…' : `Save as v${next} and download`}
              </Button>
            ) : null}
          </>
        }
      >
        {canPublish ? (
          <label className="flex flex-col gap-1 text-[13px] font-medium text-ink">
            What changed (optional)
            <input value={note} onChange={(e) => setNote(e.target.value)} className="h-control-md rounded-md border-1.5 border-line-strong bg-surface-raised px-2.5 text-[14px]" />
          </label>
        ) : (
          <p className="text-[13px] text-ink-muted">{`${why}, so a new version cannot be saved here.`}</p>
        )}
      </Modal>
    </div>
  );
}
