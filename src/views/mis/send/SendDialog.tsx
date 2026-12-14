'use client';

import { useEffect, useMemo, useState } from 'react';
import { RecipientRow, type Recipient } from '@/components/email/RecipientRow';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker, focusFill } from '@/lib/submit-block';
import { SpectrumTabs } from '@/components/ui/spectrum-tabs';
import { useDraftMonth, useMisActions, useMisSendPreview, useMisSends, useMisVersion, waitForMisSend } from '@/hooks/use-mis';
import { useMisViews } from '@/hooks/use-mis-views';
import { misEmailSubject } from '@/lib/mis/format';
import type { EmailRecipient } from '@/lib/mis/model';
import { chartsParam, viewsParam } from '@/lib/mis/views';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { INPUT, LABEL } from '../ui';
import { EditEmailPanel, useEmailEdits } from './EditEmailPanel';

/**
 * Send email (owner, 2 Dec 2026: the dashboard snapshot email): one published version, from the
 * sender's own Outlook, to the people in To, Cc and Bcc. The settings are on the left and the email
 * exactly as it will be sent is on the right, as in Receivables' summary dialog. "Same as last
 * time" fills the people from the book's last successful send. The email is design B
 * (`src/lib/mis/email.ts`); the PDF and the Excel report draw the dashboard as this viewer's screen
 * does and are attached unless unticked. Per-person salaries are never in the email.
 *
 * The Edit email tab (owner, 10 Dec 2026: "anyone can change what they want to send") changes the
 * greeting, sign-off, figures, sections and decision notes. "Save these choices" keeps them for the
 * client's next months (`MisSettings.emailTemplate`).
 */

const asRows = (list: EmailRecipient[]): Recipient[] => list.map((r) => ({ name: r.name ?? '', email: r.email }));

/** A value that follows its source after a pause, so typing does not ask for a preview on every key. */
function useSettled<T>(value: T, delayMs = 500): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}

export function SendDialog({
  bookId,
  month,
  versionId,
  seq,
  report = false,
  open,
  onOpenChange,
  preset,
}: {
  bookId: string;
  month: string;
  /** A published version; or `report` for a month under the close, sent as it stands (owner, 7 Dec 2026). */
  versionId?: string;
  seq?: number;
  report?: boolean;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  preset?: { to: EmailRecipient[]; cc: EmailRecipient[]; bcc: EmailRecipient[] } | null;
}) {
  const sends = useMisSends(open ? bookId : null);
  const version = useMisVersion(open && versionId ? versionId : null);
  const draft = useDraftMonth(open && report ? bookId : null, month);
  const source = report ? { month } : { versionId };
  const snapshot = report ? draft.data?.snapshot : version.data?.snapshot;
  const actions = useMisActions(bookId, month);
  const { views, charts } = useMisViews();
  const [tab, setTab] = useState<'people' | 'edit'>('people');
  const [to, setTo] = useState<Recipient[]>([]);
  const [cc, setCc] = useState<Recipient[]>([]);
  const [bcc, setBcc] = useState<Recipient[]>([]);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [attachPdf, setAttachPdf] = useState(true);
  const [attachExcel, setAttachExcel] = useState(true);
  const [busy, setBusy] = useState(false);
  const [needsOutlook, setNeedsOutlook] = useState(false);
  const edit = useEmailEdits(open, snapshot ?? null, sends.data?.template ?? null, sends.isSuccess);

  useEffect(() => {
    if (!open) return;
    setTo(asRows(preset?.to ?? []));
    setCc(asRows(preset?.cc ?? []));
    setBcc(asRows(preset?.bcc ?? []));
    setNeedsOutlook(false);
    setTab('people');
  }, [open, preset]);
  useEffect(() => {
    if (snapshot) setSubject(misEmailSubject(snapshot));
  }, [snapshot]);

  const last = sends.data?.last ?? null;
  const contacts = useMemo(() => {
    const seen = new Map<string, Recipient>();
    for (const s of sends.data?.sends ?? []) for (const r of [...s.toList, ...s.ccList, ...s.bccList]) if (!seen.has(r.email)) seen.set(r.email, { name: r.name ?? '', email: r.email });
    return [...seen.values()];
  }, [sends.data]);

  const drawn = { views: viewsParam(views), charts: chartsParam(charts) || undefined };
  const settledMessage = useSettled(message.trim());
  const settledEdits = useSettled(edit.edits);
  const preview = useMisSendPreview(bookId, open ? { ...source, message: settledMessage || undefined, ...drawn, attached: attachPdf || attachExcel, edits: settledEdits } : null);

  const send = async () => {
    setBusy(true);
    try {
      const { sendId } = await actions.sendMis.mutateAsync({
        ...source,
        to,
        cc,
        bcc,
        subject: subject.trim() || undefined,
        message: message.trim() || undefined,
        ...drawn,
        attachPdf,
        attachExcel,
        edits: edit.edits,
        saveTemplate: edit.save && edit.differsFromSaved,
      });
      const outcome = await waitForMisSend(bookId, sendId);
      if (outcome.status === 'failed') toastError('The email was not sent', outcome.error ?? undefined);
      else {
        toastSuccess(outcome.status === 'sent' ? `Sent to ${to.length + cc.length + bcc.length} people` : 'Sending; the Sent tab shows when it is done');
        onOpenChange(false);
      }
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === 'outlook_not_connected' || code === 'outlook_reconnect') setNeedsOutlook(true);
      toastError('Could not send', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const connectHref = typeof window === 'undefined' ? '/api/outlook/connect' : `/api/outlook/connect?return=${encodeURIComponent(window.location.pathname + window.location.search)}`;
  const orgName = snapshot?.orgName ?? 'this client';
  // Why Send is off. The MIS still loading is only a wait, so it has no line. The reason opens the
  // Recipients tab and moves to the To box.
  const blocker = firstBlocker([
    {
      when: to.length === 0,
      reason: 'Add someone in To',
      to: () => {
        setTab('people');
        window.setTimeout(() => focusFill('mis-rcpt-to'), 0);
      },
    },
  ]);

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Send MIS email"
      sub={report ? 'This month as it stands, from your Outlook' : `Version ${seq}, from your Outlook`}
      size="xl"
      flush
      className="max-w-[1180px]"
      footer={
        <>
          <label className="mr-auto flex items-center gap-1.5 text-[13px] text-ink-2">
            <input type="checkbox" checked={edit.save} onChange={() => edit.setSave(!edit.save)} />
            Save these email choices for {orgName}&rsquo;s next months
          </label>
          <SubmitBlockNote id="mis-send-why" blocker={blocker} />
          <Button onClick={send} disabled={Boolean(blocker) || busy || !snapshot} aria-describedby={blocker ? 'mis-send-why' : undefined}>
            {busy ? 'Sending…' : 'Send'}
          </Button>
        </>
      }
    >
      <div className="grid md:grid-cols-[400px_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col border-b border-line-soft text-[13px] md:border-b-0 md:border-r">
          <SpectrumTabs
            variant="underline"
            label="Send settings"
            className="px-4"
            value={tab}
            onChange={(k) => setTab(k as 'people' | 'edit')}
            items={[
              { key: 'people', label: 'Recipients' },
              { key: 'edit', label: 'Edit email', count: edit.changes ? `${edit.changes} ${edit.changes === 1 ? 'change' : 'changes'}` : undefined },
            ]}
          />
          <div hidden={tab !== 'people'} className="flex flex-col gap-3 p-4">
            {needsOutlook ? (
              <p className="text-danger">
                Your Outlook is not connected.{' '}
                <a className="underline" href={connectHref}>
                  Connect Outlook
                </a>
                , then send again.
              </p>
            ) : null}
            <div className="flex items-center justify-between">
              <span className="text-[12.5px] font-medium text-ink-2">Recipients</span>
              {last ? (
                <Button size="sm" variant="quiet" onClick={() => (setTo(asRows(last.to)), setCc(asRows(last.cc)), setBcc(asRows(last.bcc)))}>
                  Same as last time
                </Button>
              ) : null}
            </div>
            <div className="rounded-md border border-line px-2">
              <RecipientRow idPrefix="mis" field="to" label="To" people={to} contacts={contacts} onChange={setTo} />
              <RecipientRow idPrefix="mis" field="cc" label="Cc" people={cc} contacts={contacts} onChange={setCc} />
              <RecipientRow idPrefix="mis" field="bcc" label="Bcc" people={bcc} contacts={contacts} onChange={setBcc} />
            </div>
            <label className={LABEL}>
              Subject
              <input className={INPUT} value={subject} maxLength={250} onChange={(e) => setSubject(e.target.value)} />
            </label>
            <label className={LABEL}>
              Message (optional)
              <textarea
                className={`${INPUT} h-24 py-2`}
                maxLength={4000}
                value={message}
                placeholder="Shown under the greeting, above the decision notes."
                onChange={(e) => setMessage(e.target.value)}
              />
            </label>
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1 text-[12.5px] font-medium text-ink-2">Attachments</legend>
              <label className="flex items-center gap-1.5 text-ink">
                <input type="checkbox" checked={attachPdf} onChange={() => setAttachPdf((v) => !v)} />
                Attach PDF
              </label>
              <label className="flex items-center gap-1.5 text-ink">
                <input type="checkbox" checked={attachExcel} onChange={() => setAttachExcel((v) => !v)} />
                Attach Excel
              </label>
            </fieldset>
            <p className="text-[12.5px] text-ink-muted">Files match your screen; no per-person salaries.</p>
          </div>
          <div hidden={tab !== 'edit'} className="p-4">
            <EditEmailPanel edit={edit} snapshot={snapshot ?? null} />
          </div>
        </div>
        <div className="flex min-w-0 flex-col bg-surface-sunken p-3">
          <div className="mb-2 flex items-center justify-between text-[12.5px] text-ink-muted">
            <span>Preview, as it will be sent</span>
            {preview.isFetching ? <span aria-live="polite">Updating…</span> : null}
          </div>
          {preview.data ? (
            // The email is a whole HTML document with its own styles, so it is shown in a frame that runs no script.
            <iframe title="Email preview" sandbox="" srcDoc={preview.data.html} className="h-[62vh] min-h-[360px] w-full rounded-md border border-line-strong bg-surface-raised" />
          ) : (
            <p role={preview.isError ? 'alert' : undefined} className={`rounded-md border border-line bg-surface-raised p-4 text-[13px] ${preview.isError ? 'text-danger' : 'text-ink-muted'}`}>
              {preview.isError ? 'The preview could not be made. You can still send the email.' : 'Drawing the preview…'}
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}
