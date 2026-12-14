'use client';

import { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { toastSaved } from '@/components/ui/toast-saved';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { useInputsAction } from '@/components/compliances/use-compliance-records';
import { askMessage, type NeedRow } from '@/lib/compliance/record-needs';
import { plainDate } from '@/lib/compliance/spectrum-status';
import { errorMessage, toastError } from '@/lib/toast-errors';
import { todayIST } from '@/lib/compliance/filings';

/** The due date the pop-up opens with: three days from today (IST). */
function defaultDue(): string {
  const d = new Date(`${todayIST()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 3);
  return d.toISOString().slice(0, 10);
}

/**
 * ASK CLIENT — the one way to ask the client for anything on a registration or a compliance
 * period (owner redesign, Dec 2026). It replaces the Ask button on every row.
 *
 * The documents nobody asked for yet open ticked; staff untick, add their own lines, edit the
 * message and pick the due date. "Send to client" makes one document request per ticked line on
 * the client portal (`ask-many` on `/api/compliance-inputs`), each with the message and the due
 * date, so every line shows as Asked on the page and in the client's list.
 */
export function AskClientDialog({
  open,
  onOpenChange,
  engagementId,
  kind,
  subjectKey,
  subjectName,
  clientName,
  missing,
  asked,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  engagementId: string;
  kind: 'obligation' | 'registration';
  subjectKey: string;
  /** "GST registration", "GSTR-3B · Nov 2026": named in the message. */
  subjectName: string;
  clientName: string;
  /** Documents nobody asked for yet: ticked when the pop-up opens. */
  missing: readonly string[];
  /** Documents already with the client, shown for reference. */
  asked: readonly NeedRow[];
}) {
  const act = useInputsAction();
  const [items, setItems] = useState<Array<{ label: string; on: boolean }>>([]);
  const [extra, setExtra] = useState('');
  const [dueOn, setDueOn] = useState('');
  const [message, setMessage] = useState('');
  const [edited, setEdited] = useState(false);

  // Each opening starts from what is missing now; a refetch while open keeps the edits.
  const wasOpen = useRef(false);
  useEffect(() => {
    const opening = open && !wasOpen.current;
    wasOpen.current = open;
    if (!opening) return;
    const due = defaultDue();
    setItems(missing.map((label) => ({ label, on: true })));
    setExtra('');
    setDueOn(due);
    setEdited(false);
    setMessage(askMessage(subjectName, missing, plainDate(due, new Date())));
  }, [open, missing, subjectName]);

  const chosen = items.filter((i) => i.on).map((i) => i.label);
  // Why Send is off; the reason moves to the list of items.
  const blocker = firstBlocker([{ when: !chosen.length, reason: 'Tick at least one item', to: 'ask-client-items' }]);
  // The message follows the ticks and the date until staff edit it.
  useEffect(() => {
    if (open && !edited) setMessage(askMessage(subjectName, chosen, dueOn ? plainDate(dueOn, new Date()) : null));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `chosen` is derived from `items`.
  }, [items, dueOn, open, edited, subjectName]);

  const addExtra = () => {
    const label = extra.trim();
    if (!label) return;
    setItems((prev) => (prev.some((p) => p.label.toLowerCase() === label.toLowerCase()) ? prev : [...prev, { label, on: true }]));
    setExtra('');
  };

  const send = () => {
    if (!chosen.length) return;
    act.mutate(
      { action: 'ask-many', engagementId, kind, key: subjectKey, items: chosen, message: message.trim() || undefined, dueOn: dueOn || undefined },
      {
        onSuccess: () => {
          toastSaved(`Asked ${clientName}`, { kind: 'saved', sub: `${chosen.length} item${chosen.length === 1 ? '' : 's'} on the client portal` });
          onOpenChange(false);
        },
        onError: (e) => toastError('Could not send', errorMessage(e)),
      },
    );
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      size="md"
      eyebrow={subjectName}
      title={`Ask ${clientName}`}
      description="Choose what to ask the client for, write the message and send it to the client portal."
      footer={
        <div className="flex w-full flex-wrap items-center gap-2">
          {blocker ? (
            <SubmitBlockNote id="ask-client-why" blocker={blocker} className="flex-1" />
          ) : (
            <span className="min-w-0 flex-1 text-[12.5px] text-ink-muted">{`${chosen.length} item${chosen.length === 1 ? '' : 's'} will show as Asked on this page`}</span>
          )}
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={Boolean(blocker) || act.isPending} onClick={send} aria-describedby={blocker ? 'ask-client-why' : undefined}>
            Send to client
          </Button>
        </div>
      }
    >
      <div className="grid gap-4 text-[13.5px]">
        <p className="text-ink-muted">
          Goes to <b className="font-medium text-ink">{clientName}</b> on the client portal.
        </p>

        <fieldset id="ask-client-items" className="grid gap-1.5">
          <legend className="mb-1.5 text-[12px] font-medium uppercase tracking-wide text-ink-muted">What you need</legend>
          {items.length === 0 ? <p className="text-ink-faint">Nothing is missing. Add what you need below.</p> : null}
          {items.map((it, i) => (
            <label key={it.label} className="flex items-center gap-2.5 rounded-md px-1 py-1 hover:bg-surface-sunken">
              <Checkbox
                checked={it.on}
                aria-label={it.label}
                onCheckedChange={(v) => setItems((prev) => prev.map((p, j) => (j === i ? { ...p, on: v === true } : p)))}
              />
              <span className="min-w-0 flex-1 truncate text-ink">{it.label}</span>
              {missing.includes(it.label) ? null : (
                <Button
                  size="iconSm"
                  variant="ghost"
                  aria-label={`Remove ${it.label}`}
                  onClick={(e) => {
                    e.preventDefault();
                    setItems((prev) => prev.filter((_, j) => j !== i));
                  }}
                >
                  <X aria-hidden />
                </Button>
              )}
            </label>
          ))}
          <form
            className="flex items-center gap-2 pt-1"
            onSubmit={(e) => {
              e.preventDefault();
              addExtra();
            }}
          >
            <Input aria-label="Add something else" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="Add something else, for example: bank statement for November" className="flex-1" />
            <Button size="sm" variant="secondary" type="submit" disabled={!extra.trim()}>
              <Plus aria-hidden />
              Add
            </Button>
          </form>
          {asked.length ? (
            <p className="pt-1 text-[12.5px] text-ink-muted">
              Already with the client: {asked.map((a) => `${a.label}${a.askedOn ? ` (asked ${plainDate(a.askedOn.slice(0, 10), new Date())})` : ''}`).join(', ')}
            </p>
          ) : null}
        </fieldset>

        <div className="grid gap-1.5">
          <label htmlFor="ask-client-message" className="text-[12px] font-medium uppercase tracking-wide text-ink-muted">
            Message
          </label>
          <Textarea
            id="ask-client-message"
            rows={7}
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              setEdited(true);
            }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="ask-client-due" className="text-[12px] font-medium uppercase tracking-wide text-ink-muted">
            Due by
          </label>
          <Input id="ask-client-due" type="date" value={dueOn} min={todayIST()} onChange={(e) => setDueOn(e.target.value)} className="w-[170px]" />
        </div>
      </div>
    </Modal>
  );
}
