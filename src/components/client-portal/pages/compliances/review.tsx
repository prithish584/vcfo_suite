'use client';

/**
 * Submit for review in the filing side panel (owner request, 14 Dec 2026). Staff only: a client
 * never sees these controls (decision A). The panel reuses the statutory workflow that the full
 * filing page already has (`PATCH /api/compliances/statutory/:instanceId`, `updateStatutory`):
 *
 *   in progress ──Submit──► Submitted for review ──Approve──► approved, ready to file
 *        ▲                          │
 *        └──────── Send back (note) ┘  → Rework required → Resubmit
 *
 *  - Submit needs at least one proof file (decision C); the server checks it too.
 *  - Nobody approves or sends back their own submission (decision B); `can.approve` is false
 *    for them and the server refuses with `own_submission`.
 *  - The reviewer gets a bell for "Ready for review"; the owner gets one for Approved or Sent back.
 */
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import type { PortalFiling } from '@/lib/client-portal/compliances';
import { useStatutory, useStatutoryAction, type StatutoryDetailDto } from '@/views/compliances/tasks/api';
import { Button } from '@/components/ui/button';
import { Chip as SChip, type ChipTone } from '@/components/ui/spectrum-chip';
import { toastSaved } from '@/components/ui/toast-saved';
import { errorMessage, toastError } from '@/lib/toast-errors';
import { usePortal } from '../../PortalProvider';
import { COMP_KEY, useProofs } from './api';

export interface FilingReview {
  staff: boolean;
  detail: StatutoryDetailDto | undefined;
  /** True once the reviewer approved it and it is not yet filed. */
  approved: boolean;
  hasProof: boolean;
  busy: boolean;
  submit: () => void;
  approve: () => void;
  sendBack: (note: string) => Promise<boolean>;
}

/** The review state of one filing. Staff only; for a client it reads nothing. */
export function useFilingReview(f: PortalFiling): FilingReview {
  const { engagementId } = usePortal();
  // Staff view a client's page through `StaffPortalProvider`, which sets the engagement id.
  const staff = Boolean(engagementId);
  const qc = useQueryClient();
  const q = useStatutory(f.id, staff && !f.filedOn);
  const act = useStatutoryAction(f.id);
  const proofs = useProofs(f.id);
  const detail = q.data;
  const approved = Boolean(detail?.filledBySbc.approvedOn) && detail?.stage !== 'review' && detail?.stage !== 'rework' && !f.filedOn;

  const run = async (p: Promise<unknown>, ok: string, sub?: string) => {
    try {
      await p;
      void qc.invalidateQueries({ queryKey: COMP_KEY });
      toastSaved(ok, { kind: 'saved', sub });
      return true;
    } catch (e) {
      toastError(errorMessage(e, 'Could not save the change'));
      return false;
    }
  };

  return {
    staff,
    detail,
    approved,
    hasProof: (proofs.data?.length ?? 0) > 0,
    busy: act.isPending,
    submit: () => void run(act.mutateAsync({ action: 'submit' }), 'Submitted for review', `${detail?.reviewer?.name ?? 'The reviewer'} reviews it next.`),
    approve: () => void run(act.mutateAsync({ action: 'approve' }), 'Approved', 'Ready to file.'),
    sendBack: (note: string) => run(act.mutateAsync({ action: 'send-back', note }), 'Sent back', `${detail?.owner?.name ?? 'The owner'} reworks it.`),
  };
}

const STAGE_TONE: Record<string, ChipTone> = {
  review: 'violet',
  rework: 'bad',
  'in-progress': 'prog',
  waiting: 'warn',
  completed: 'ok',
};

/** Header extras for staff: the stage and the reviewer (idea 1). */
export function ReviewChips({ r }: { r: FilingReview }) {
  const d = r.detail;
  if (!r.staff || !d) return null;
  return (
    <>
      <SChip tone={r.approved ? 'ok' : (STAGE_TONE[d.stage] ?? 'idle')} raw>
        {r.approved ? 'Approved' : d.stageLabel}
      </SChip>
      <span className="text-[12.5px] text-ink-muted">Reviewer: {d.reviewer?.name ?? 'not set'}</span>
    </>
  );
}

/** The reviewer's note when the filing came back (idea 2). Staff only; a client never sees it. */
export function SentBackBanner({ r }: { r: FilingReview }) {
  const d = r.detail;
  if (!r.staff || !d || d.stage !== 'rework' || !d.reviewNote) return null;
  return (
    <div role="status" className="border-b border-line-soft px-5 py-3">
      <p className="rounded-md bg-danger-soft px-3 py-2.5 text-[13px] text-danger">
        <span className="font-medium">Sent back:</span> {d.reviewNote}
      </p>
    </div>
  );
}

/**
 * The main footer button, in place of "Open compliance". It follows the stage:
 * Submit for review, Waiting for review, Approve and Send back, Resubmit, or Approved.
 */
export function ReviewActions({ r }: { r: FilingReview }) {
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState('');
  const d = r.detail;
  if (!r.staff || !d || d.filedOn) return null;

  if (sending) {
    return (
      <form
        className="flex min-w-0 flex-1 basis-full items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const text = note.trim();
          if (!text) return;
          void r.sendBack(text).then((ok) => {
            if (ok) {
              setSending(false);
              setNote('');
            }
          });
        }}
      >
        <input
          aria-label="What should change?"
          placeholder="What should change?"
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
          // eslint-disable-next-line jsx-a11y/no-autofocus -- the form opens on purpose to type the note
          autoFocus
          className="h-8 min-w-0 flex-1 rounded-md border border-line bg-surface px-2.5 text-[13px] text-ink outline-none focus:border-brand"
        />
        <Button size="sm" type="submit" disabled={!note.trim() || r.busy}>
          Send back
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={() => setSending(false)}>
          Cancel
        </Button>
      </form>
    );
  }

  if (d.stage === 'review') {
    if (!d.can.approve) {
      return (
        <Button size="sm" disabled title="A manager or the reviewer approves it. Nobody approves their own submission.">
          Waiting for review
        </Button>
      );
    }
    return (
      <>
        <Button size="sm" variant="secondary" disabled={r.busy} onClick={() => setSending(true)}>
          Send back
        </Button>
        <Button size="sm" disabled={r.busy} onClick={r.approve}>
          Approve
        </Button>
      </>
    );
  }

  if (r.approved) {
    return (
      <SChip tone="ok" raw>
        Approved · ready to file
      </SChip>
    );
  }

  if (!d.can.submit) return null;
  const label = d.stage === 'rework' ? 'Resubmit' : 'Submit for review';
  return (
    <Button
      size="sm"
      disabled={r.busy || !r.hasProof}
      title={r.hasProof ? `Send to ${d.reviewer?.name ?? 'the reviewer'} for review` : 'Add at least one proof file first'}
      onClick={r.submit}
    >
      <Send size={14} strokeWidth={1.6} aria-hidden /> {label}
    </Button>
  );
}
