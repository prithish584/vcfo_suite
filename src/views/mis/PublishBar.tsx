'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { Chip } from '@/components/ui/spectrum-chip';
import { useDraftMonth, useMisActions, useMisVersions } from '@/hooks/use-mis';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { monthLabel } from './format';
import { SendDialog } from './send/SendDialog';

/**
 * The page header's status and Export button (wireframe 1): Draft or Published vN, and "Export"
 * (owner, 1 Dec 2026: was "Update"), which freezes the month as its next version and downloads its
 * Excel report straight away. The "Excel report" link downloads the latest version again. Only the
 * book's manager (or an admin) exports, and only when no check fails; otherwise the button says why.
 */

/** Starts the browser download of a version's Excel report without leaving the page. */
function downloadReport(bookId: string, versionId: string) {
  const a = document.createElement('a');
  a.href = `/api/mis/books/${bookId}/export?kind=report&version=${versionId}`;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
export function PublishBar({ bookId, month }: { bookId: string; month: string }) {
  const draft = useDraftMonth(bookId, month);
  const versions = useMisVersions(bookId, month);
  const actions = useMisActions(bookId, month);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const latest = versions.data?.[0];
  const d = draft.data;
  if (!d) return null;

  const why = !d.manages ? "Only the MIS's manager exports" : !d.publishable ? 'Fix or explain the failing checks first' : null;
  const exportNow = () =>
    actions.publish.mutate(note, {
      onSuccess: (v) => {
        setOpen(false);
        setNote('');
        toastSuccess(`Exported ${monthLabel(month)} v${v.seq}`, 'The Excel report is downloading.');
        downloadReport(bookId, v.id);
      },
      onError: (e) => toastError('Could not export', e.message),
    });

  return (
    <div className="flex flex-wrap items-center gap-2">
      {latest ? <Chip tone="ok">{`Published v${latest.seq}`}</Chip> : <Chip tone="idle">Draft</Chip>}
      <Button size="sm" disabled={Boolean(why)} title={why ?? undefined} onClick={() => setOpen(true)}>
        Export
      </Button>
      {latest && d.manages ? (
        <Button size="sm" variant="secondary" onClick={() => setSending(true)}>
          Send email
        </Button>
      ) : null}
      {latest ? (
        <a className="text-[12.5px] font-medium text-brand-text underline-offset-2 hover:underline" href={`/api/mis/books/${bookId}/export?kind=report&version=${latest.id}`}>
          Excel report
        </a>
      ) : null}
      {why && d.manages ? <span className="text-[12.5px] text-ink-muted">{why}</span> : null}
      {latest ? <SendDialog bookId={bookId} month={month} versionId={latest.id} seq={latest.seq} open={sending} onOpenChange={setSending} /> : null}
      <Modal
        open={open}
        onOpenChange={setOpen}
        title={`Export ${monthLabel(month)}`}
        sub={`Saves this month as v${latest ? latest.seq + 1 : 1} and downloads its Excel report.${latest ? ` v${latest.seq} stays in Versions.` : ''}`}
        footer={
          <Button onClick={exportNow} disabled={actions.publish.isPending}>
            {actions.publish.isPending ? 'Exporting…' : 'Export'}
          </Button>
        }
      >
        <label className="flex flex-col gap-1 text-[13px] font-medium text-ink">
          What changed (optional)
          <input value={note} onChange={(e) => setNote(e.target.value)} className="h-control-md rounded-md border-1.5 border-line-strong bg-surface-raised px-2.5 text-[14px]" />
        </label>
      </Modal>
    </div>
  );
}
