'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { MailQuestion } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { toastSaved } from '@/components/ui/toast-saved';
import { firstBlocker } from '@/lib/submit-block';
import { useApp } from '@/context/AppContext';
import { isLeadOnlyField } from '@/lib/incorporation/pre-inc-direct-flow';
import { askClientRows } from '@/lib/steps/field-states';
import { stepFieldStatesKey, useStepFieldStates } from '@/hooks/use-step-field-states';
import { errorMessage, toastError } from '@/lib/toast-errors';

const STAFF = new Set(['super_admin', 'admin', 'manager', 'intern']);

/**
 * THE ONE ASK CLIENT BUTTON of an incorporation step page (Dec 2026, owner: "remove the Ask
 * client button on every field; put one near Submit or in a corner"). It sits beside Save and
 * Submit in the step's footer, and at the foot of the form when a manager or admin only reads
 * the step. It opens a pop-up that lists every field staff may ask for, with its state; empty,
 * asked and sent-back fields open ticked. "Send" makes one `ask_many` call: new fields are asked,
 * fields still asked get one reminder message, and the client gets one email listing what is
 * open. The project lead's own fields (`isLeadOnlyField`) are never listed. Staff only.
 */
export function StepAskClient({
  engagementId,
  itemId,
  stepTitle,
  fields,
  values,
}: {
  engagementId?: string;
  itemId: string;
  stepTitle: string;
  fields: ReadonlyArray<{ id: string; label: string }>;
  values: Record<string, unknown>;
}) {
  const { user } = useApp();
  const staff = Boolean(user?.role && STAFF.has(user.role));
  const [open, setOpen] = useState(false);
  const askable = useMemo(() => fields.filter((f) => !isLeadOnlyField(itemId, f.id)), [fields, itemId]);
  if (!staff || !engagementId || askable.length === 0) return null;
  return (
    <>
      <Button type="button" size="sm" variant="outline" className="cursor-pointer gap-1.5" onClick={() => setOpen(true)}>
        <MailQuestion className="h-3.5 w-3.5" aria-hidden />
        Ask client
      </Button>
      {/* Mounted only while open, so the step page needs no query until staff press the button. */}
      {open ? (
        <StepAskClientDialog
          open={open}
          onOpenChange={setOpen}
          engagementId={engagementId}
          itemId={itemId}
          stepTitle={stepTitle}
          fields={askable}
          values={values}
        />
      ) : null}
    </>
  );
}

export function StepAskClientDialog({
  open,
  onOpenChange,
  engagementId,
  itemId,
  stepTitle,
  fields,
  values,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  engagementId: string;
  itemId: string;
  stepTitle: string;
  fields: ReadonlyArray<{ id: string; label: string }>;
  values: Record<string, unknown>;
}) {
  const queryClient = useQueryClient();
  const states = useStepFieldStates(engagementId, itemId, open);
  const rows = useMemo(() => askClientRows(fields, values, states.data ?? []), [fields, values, states.data]);
  const [ticked, setTicked] = useState<Set<string>>(new Set());

  // Each opening starts from the default ticks once the states are in; edits stay while open.
  const seeded = useRef(false);
  useEffect(() => {
    if (!open) {
      seeded.current = false;
      return;
    }
    if (seeded.current || !states.isSuccess) return;
    seeded.current = true;
    setTicked(new Set(rows.filter((r) => r.defaultOn).map((r) => r.fieldId)));
  }, [open, states.isSuccess, rows]);

  const send = useMutation({
    mutationFn: async (chosen: Array<{ fieldId: string; label: string }>) => {
      const res = await fetch(`/api/engagements/${encodeURIComponent(engagementId)}/field-states`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ itemId, action: 'ask_many', fields: chosen }),
      });
      const out = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        asked?: number;
        reminded?: number;
      };
      if (!res.ok || !out.ok) throw new Error(out.error || 'Could not send');
      return { asked: out.asked ?? 0, reminded: out.reminded ?? 0 };
    },
    onSuccess: ({ asked, reminded }) => {
      void queryClient.invalidateQueries({
        queryKey: stepFieldStatesKey(engagementId, itemId),
      });
      const parts = [asked ? `${asked} field${asked === 1 ? '' : 's'} asked` : null, reminded ? `${reminded} reminded` : null].filter(
        Boolean,
      );
      toastSaved('Sent to the client', {
        kind: 'saved',
        sub: parts.join(', '),
      });
      onOpenChange(false);
    },
    onError: (e) => toastError('Could not ask the client', errorMessage(e)),
  });

  const chosen = rows.filter((r) => ticked.has(r.fieldId));
  const blocker = firstBlocker([
    {
      when: chosen.length === 0,
      reason: 'Tick at least one field',
      to: 'step-ask-client-fields',
    },
  ]);
  const allOn = rows.length > 0 && chosen.length === rows.length;

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      size="md"
      eyebrow={stepTitle}
      title="Ask client"
      description="Tick the fields the client should fill. Fields already asked get a reminder."
      footer={
        <div className="flex w-full flex-wrap items-center gap-2">
          {blocker ? (
            <SubmitBlockNote id="step-ask-client-why" blocker={blocker} className="flex-1" />
          ) : (
            <span className="min-w-0 flex-1 text-[12.5px] text-ink-muted">The client gets one email listing every open field.</span>
          )}
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={Boolean(blocker) || send.isPending}
            aria-describedby={blocker ? 'step-ask-client-why' : undefined}
            onClick={() => send.mutate(chosen.map((r) => ({ fieldId: r.fieldId, label: r.label })))}
          >
            {send.isPending ? 'Sending…' : `Send (${chosen.length})`}
          </Button>
        </div>
      }
    >
      <fieldset id="step-ask-client-fields" className="grid gap-1 text-[13.5px]">
        <legend className="sr-only">Fields to ask for</legend>
        {states.isLoading ? <p className="text-ink-muted">Loading the fields…</p> : null}
        {states.isError ? <p className="text-danger">Could not load the field states. Close and try again.</p> : null}
        {states.isSuccess ? (
          <>
            <label
              htmlFor="step-ask-client-all"
              className="flex items-center gap-2.5 border-b border-line/70 px-1 pb-2 text-[12.5px] text-ink-muted"
            >
              <Checkbox
                id="step-ask-client-all"
                checked={allOn}
                aria-label="Tick every field"
                onCheckedChange={(v) => setTicked(v === true ? new Set(rows.map((r) => r.fieldId)) : new Set())}
              />
              <span className="flex-1">Every field</span>
            </label>
            {rows.map((r) => (
              <label
                key={r.fieldId}
                htmlFor={`step-ask-client-${r.fieldId}`}
                className="flex items-center gap-2.5 rounded-md px-1 py-1 hover:bg-surface-sunken"
              >
                <Checkbox
                  id={`step-ask-client-${r.fieldId}`}
                  checked={ticked.has(r.fieldId)}
                  aria-label={r.label}
                  onCheckedChange={(v) =>
                    setTicked((prev) => {
                      const next = new Set(prev);
                      if (v === true) next.add(r.fieldId);
                      else next.delete(r.fieldId);
                      return next;
                    })
                  }
                />
                <span className="min-w-0 flex-1 truncate text-ink">{r.label}</span>
                <span className="flex-none text-[12px] text-ink-muted">
                  {r.note}
                  {r.status === 'asked' && ticked.has(r.fieldId) ? ' · reminder' : ''}
                </span>
              </label>
            ))}
          </>
        ) : null}
      </fieldset>
    </Modal>
  );
}
