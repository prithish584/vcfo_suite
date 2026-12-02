'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/spectrum-chip';
import { useDraftMonth, useMisActions, useMisVersions } from '@/hooks/use-mis';
import { fileNameFrom, saveBlob } from '@/lib/document-downloads/client';
import { useMisViews } from '@/hooks/use-mis-views';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { ExportDialog, type ExportFormat } from './ExportDialog';
import { monthLabel } from './format';
import { SendDialog } from './send/SendDialog';

/**
 * The page header's status and Export button (wireframe 1): Draft or Published vN, and "Export".
 * Export opens the Export panel (`ExportDialog`, owner, 2 Dec 2026): the user picks each section's
 * chart view and chart type, starting from what the dashboard shows, and the format (the PDF, the
 * Excel report or both). "Download vN" downloads the latest version as it is, for anyone who can
 * read the book, and "Save as vN+1 and download" (the book's manager or an admin, only when no
 * check fails) freezes the month as its next version first. Both files draw each section the way
 * the panel says.
 */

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
  const { views, charts } = useMisViews();
  const [exporting, setExporting] = useState(false);
  const [sending, setSending] = useState(false);
  const latest = versions.data?.[0];
  const d = draft.data;
  if (!d) return null;

  const why = !d.manages ? "Only the MIS's manager exports" : !d.publishable ? 'Fix or explain the failing checks first' : null;
  const canPublish = !why;
  const next = latest ? latest.seq + 1 : 1;
  const downloadLatest = (format: ExportFormat, query: string) => {
    if (!latest) return;
    downloadVersion(bookId, latest.id, format, query).catch((e: Error) => toastError('Download failed', e.message));
    toastSuccess(`Downloading ${monthLabel(month)} v${latest.seq}`, DOWNLOADING[format]);
    setExporting(false);
  };
  const saveAndDownload = (format: ExportFormat, query: string, note: string) => {
    actions.publish.mutate(note, {
      onSuccess: (v) => {
        setExporting(false);
        toastSuccess(`Exported ${monthLabel(month)} v${v.seq}`, DOWNLOADING[format]);
        downloadVersion(bookId, v.id, format, query).catch((e: Error) => toastError('Download failed', e.message));
      },
      onError: (e) => toastError('Could not export', e.message),
    });
  };
  const nothingToExport = !latest && !canPublish;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {latest ? <Chip tone="ok">{`Published v${latest.seq}`}</Chip> : <Chip tone="idle">Draft</Chip>}
      <Button size="sm" disabled={nothingToExport} title={why ?? undefined} onClick={() => setExporting(true)}>
        Export
      </Button>
      {latest && d.manages ? (
        <Button size="sm" variant="secondary" onClick={() => setSending(true)}>
          Send email
        </Button>
      ) : null}
      {why && d.manages ? <span className="text-[12.5px] text-ink-muted">{why}</span> : null}
      {latest ? <SendDialog bookId={bookId} month={month} versionId={latest.id} seq={latest.seq} open={sending} onOpenChange={setSending} /> : null}
      {exporting ? (
        <ExportDialog
          onOpenChange={(o) => setExporting(o)}
          monthName={monthLabel(month)}
          initialViews={views}
          initialCharts={charts}
          latestSeq={latest?.seq}
          next={next}
          why={why}
          saving={actions.publish.isPending}
          onDownload={downloadLatest}
          onSave={saveAndDownload}
        />
      ) : null}
    </div>
  );
}
