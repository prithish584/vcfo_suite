'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Modal } from '@/components/ui/modal';
import { Chip } from '@/components/ui/spectrum-chip';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { useLateEntries } from '@/hooks/use-mis';
import { exact } from '@/lib/mis/format';
import type { LateEntriesDto, LateRequestDto, MonthCloseDto } from '@/lib/mis/wire';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { monthLabel } from '../format';
import { INPUT } from '../ui';

/**
 * The month close in the MIS header (owner, 7 Dec 2026; rules in `src/lib/mis/close.ts`). One chip
 * says where the month stands: "Draft", "Open until 5 Jan 2027" or "Closed 5 Jan 2027". On a closed
 * month with changes after the close it reads "3 late entries" and opens the Late entries dialog:
 * the lead ticks items, writes why, and asks an admin; an admin approves or rejects each item of a
 * request. The dashboard itself always shows the live month; only the exports follow the close.
 * `?late=1` in the address (a notification's link) opens the dialog.
 */

const signed = (n: number) => `${n > 0 ? '+' : ''}${exact(n)}`;

export function MonthCloseChip({ bookId, month, close }: { bookId: string; month: string; close: MonthCloseDto }) {
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  const closed = close.state === 'closed';
  const { late } = useLateEntries(bookId, month, closed);
  const count = late.data?.items.length ?? 0;
  const pending = late.data?.requests.filter((r) => r.status === 'pending').length ?? 0;
  useEffect(() => {
    if (closed && params?.get('late') === '1') setOpen(true);
  }, [closed, params]);

  if (!closed) {
    return close.state === 'draft' ? (
      <Chip tone="idle" raw title={`Exports show the latest figures, marked Draft. ${monthLabel(month)} closes on ${close.closeDay}.`}>
        Draft
      </Chip>
    ) : (
      <Chip tone="prog" raw title="Exports show the latest figures until the close.">
        {`Open until ${close.closeDay}`}
      </Chip>
    );
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="rounded-full focus-visible:outline-2 focus-visible:outline-brand" title="Changes made after the close">
        <Chip tone={pending ? 'warn' : count ? 'prog' : 'ok'} raw>
          {count ? `${count} late ${count === 1 ? 'entry' : 'entries'}${pending ? ' · approval asked' : ''}` : `Closed ${close.closeDay}`}
        </Chip>
      </button>
      {open ? <LateEntriesDialog bookId={bookId} month={month} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function LateEntriesDialog({ bookId, month, onClose }: { bookId: string; month: string; onClose: () => void }) {
  const { late, request, decide } = useLateEntries(bookId, month);
  const d = late.data;
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [reason, setReason] = useState('');
  const pendingRequests = d?.requests.filter((r) => r.status === 'pending') ?? [];
  const deciding = Boolean(d?.canApprove && pendingRequests.length);

  // Why the ask is off, in the order on screen; each reason moves to its place.
  const blocker = firstBlocker([
    { when: !chosen.size, reason: d?.items.length ? 'Tick at least one entry' : 'No late entries to ask about', to: d?.items.length ? 'late-entries-list' : undefined },
    { when: !reason.trim(), reason: 'Write why they are late', to: 'late-entries-reason' },
  ]);

  const ask = () =>
    request.mutate(
      { keys: [...chosen], reason },
      {
        onSuccess: () => {
          toastSuccess('Approval asked', 'The admins are told by email and in the app.');
          setChosen(new Set());
          setReason('');
        },
        onError: (e) => toastError('Could not ask for approval', e.message),
      },
    );

  return (
    <Modal
      open
      onOpenChange={(o) => (o ? null : onClose())}
      title={`Late entries for ${monthLabel(month)}`}
      sub={d?.closeDay ? `Changed after the close on ${d.closeDay}. They go into ${monthLabel(nextMonth(month))}'s exports unless an admin approves them into ${monthLabel(month)}.` : undefined}
      size="lg"
      footer={
        deciding ? null : d?.canRequest ? (
          <>
            <SubmitBlockNote id="late-entries-why" blocker={blocker} className="mr-auto" />
            <Button onClick={ask} disabled={Boolean(blocker) || request.isPending} aria-describedby={blocker ? 'late-entries-why' : undefined}>
              {request.isPending ? 'Asking…' : `Ask admin to approve${chosen.size ? ` (${chosen.size})` : ''}`}
            </Button>
          </>
        ) : null
      }
    >
      {!d ? null : deciding ? (
        <div className="flex flex-col gap-4">
          {pendingRequests.map((r) => (
            <DecideRequest key={r.id} request={r} busy={decide.isPending} onDecide={(decisions) => decide.mutate({ requestId: r.id, decisions }, { onSuccess: () => toastSuccess('Decisions saved'), onError: (e) => toastError('Could not save the decisions', e.message) })} />
          ))}
        </div>
      ) : (
        <AskList d={d} chosen={chosen} setChosen={setChosen} reason={reason} setReason={setReason} />
      )}
    </Modal>
  );
}

function nextMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

const STATUS: Record<string, { tone: 'warn' | 'bad'; text: string } | undefined> = {
  pending: { tone: 'warn', text: 'Asked' },
  rejected: { tone: 'bad', text: 'Rejected' },
};

/** The lead's view: every late item, ticked to ask; pending items cannot be asked again. */
function AskList({ d, chosen, setChosen, reason, setReason }: { d: LateEntriesDto; chosen: Set<string>; setChosen: (s: Set<string>) => void; reason: string; setReason: (s: string) => void }) {
  if (!d.items.length) return <p className="text-[13px] text-ink-muted">{d.approved ? `No changes left. ${d.approved} approved into the report.` : 'No changes since the close.'}</p>;
  const toggle = (key: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(key);
    else next.delete(key);
    setChosen(next);
  };
  return (
    <div className="flex flex-col gap-3">
      <div id="late-entries-list" className="overflow-hidden rounded-md border border-line">
        <table className="w-full border-collapse text-[13px]">
          <thead className="bg-surface-sunken text-left text-[12px] text-ink-2">
            <tr>
              <th className="w-8 px-2 py-1.5" />
              <th className="px-2 py-1.5 font-medium">Item</th>
              <th className="px-2 py-1.5 text-right font-medium">In the closed report</th>
              <th className="px-2 py-1.5 text-right font-medium">Now</th>
              <th className="px-2 py-1.5 text-right font-medium">Change</th>
            </tr>
          </thead>
          <tbody>
            {d.items.map((i) => {
              const status = STATUS[i.status];
              return (
                <tr key={i.key} className="border-t border-line-soft">
                  <td className="px-2 py-1.5">
                    {i.status === 'pending' ? null : <Checkbox checked={chosen.has(i.key)} onCheckedChange={(v) => toggle(i.key, v === true)} aria-label={`Ask for ${i.label}`} />}
                  </td>
                  <td className="px-2 py-1.5">
                    <span className="text-ink">{i.label}</span> <span className="text-ink-muted">· {i.group}</span>
                    {status ? (
                      <Chip tone={status.tone} raw className="ml-2">
                        {status.text}
                      </Chip>
                    ) : null}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{exact(i.before)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{exact(i.after)}</td>
                  <td className={`px-2 py-1.5 text-right font-medium tabular-nums ${i.change < 0 ? 'text-danger' : 'text-ink'}`}>{signed(i.change)}</td>
                </tr>
              );
            })}
            <tr className="border-t border-line">
              <td />
              <td className="px-2 py-1.5 font-medium text-ink" colSpan={3}>
                Net effect on EBITDA
              </td>
              <td className={`px-2 py-1.5 text-right font-semibold tabular-nums ${d.ebitda < 0 ? 'text-danger' : 'text-ink'}`}>{signed(d.ebitda)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {d.canRequest ? <input id="late-entries-reason" className={INPUT} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why are these late? (the admin sees this)" aria-label="Reason" maxLength={500} /> : null}
    </div>
  );
}

/** The admin's view of one request: Approve or Reject on each item, then one Save. */
function DecideRequest({ request, busy, onDecide }: { request: LateRequestDto; busy: boolean; onDecide: (d: Record<string, 'approved' | 'rejected'>) => void }) {
  const open = request.items.filter((i) => i.status === 'pending');
  const [choice, setChoice] = useState<Record<string, 'approved' | 'rejected'>>(() => Object.fromEntries(open.map((i) => [i.key, 'approved'])));
  const pick = (key: string, v: 'approved' | 'rejected') => setChoice((c) => ({ ...c, [key]: v }));
  const seg = (on: boolean, tone: 'ok' | 'bad') => `h-7 px-2.5 text-[12.5px] font-medium ${on ? (tone === 'ok' ? 'bg-positive-soft text-positive' : 'bg-danger-soft text-danger') : 'text-ink-muted hover:bg-surface-sunken'}`;
  return (
    <section className="rounded-md border border-line">
      <header className="flex flex-wrap items-baseline gap-x-2 border-b border-line-soft px-3 py-2 text-[13px]">
        <b className="text-ink">{request.requestedByName || 'A lead'}</b>
        <span className="text-ink-muted">asks: “{request.reason}”</span>
      </header>
      <ul className="divide-y divide-line-soft">
        {open.map((i) => (
          <li key={i.key} className="flex items-center gap-3 px-3 py-1.5 text-[13px]">
            <span className="min-w-0 flex-1 truncate">
              {i.label} <span className="text-ink-muted">· {i.group}</span>
            </span>
            <span className="tabular-nums text-ink-muted">
              {exact(i.before)} → {exact(i.after)}
            </span>
            <span className={`w-28 text-right font-medium tabular-nums ${i.change < 0 ? 'text-danger' : 'text-ink'}`}>{signed(i.change)}</span>
            <span className="inline-flex overflow-hidden rounded-md border border-line" role="group" aria-label={`Decision for ${i.label}`}>
              <button type="button" className={seg(choice[i.key] === 'approved', 'ok')} aria-pressed={choice[i.key] === 'approved'} onClick={() => pick(i.key, 'approved')}>
                Approve
              </button>
              <button type="button" className={seg(choice[i.key] === 'rejected', 'bad')} aria-pressed={choice[i.key] === 'rejected'} onClick={() => pick(i.key, 'rejected')}>
                Reject
              </button>
            </span>
          </li>
        ))}
      </ul>
      <div className="flex justify-end border-t border-line-soft px-3 py-2">
        <Button size="sm" onClick={() => onDecide(choice)} disabled={busy}>
          {busy ? 'Saving…' : 'Save decisions'}
        </Button>
      </div>
    </section>
  );
}
