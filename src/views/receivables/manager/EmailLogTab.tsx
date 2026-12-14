'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Check, RotateCw, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { FilterSelect } from '@/components/ui/native-select';
import { SpectrumTabs } from '@/components/ui/spectrum-tabs';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { useAwaitingEmails, useEmailLog, useEmailLogEntry } from '@/hooks/use-receivables-v2';
import { useOutlookStatus } from '@/hooks/use-receivables';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { AUTO_EMAIL_KINDS, MANUAL_EMAIL_KINDS, isAutoEmail, type EmailKind, type EmailLogDto, type EmailLogFilter, type EmailStatus } from '@/lib/receivables/v2-wire';
import { cn } from '@/lib/utils';
import { stamp } from '../format';
import { ERROR_LABEL, KIND_LABEL, ROW_BTN, TD, TH, errorText } from './people/shared';

/**
 * The Email log tab (owner, 19 Nov 2026): every email the sheet sent, automatic and manual, in
 * one table, newest first. Automatic emails go out without anyone clicking Send (new invoice and
 * revised after an approval, the roll-up and the digest on their schedule); manual ones are the
 * Send email, Payment received and Send statement emails. Filters: who sent it (all, automatic,
 * manual), the email type, the status and a search on the subject, name or address. A click on a
 * row opens the email as it was sent. A failed automatic email or statement can be sent again
 * with Retry; a failed Send email goes again from the Sheet tab, which checks the invoices first.
 *
 * Approval (owner, 20 Nov 2026): no automatic email goes on its own. New invoice, revised, roll-up
 * and digest emails wait in "Awaiting approval" at the top; anyone who can open the sheet may view,
 * change the words, approve (sent from their own Outlook) or skip them. The roll-up and digest are
 * prepared when someone opens Receivables on their day, after their hour.
 */

const STATUS: Record<EmailStatus, { mark: string; text: string; tone: string }> = {
  awaiting: { mark: '⏳', text: 'Awaiting approval', tone: 'text-warning' },
  sent: { mark: '✓', text: 'Sent', tone: 'text-positive' },
  failed: { mark: '✗', text: 'Failed', tone: 'text-danger' },
  sending: { mark: '…', text: 'Sending', tone: 'text-info' },
  skipped: { mark: '–', text: 'Not sent', tone: 'text-ink-muted' },
};
const WA: Record<string, string> = { sent: 'WhatsApp sent', failed: 'WhatsApp failed', no_phone: 'No WhatsApp number', disabled: 'WhatsApp off' };

const KIND_OPTIONS = [{ value: '', label: 'All types' }, ...[...MANUAL_EMAIL_KINDS, ...AUTO_EMAIL_KINDS].map((k) => ({ value: k, label: KIND_LABEL[k] }))];
const STATUS_OPTIONS = [{ value: '', label: 'Any status' }, ...(['awaiting', 'sent', 'failed', 'sending', 'skipped'] as const).map((s) => ({ value: s, label: STATUS[s].text }))];

/** Retry is for a send that failed or could not start, not for one a person skipped or a newer one replaced. */
const canRetry = (l: EmailLogDto) => (l.status === 'failed' || (l.status === 'skipped' && l.error !== 'skipped' && l.error !== 'replaced')) && l.kind !== 'summary';
const errorOf = (l: EmailLogDto) =>
  l.error === 'skipped' ? `Skipped by ${l.senderName ?? 'someone'}` : l.error === 'replaced' ? 'Replaced by a newer one' : l.error ? (ERROR_LABEL[l.error] ?? l.error) : null;

export function EmailLogTab({ sheetId }: { sheetId: string }) {
  const [origin, setOrigin] = useState<'all' | 'auto' | 'manual'>('all');
  const [kind, setKind] = useState<EmailKind | ''>('');
  const [status, setStatus] = useState<EmailStatus | ''>('');
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  // The search waits for a pause in typing.
  useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 300);
    return () => clearTimeout(t);
  }, [typed]);
  const filter: EmailLogFilter = { origin: origin === 'all' ? undefined : origin, kind: kind || undefined, status: status || undefined, q: q || undefined };
  const { query, retry, decide } = useEmailLog(sheetId, filter);
  // A waiting email goes from the approver's own Outlook: show that address, not a name (owner, 20 Nov 2026).
  const myOutlook = useOutlookStatus().data;
  const mine = myOutlook?.connected && myOutlook.msEmail ? myOutlook.msEmail : null;
  const decideOn = (action: 'approve' | 'skip', ids: string[], html?: Record<string, string>, done?: () => void) =>
    decide.mutate(
      { action, ids, html },
      {
        onSuccess: (r) => {
          toastSuccess(action === 'approve' ? `Sending ${r.count} email${r.count === 1 ? '' : 's'}` : `${r.count} skipped`, action === 'approve' ? 'From your Outlook.' : 'They will not be sent.');
          done?.();
        },
        onError: (e) => toastError(action === 'approve' ? 'Not sent' : 'Not skipped', errorText(e)),
      },
    );
  const rows = query.data?.pages.flatMap((p) => p.rows) ?? [];
  const kinds = KIND_OPTIONS.filter((o) => !o.value || origin === 'all' || isAutoEmail(o.value as EmailKind) === (origin === 'auto'));
  const onRetry = (l: EmailLogDto) =>
    retry.mutate(l.id, { onSuccess: () => toastSuccess('Sending again', 'From your Outlook.'), onError: (e) => toastError('Not sent again', errorText(e)) });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <SpectrumTabs
          label="Who sent it"
          items={[
            { key: 'all', label: 'All emails' },
            { key: 'auto', label: 'Automatic' },
            { key: 'manual', label: 'Manual' },
          ]}
          value={origin}
          onChange={(k) => {
            setOrigin(k as typeof origin);
            if (kind && k !== 'all' && isAutoEmail(kind) !== (k === 'auto')) setKind('');
          }}
        />
        <FilterSelect aria-label="Email type" options={kinds} value={kind} onChange={(e) => setKind(e.target.value as EmailKind | '')} />
        <FilterSelect aria-label="Status" options={STATUS_OPTIONS} value={status} onChange={(e) => setStatus(e.target.value as EmailStatus | '')} />
        <div className="relative ml-auto w-full max-w-[320px]">
          <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted" />
          <Input aria-label="Search the emails" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search subject, name or email" className="h-8 pl-8 text-[13px]" />
        </div>
      </div>

      <AwaitingPanel sheetId={sheetId} busy={decide.isPending} onView={setOpen} onDecide={decideOn} />

      <div className="overflow-x-auto rounded-md border border-line bg-surface-raised">
        <table className="w-full min-w-[1080px] border-collapse">
          <thead>
            <tr>
              <th className={cn(TH, 'w-[150px]')}>Time</th>
              <th className={cn(TH, 'w-[160px]')}>Email</th>
              <th className={cn(TH, 'w-[110px]')}>Sent by</th>
              <th className={cn(TH, 'w-[220px]')}>To</th>
              <th className={TH}>Subject</th>
              <th className={cn(TH, 'w-[200px]')}>From (Outlook)</th>
              <th className={cn(TH, 'w-[170px]')}>Status</th>
              <th className={cn(TH, 'w-[80px]')}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => {
              const st = STATUS[l.status] ?? STATUS.skipped;
              const err = errorOf(l);
              const to = [...l.to, ...l.cc].join(', ');
              return (
                <tr key={l.id} className="cursor-pointer hover:bg-hover" onClick={() => setOpen(l.id)}>
                  <td className={cn(TD, 'whitespace-nowrap tabular-nums text-ink-2')}>{stamp(l.sentAt ?? l.createdAt)}</td>
                  <td className={cn(TD, 'font-medium text-ink')}>{KIND_LABEL[l.kind] ?? l.kind}</td>
                  {/* Automatic or manual in a column of its own (owner, 20 Nov 2026). */}
                  <td className={TD}>
                    <span className={cn('inline-flex rounded-full px-2 py-0.5 text-[11.5px] font-medium', isAutoEmail(l.kind) ? 'bg-info-soft text-info' : 'bg-surface-sunken text-ink-2')}>
                      {isAutoEmail(l.kind) ? 'Automatic' : 'Manual'}
                    </span>
                  </td>
                  <td className={cn(TD, 'max-w-[220px]')}>
                    <div className="truncate text-ink" title={to}>
                      {l.recipientName || l.to.join(', ')}
                    </div>
                    <div className="truncate text-[11.5px] text-ink-muted" title={to}>
                      {l.cc.length ? `${l.to.length + l.cc.length} people · ${l.cc.length} in Cc` : l.to.join(', ')}
                    </div>
                  </td>
                  <td className={cn(TD, 'max-w-0')}>
                    {/* The button keeps the row reachable from the keyboard; the row click is a shortcut. */}
                    <button type="button" className="block w-full truncate text-left text-ink hover:underline" title={l.subject} onClick={(e) => (e.stopPropagation(), setOpen(l.id))}>
                      {l.subject}
                    </button>
                    {l.invoiceCount ? <div className="text-[11.5px] text-ink-muted">{`${l.invoiceCount} invoice${l.invoiceCount === 1 ? '' : 's'}`}</div> : null}
                  </td>
                  {/* From: the Outlook address it went from, not the name (owner, 19 Nov 2026). */}
                  <td className={cn(TD, 'max-w-[200px] truncate text-ink-2')} title={l.senderName ?? undefined}>
                    {l.status === 'awaiting' ? (mine ?? <span className="text-warning">Connect your Outlook to approve</span>) : (l.senderEmail ?? '—')}
                  </td>
                  <td className={TD}>
                    <div className={cn('font-medium', st.tone)}>
                      <span aria-hidden>{`${st.mark} `}</span>
                      {st.text}
                    </div>
                    {err ? (
                      <div className={cn('truncate text-[11.5px]', st.tone)} title={err}>
                        {err}
                      </div>
                    ) : l.whatsappStatus ? (
                      <div className="text-[11.5px] text-ink-muted">{`${WA[l.whatsappStatus] ?? l.whatsappStatus}${l.whatsappStatus === 'sent' && l.senderPhone ? ` · ${l.senderPhone}` : ''}`}</div>
                    ) : null}
                  </td>
                  <td className={cn(TD, 'text-right')} onClick={(e) => e.stopPropagation()}>
                    {canRetry(l) ? (
                      <Button size="sm" variant="secondary" className={ROW_BTN} disabled={retry.isPending} onClick={() => onRetry(l)} aria-label={`Send the ${KIND_LABEL[l.kind]} email to ${l.recipientName || l.to.join(', ')} again`}>
                        <RotateCw aria-hidden />
                        Retry
                      </Button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {query.isLoading ? <p className="px-4 py-6 text-center text-[13px] text-ink-muted">Loading the emails…</p> : null}
        {query.error ? <p className="px-4 py-6 text-center text-[13px] text-danger">{query.error.message}</p> : null}
        {!query.isLoading && !query.error && !rows.length ? (
          <p className="px-4 py-6 text-center text-[13px] text-ink-muted">{filter.origin || filter.kind || filter.status || filter.q ? 'No emails match these filters.' : 'No emails yet.'}</p>
        ) : null}
      </div>

      <div className="flex items-center justify-between text-[12.5px] text-ink-muted">
        <span>{rows.length ? `${rows.length} email${rows.length === 1 ? '' : 's'} shown, newest first` : ''}</span>
        {query.hasNextPage ? (
          <Button size="sm" variant="secondary" onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}>
            {query.isFetchingNextPage ? 'Loading…' : 'Show older emails'}
          </Button>
        ) : null}
      </div>

      {open ? (
        <EmailViewer id={open} row={rows.find((r) => r.id === open)} onClose={() => setOpen(null)} onRetry={onRetry} retrying={retry.isPending} busy={decide.isPending} onDecide={decideOn} />
      ) : null}
    </div>
  );
}

type Decide = (action: 'approve' | 'skip', ids: string[], html?: Record<string, string>, done?: () => void) => void;

/** The emails waiting for approval, at the top of the tab: tick, view, skip, approve selected or all. */
function AwaitingPanel({ sheetId, busy, onView, onDecide }: { sheetId: string; busy: boolean; onView: (id: string) => void; onDecide: Decide }) {
  const awaiting = useAwaitingEmails(sheetId);
  const rows = awaiting.data?.rows ?? [];
  const [picked, setPicked] = useState<string[]>([]);
  const live = picked.filter((id) => rows.some((r) => r.id === id));
  const uid = useId();
  if (!rows.length) return null;
  const toggle = (id: string) => setPicked(live.includes(id) ? live.filter((x) => x !== id) : [...live, id]);
  // Why Approve selected is off: nothing is ticked yet. The reason moves to the first row's tick box.
  const pickBlocker = firstBlocker([{ when: !live.length, reason: 'Tick the emails to approve', to: `${uid}-pick-0` }]);
  return (
    <section aria-label="Awaiting approval" className="overflow-hidden rounded-md border border-warning/40 bg-warning-soft/40">
      <div className="flex flex-wrap items-center gap-2 border-b border-warning/30 px-3 py-2">
        <h2 className="text-[13px] font-semibold text-ink">{`⏳ Awaiting approval (${rows.length})`}</h2>
        <span className="text-[12px] text-ink-muted">Nothing is sent until someone approves it. Approved emails go from your Outlook.</span>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <SubmitBlockNote id={`${uid}-why`} blocker={pickBlocker} />
          <Button size="sm" variant="secondary" disabled={Boolean(pickBlocker) || busy} aria-describedby={pickBlocker ? `${uid}-why` : undefined} onClick={() => onDecide('approve', live, undefined, () => setPicked([]))}>
            <Check aria-hidden className="size-3.5" />
            {`Approve selected${live.length ? ` (${live.length})` : ''}`}
          </Button>
          <Button size="sm" disabled={busy} onClick={() => onDecide('approve', rows.map((r) => r.id), undefined, () => setPicked([]))}>
            <Check aria-hidden className="size-3.5" />
            {`Approve all (${rows.length})`}
          </Button>
        </span>
      </div>
      <ul>
        {rows.map((l, i) => (
          <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-warning/20 bg-surface-raised px-3 py-1.5 text-[13px] first:border-t-0">
            <input id={`${uid}-pick-${i}`} type="checkbox" aria-label={`Pick the ${KIND_LABEL[l.kind]} email to ${l.recipientName}`} checked={live.includes(l.id)} onChange={() => toggle(l.id)} className="size-4" />
            <span className="w-[120px] shrink-0 font-medium text-ink">{KIND_LABEL[l.kind] ?? l.kind}</span>
            <span className="w-[180px] shrink-0 truncate text-ink" title={l.to.join(', ')}>{`→ ${l.recipientName || l.to.join(', ')}`}</span>
            <span className="min-w-0 flex-1 truncate text-ink-2" title={l.subject}>
              {l.subject}
            </span>
            <span className="shrink-0 text-[11.5px] tabular-nums text-ink-muted">{stamp(l.createdAt)}</span>
            <Button size="sm" variant="secondary" className={ROW_BTN} onClick={() => onView(l.id)}>
              View
            </Button>
            <Button size="sm" variant="quiet" className={ROW_BTN} disabled={busy} onClick={() => onDecide('skip', [l.id])} aria-label={`Skip the ${KIND_LABEL[l.kind]} email to ${l.recipientName}`}>
              <X aria-hidden />
              Skip
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A whole HTML page for the frame: the Send email body is a fragment, so it is wrapped. */
const page = (html: string) =>
  /^\s*<!DOCTYPE/i.test(html) ? html : `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:16px;background:#fff;">${html}</body></html>`;

function EmailViewer({
  id,
  row,
  onClose,
  onRetry,
  retrying,
  busy,
  onDecide,
}: {
  id: string;
  row?: EmailLogDto;
  onClose: () => void;
  onRetry: (l: EmailLogDto) => void;
  retrying: boolean;
  busy: boolean;
  onDecide: Decide;
}) {
  const entry = useEmailLogEntry(id);
  const body = useRef<HTMLDivElement>(null);
  const myOutlook = useOutlookStatus().data;
  const mine = myOutlook?.connected && myOutlook.msEmail ? myOutlook.msEmail : null;
  const e = entry.data;
  const l = e ?? row;
  const st = l ? (STATUS[l.status] ?? STATUS.skipped) : null;
  const err = l ? errorOf(l) : null;
  const facts: Array<[string, string]> = l
    ? [
        ['Email', `${KIND_LABEL[l.kind] ?? l.kind} · ${isAutoEmail(l.kind) ? 'Automatic' : 'Manual'}`],
        ['To', l.to.join(', ') || '—'],
        ...(l.cc.length ? ([['Cc', l.cc.join(', ')]] as Array<[string, string]>) : []),
        ['From', l.status === 'awaiting' ? (mine ?? 'Your Outlook, once connected') : (l.senderEmail ?? '—')],
        ...(l.whatsappStatus ? ([['WhatsApp', `${WA[l.whatsappStatus] ?? l.whatsappStatus}${l.senderPhone ? ` · ${l.senderPhone}` : ''}`]] as Array<[string, string]>) : []),
        ['Time', `${stamp(l.createdAt)}${l.sentAt ? ` · sent ${stamp(l.sentAt)}` : ''}`],
        ...(l.invoiceCount ? ([['Invoices', String(l.invoiceCount)]] as Array<[string, string]>) : []),
      ]
    : [];
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={l?.subject ?? 'Email'}
      size="xl"
      className="max-w-[min(1200px,96vw)]"
      footer={
        <>
          {l?.status === 'awaiting' ? (
            <>
              <Button variant="secondary" disabled={busy} onClick={() => onDecide('skip', [l.id], undefined, onClose)}>
                <X aria-hidden className="size-3.5" />
                Skip
              </Button>
              <Button disabled={busy || !e} onClick={() => onDecide('approve', [l.id], body.current ? { [l.id]: body.current.innerHTML } : undefined, onClose)}>
                <Check aria-hidden className="size-3.5" />
                Approve and send
              </Button>
            </>
          ) : null}
          {l && canRetry(l) ? (
            <Button variant="secondary" disabled={retrying} onClick={() => onRetry(l)}>
              <RotateCw aria-hidden className="size-3.5" />
              Retry
            </Button>
          ) : null}
          <Button onClick={onClose}>Close</Button>
        </>
      }
    >
      <div className="grid gap-3">
        {l ? (
          <dl className="grid grid-cols-[90px_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px]">
            {facts.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-ink-muted">{k}</dt>
                <dd className="break-words text-ink">{v}</dd>
              </div>
            ))}
            <dt className="text-ink-muted">Status</dt>
            <dd className={cn('font-medium', st?.tone)}>
              {st?.text}
              {err ? <span className="font-normal">{` · ${err}`}</span> : null}
              {l.kind === 'summary' && (l.status === 'failed' || l.status === 'skipped') ? <span className="font-normal text-ink-muted"> · Send it again from Send email on the Sheet tab.</span> : null}
            </dd>
          </dl>
        ) : null}
        {entry.isLoading ? <p className="py-10 text-center text-[13px] text-ink-muted">Loading the email…</p> : null}
        {entry.error ? <p className="py-10 text-center text-[13px] text-danger">{entry.error.message}</p> : null}
        {e ? (
          e.html && e.status === 'awaiting' ? (
            <>
              <p className="text-[12.5px] text-ink-2">Edit, then approve to send from your Outlook.</p>
              {/* Our own built email; editable so the approver can change the words. */}
              <div
                ref={body}
                role="textbox"
                aria-multiline="true"
                aria-label={`The email to ${e.recipientName}`}
                contentEditable
                suppressContentEditableWarning
                className="max-h-[60vh] overflow-auto rounded border border-line-strong bg-surface-raised p-3 text-[13px] text-ink outline-none focus:border-brand focus:ring-4 focus:ring-focus-ring/25"
                dangerouslySetInnerHTML={{ __html: (/<body[^>]*>([\s\S]*)<\/body>/i.exec(e.html)?.[1] ?? e.html) }}
              />
            </>
          ) : e.html ? (
            <iframe title={`The email: ${e.subject}`} sandbox="" srcDoc={page(e.html)} className="h-[60vh] w-full rounded border border-line-soft bg-surface-raised" />
          ) : (
            <p className="py-6 text-center text-[13px] text-ink-muted">This email was logged without its body.</p>
          )
        ) : null}
      </div>
    </Modal>
  );
}
