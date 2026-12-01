'use client';

import { useEffect, useMemo, useState } from 'react';
import { RecipientRow, type Recipient } from '@/components/email/RecipientRow';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useMisActions, useMisSends, useMisVersion, waitForMisSend, type MisSendInput } from '@/hooks/use-mis';
import { misEmailSubject } from '@/lib/mis/format';
import type { EmailRecipient } from '@/lib/mis/model';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { INPUT, LABEL } from '../ui';

/**
 * Send email (docs/specs/mis/WIREFRAMES.md, sections 6 and 7): one published version, from the
 * sender's own Outlook, to the people in To, Cc and Bcc. "Same as last time" fills them from the
 * book's last successful send. The parts ticked go into the body; the MIS pack is attached as
 * Excel unless unticked. Per-person salaries are never in the email.
 */

type Parts = MisSendInput['parts'];
const PARTS: Array<{ key: keyof Parts; label: string }> = [
  { key: 'kpis', label: 'KPIs' },
  { key: 'lines', label: 'Service lines' },
  { key: 'customers', label: 'Top customers' },
  { key: 'notes', label: 'CFO notes' },
  { key: 'salary', label: 'Salary totals' },
];

const asRows = (list: EmailRecipient[]): Recipient[] => list.map((r) => ({ name: r.name ?? '', email: r.email }));

export function SendDialog({ bookId, month, versionId, seq, open, onOpenChange, preset }: { bookId: string; month: string; versionId: string; seq: number; open: boolean; onOpenChange: (v: boolean) => void; preset?: { to: EmailRecipient[]; cc: EmailRecipient[]; bcc: EmailRecipient[] } | null }) {
  const sends = useMisSends(open ? bookId : null);
  const version = useMisVersion(open ? versionId : null);
  const actions = useMisActions(bookId, month);
  const [to, setTo] = useState<Recipient[]>([]);
  const [cc, setCc] = useState<Recipient[]>([]);
  const [bcc, setBcc] = useState<Recipient[]>([]);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [parts, setParts] = useState<Parts>({ kpis: true, lines: true, customers: true, notes: true, salary: false });
  const [attachPack, setAttachPack] = useState(true);
  const [busy, setBusy] = useState(false);
  const [needsOutlook, setNeedsOutlook] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTo(asRows(preset?.to ?? []));
    setCc(asRows(preset?.cc ?? []));
    setBcc(asRows(preset?.bcc ?? []));
    setNeedsOutlook(false);
  }, [open, preset]);
  useEffect(() => {
    if (version.data) setSubject(misEmailSubject(version.data.snapshot));
  }, [version.data]);

  const last = sends.data?.last ?? null;
  const contacts = useMemo(() => {
    const seen = new Map<string, Recipient>();
    for (const s of sends.data?.sends ?? []) for (const r of [...s.toList, ...s.ccList, ...s.bccList]) if (!seen.has(r.email)) seen.set(r.email, { name: r.name ?? '', email: r.email });
    return [...seen.values()];
  }, [sends.data]);

  const send = async () => {
    setBusy(true);
    try {
      const { sendId } = await actions.sendMis.mutateAsync({ versionId, to, cc, bcc, subject: subject.trim() || undefined, message: message.trim() || undefined, parts, attachPack });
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

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Send MIS email"
      sub={`Version ${seq}, from your Outlook`}
      footer={
        <Button onClick={send} disabled={busy || to.length === 0 || !version.data}>
          {busy ? 'Sending…' : 'Send'}
        </Button>
      }
    >
      <div className="flex flex-col gap-3 text-[13px]">
        {needsOutlook ? (
          <p className="text-danger">
            Your Outlook is not connected. <a className="underline" href={connectHref}>Connect Outlook</a>, then send again.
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
          <textarea className={`${INPUT} h-20 py-2`} maxLength={4000} value={message} onChange={(e) => setMessage(e.target.value)} />
        </label>
        <fieldset className="flex flex-wrap gap-x-3 gap-y-1">
          <legend className="mb-1 text-[12.5px] font-medium text-ink-2">Include</legend>
          {PARTS.map((p) => (
            <label key={p.key} className="flex items-center gap-1.5 text-ink">
              <input type="checkbox" checked={parts[p.key]} onChange={() => setParts((x) => ({ ...x, [p.key]: !x[p.key] }))} />
              {p.label}
            </label>
          ))}
        </fieldset>
        <label className="flex items-center gap-1.5 text-ink">
          <input type="checkbox" checked={attachPack} onChange={() => setAttachPack((v) => !v)} />
          Attach the MIS pack (.xlsx)
        </label>
      </div>
    </Modal>
  );
}
