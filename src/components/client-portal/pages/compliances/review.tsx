'use client';

/**
 * The approval chain in the filing side panel (owner, 15 and 16 Dec 2026,
 * `src/lib/compliance-tasks/approval-chain.ts`). The panel reuses the statutory workflow of the full
 * filing page (`PATCH /api/compliances/statutory/:instanceId`, `updateStatutory`):
 *
 *   Lead prepares ──Submit──► Manager review ──Approve──► Admin approval
 *        ▲                         │ send back                │ File direct  │ Send to the client
 *        └─────────────────────────┘                          ▼              ▼
 *                                                    Ready to file ◄── Client approval (query → Lead)
 *                                                          │ Send filing details (date + proof)
 *                                                          ▼
 *                                         Filing check ──Approve──► Filed (proofs go to the vault)
 *
 *  - Submit needs at least one proof file (decision C); the filing details need an
 *    acknowledgement or a challan (Q5). The server checks both.
 *  - Nobody approves their own work (decision B); `can.approve` is false for them.
 *  - A disabled Submit says why next to it (no hover needed on a touch screen), and the reason is
 *    a link that opens the Add proof file picker.
 *  - The client sees only its own step: Approve, or Raise a query (`ClientApprovalActions`).
 */
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, MessageSquare, Send } from 'lucide-react';
import type { PortalFiling } from '@/lib/client-portal/compliances';
import { todayIso } from '@/lib/client-portal/compliances';
import { hasFilingProof } from '@/lib/compliance-tasks/approval-chain';
import { useClientReview, useStatutory, useStatutoryAction, type StatutoryDetailDto } from '@/views/compliances/tasks/api';
import { Button } from '@/components/ui/button';
import { Chip as SChip, type ChipTone } from '@/components/ui/spectrum-chip';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { toastSaved } from '@/components/ui/toast-saved';
import { errorMessage, toastError } from '@/lib/toast-errors';
import { usePortal } from '../../PortalProvider';
import { COMP_KEY, useProofs } from './api';
import { addProofId } from './proof-ids';

export type AdminRouteChoice = 'direct' | 'client';

export interface FilingReview {
  staff: boolean;
  detail: StatutoryDetailDto | undefined;
  /** True once it is approved (by the admin, or the client) and it is not yet filed. */
  approved: boolean;
  hasProof: boolean;
  /** An acknowledgement or a challan is attached, so the filing details may go for the check. */
  hasFilingProof: boolean;
  busy: boolean;
  submit: () => void;
  /** Approve at the current step. At the admin step, `route` says file direct or send to the client. */
  approve: (route?: AdminRouteChoice, remember?: boolean) => void;
  sendBack: (note: string) => Promise<boolean>;
  sendFiling: (filedOn: string) => Promise<boolean>;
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
  const step = detail?.chain?.step;
  const approved = !f.filedOn && (step ? step === 'to-file' : Boolean(detail?.filledBySbc.approvedOn) && detail?.stage !== 'review' && detail?.stage !== 'rework');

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

  const approve = (route?: AdminRouteChoice, remember?: boolean) => {
    if (step === 'filing') {
      void run(act.mutateAsync({ action: 'approve' }), 'Filing details approved', 'Filed. The papers go to the client’s folders.');
    } else if (step === 'admin') {
      void run(
        act.mutateAsync({ action: 'approve', route: route ?? detail?.chain.defaultRoute ?? 'direct', remember }),
        route === 'client' ? 'Sent to the client' : 'Approved',
        route === 'client' ? 'The client approves it next.' : `${detail?.owner?.name ?? 'The lead'} files it next.`,
      );
    } else {
      void run(act.mutateAsync({ action: 'approve' }), 'Sent for admin approval', 'An admin approves it next.');
    }
  };

  return {
    staff,
    detail,
    approved,
    hasProof: (proofs.data?.length ?? 0) > 0,
    hasFilingProof: hasFilingProof((proofs.data ?? []).map((p) => p.kind)),
    busy: act.isPending,
    submit: () => void run(act.mutateAsync({ action: 'submit' }), 'Submitted for review', `${detail?.reviewer?.name ?? 'The reviewer'} reviews it next.`),
    approve,
    sendBack: (note: string) => run(act.mutateAsync({ action: 'send-back', note }), 'Sent back', step === 'admin' ? 'The manager looks at it again.' : `${detail?.owner?.name ?? 'The owner'} reworks it.`),
    sendFiling: (filedOn: string) => run(act.mutateAsync({ action: 'send-filing', filedOn }), 'Filing details sent', 'The manager checks them next.'),
  };
}

const STAGE_TONE: Record<string, ChipTone> = {
  review: 'violet',
  rework: 'bad',
  'in-progress': 'prog',
  waiting: 'warn',
  completed: 'ok',
};

/** Header extras for staff: the step and the reviewer (idea 1). */
export function ReviewChips({ r }: { r: FilingReview }) {
  const d = r.detail;
  if (!r.staff || !d) return null;
  return (
    <>
      <SChip tone={r.approved ? 'ok' : (STAGE_TONE[d.stage] ?? 'idle')} raw>
        {r.approved ? 'Approved' : d.stageLabel}
      </SChip>
      <span className="text-[12.5px] text-ink-muted">
        {d.chain?.nextActor ? `Next: ${d.chain.nextActor}` : `Reviewer: ${d.reviewer?.name ?? 'not set'}`}
      </span>
    </>
  );
}

/** The note when the filing came back: a send back, a client query, or filing details to fix. Staff only. */
export function SentBackBanner({ r }: { r: FilingReview }) {
  const d = r.detail;
  if (!r.staff || !d || !d.reviewNote) return null;
  const back = d.stage === 'rework' || (r.approved && d.chain?.step === 'to-file') || d.chain?.step === 'manager';
  if (!back) return null;
  const query = d.reviewNote.startsWith('Client query:');
  return (
    <div role="status" className="border-b border-line-soft px-5 py-3">
      <p className="rounded-md bg-danger-soft px-3 py-2.5 text-[13px] text-danger">
        {query ? (
          d.reviewNote
        ) : (
          <>
            <span className="font-medium">Sent back:</span> {d.reviewNote}
          </>
        )}
      </p>
    </div>
  );
}

/** Words for the person who acts next, in the disabled button. */
function waitingFor(d: StatutoryDetailDto): string {
  switch (d.chain?.step) {
    case 'admin':
      return 'Waiting for admin approval';
    case 'client':
      return 'Waiting for the client';
    case 'filing':
      return 'Waiting for the filing check';
    default:
      return 'Waiting for review';
  }
}

/**
 * The main footer buttons, in place of "Open compliance". They follow the chain step:
 * Submit, Approve and Send back, File direct or Send to the client, Send filing details,
 * or a waiting button for the person who does not act at this step.
 */
export function ReviewActions({ r, f }: { r: FilingReview; f: PortalFiling }) {
  const [sending, setSending] = useState(false);
  const [filing, setFiling] = useState(false);
  const [note, setNote] = useState('');
  const [filedOn, setFiledOn] = useState(todayIso());
  const [remember, setRemember] = useState(false);
  const d = r.detail;
  if (!r.staff || !d || d.filedOn) return null;
  const step = d.chain?.step;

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

  if (filing) {
    return (
      <form
        className="flex min-w-0 flex-1 basis-full items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void r.sendFiling(filedOn).then((ok) => ok && setFiling(false));
        }}
      >
        <label className="text-[12.5px] text-ink-muted" htmlFor="filing-on">
          Filed on
        </label>
        <input
          id="filing-on"
          type="date"
          value={filedOn}
          max={todayIso()}
          onChange={(e) => setFiledOn(e.target.value)}
          className="h-8 rounded-md border border-line bg-surface px-2 text-[13px] text-ink outline-none focus:border-brand"
        />
        <Button size="sm" type="submit" disabled={!filedOn || r.busy || !r.hasFilingProof}>
          Send for check
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={() => setFiling(false)}>
          Cancel
        </Button>
      </form>
    );
  }

  const inReview = step === 'manager' || step === 'admin' || step === 'filing' || (!step && d.stage === 'review');
  if (inReview) {
    if (!d.can.approve) {
      return (
        <Button size="sm" disabled title="Another person acts at this step. Nobody approves their own work.">
          {waitingFor(d)}
        </Button>
      );
    }
    if (step === 'admin' && d.can.chooseRoute) {
      const def = d.chain.defaultRoute;
      return (
        <>
          <Button size="sm" variant="ghost" disabled={r.busy} onClick={() => setSending(true)}>
            Send back
          </Button>
          <label className="flex items-center gap-1.5 text-[12px] text-ink-muted" title="Use this choice for this client and compliance next time">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Remember
          </label>
          <Button size="sm" variant={def === 'client' ? 'default' : 'secondary'} disabled={r.busy} onClick={() => r.approve('client', remember)}>
            <MessageSquare size={14} strokeWidth={1.6} aria-hidden /> Send to the client
          </Button>
          <Button size="sm" variant={def === 'direct' ? 'default' : 'secondary'} disabled={r.busy} onClick={() => r.approve('direct', remember)}>
            <Check size={14} strokeWidth={1.6} aria-hidden /> File direct
          </Button>
        </>
      );
    }
    return (
      <>
        <Button size="sm" variant="secondary" disabled={r.busy} onClick={() => setSending(true)}>
          Send back
        </Button>
        <Button size="sm" disabled={r.busy} onClick={() => r.approve()}>
          {step === 'filing' ? 'Approve filing details' : 'Approve'}
        </Button>
      </>
    );
  }

  if (step === 'client') {
    return (
      <SChip tone="warn" raw>
        Waiting for the client
      </SChip>
    );
  }

  if (r.approved) {
    if (!d.can.sendFiling) {
      return (
        <SChip tone="ok" raw>
          Approved · ready to file
        </SChip>
      );
    }
    return (
      <Button
        size="sm"
        disabled={r.busy || !r.hasFilingProof}
        title={r.hasFilingProof ? 'Filed it on the portal? Send the date for the filing check.' : 'Add the acknowledgement or the challan first'}
        onClick={() => setFiling(true)}
      >
        <Send size={14} strokeWidth={1.6} aria-hidden /> Send filing details
      </Button>
    );
  }

  if (!d.can.submit) return null;
  const label = d.stage === 'rework' ? 'Resubmit' : 'Submit for review';
  const noteId = `submit-why-${f.id}`;
  const blocker = firstBlocker([
    { when: !r.hasProof, reason: 'Add a proof file first', to: () => document.getElementById(addProofId(f.id))?.click() },
  ]);
  return (
    <>
      <SubmitBlockNote id={noteId} blocker={blocker} />
      <Button
        size="sm"
        disabled={r.busy || !r.hasProof}
        title={r.hasProof ? `Send to ${d.reviewer?.name ?? 'the reviewer'} for review` : undefined}
        aria-describedby={blocker ? noteId : undefined}
        onClick={r.submit}
      >
        <Send size={14} strokeWidth={1.6} aria-hidden /> {label}
      </Button>
    </>
  );
}

/**
 * The client's own step (Q6, Q7): the admin sent the filing for the client's approval. The client
 * approves it, so the firm files it, or raises a query, which goes back to the firm. Clients only.
 */
export function ClientApprovalActions({ f }: { f: PortalFiling }) {
  const { engagementId } = usePortal();
  const client = !engagementId;
  const q = useStatutory(f.id, client && !f.filedOn);
  const act = useClientReview(f.id);
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const d = q.data;
  if (!client || !d || f.filedOn || !d.can.clientApprove) return null;

  const run = async (p: Promise<unknown>, ok: string, sub: string) => {
    try {
      await p;
      void qc.invalidateQueries({ queryKey: COMP_KEY });
      toastSaved(ok, { kind: 'saved', sub });
      return true;
    } catch (e) {
      toastError(errorMessage(e, 'Could not save your answer'));
      return false;
    }
  };

  if (asking) {
    return (
      <form
        className="flex min-w-0 flex-1 basis-full items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const text = note.trim();
          if (!text) return;
          void run(act.mutateAsync({ action: 'query', note: text }), 'Query sent', 'The team answers it and sends the filing again.').then((ok) => ok && setAsking(false));
        }}
      >
        <input
          aria-label="Your question"
          placeholder="What should we check?"
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
          // eslint-disable-next-line jsx-a11y/no-autofocus -- the form opens on purpose to type the question
          autoFocus
          className="h-8 min-w-0 flex-1 rounded-md border border-line bg-surface px-2.5 text-[13px] text-ink outline-none focus:border-brand"
        />
        <Button size="sm" type="submit" disabled={!note.trim() || act.isPending}>
          Send query
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={() => setAsking(false)}>
          Cancel
        </Button>
      </form>
    );
  }

  return (
    <>
      <Button size="sm" variant="secondary" disabled={act.isPending} onClick={() => setAsking(true)}>
        <MessageSquare size={14} strokeWidth={1.6} aria-hidden /> Raise a query
      </Button>
      <Button size="sm" disabled={act.isPending} onClick={() => void run(act.mutateAsync({ action: 'approve' }), 'Approved', 'The team files it next.')}>
        <Check size={14} strokeWidth={1.6} aria-hidden /> Approve
      </Button>
    </>
  );
}
