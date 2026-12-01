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
 * The page header's status and Update button (wireframe 1): Draft or Published vN, and "Update",
 * which freezes the month as its next version. Only the book's manager (or an admin) publishes,
 * and only when no check fails; otherwise the button says why it is off.
 */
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

  const why = !d.manages ? "Only the MIS's manager publishes" : !d.publishable ? 'Fix or explain the failing checks first' : null;
  const publish = () =>
    actions.publish.mutate(note, {
      onSuccess: (v) => {
        setOpen(false);
        setNote('');
        toastSuccess(`Published ${monthLabel(month)} v${v.seq}`);
      },
      onError: (e) => toastError('Could not publish', e.message),
    });

  return (
    <div className="flex flex-wrap items-center gap-2">
      {latest ? <Chip tone="ok">{`Published v${latest.seq}`}</Chip> : <Chip tone="idle">Draft</Chip>}
      <Button size="sm" disabled={Boolean(why)} title={why ?? undefined} onClick={() => setOpen(true)}>
        Update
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
        title={`Publish ${monthLabel(month)}`}
        sub={latest ? `This becomes v${latest.seq + 1}. v${latest.seq} stays in Versions.` : 'This becomes v1.'}
        footer={
          <Button onClick={publish} disabled={actions.publish.isPending}>
            Publish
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
