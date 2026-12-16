/**
 * APPROVAL CHAIN — Lead → Manager → Admin (→ Client) → Lead files → Manager checks the filing.
 * Owner decision, 15 and 16 Dec 2026 (`approval-matrix-plan.md` v2). PURE: no db, no clock.
 *
 *   1 Lead prepares (stage in-progress / rework)      Lead and Manager edit and upload
 *        │ Send for manager review                   (a manager's own work goes straight to 3)
 *   2 Manager review   (stage review, step manager)  ── send back ──► 1 (rework)
 *        │ Send for admin approval
 *   3 Admin approval   (stage review, step admin)    ── send back ──► 2
 *        │ Approve: file direct ─────────────────────────────┐
 *        │ Approve: send to the client                       │
 *   3b Client approval (stage waiting, step client)  ── query ──► 1 (rework)
 *        │ Client approves                                   │
 *   4 Ready to file    (stage in-progress, approved) ◄───────┘
 *        │ Lead files on the portal and sends the filing details
 *   5 Filing check     (stage review, step filing)   ── send back ──► 4 with a note
 *        │ Manager approves (an admin, when a manager or admin filed it)
 *   6 Filed            (stage completed)
 *
 * Decision B stays: nobody approves their own work at any step.
 * A filing that was "Approved" before this chain (approvedOn set) reads as ready to file (4), and a
 * filing "Submitted for review" before it (stage review, no step) reads as manager review (2).
 */

import type { Stage } from './model';

export const REVIEW_STEPS = ['manager', 'admin', 'client', 'filing'] as const;
export type ReviewStep = (typeof REVIEW_STEPS)[number];

export const ADMIN_ROUTES = ['direct', 'client'] as const;
export type AdminRoute = (typeof ADMIN_ROUTES)[number];

export function isReviewStep(v: unknown): v is ReviewStep {
  return typeof v === 'string' && (REVIEW_STEPS as readonly string[]).includes(v);
}

export function isAdminRoute(v: unknown): v is AdminRoute {
  return typeof v === 'string' && (ADMIN_ROUTES as readonly string[]).includes(v);
}

/** The level a role works at in the chain. Developers and client partners take no part. */
export type ChainLevel = 'lead' | 'manager' | 'admin' | 'client' | null;

export function chainLevel(role: string | null | undefined): ChainLevel {
  switch (role) {
    case 'intern':
      return 'lead';
    case 'manager':
      return 'manager';
    case 'admin':
    case 'super_admin':
      return 'admin';
    case 'client':
      return 'client';
    default:
      return null;
  }
}

/** Where one filing stands in the chain. */
export interface ChainState {
  stage: Stage;
  /** Only meaningful with stage `review` or `waiting`; null elsewhere. */
  step: ReviewStep | null;
  /** The admin (or, after the client step, the client) approved it: it may be filed. */
  approved: boolean;
  filed: boolean;
  /** Who sent it into the current step. */
  sentBy: string | null;
  /** The role of `sentBy`, when known. */
  sentByRole: string | null;
  /** The manager who passed step 2 (so the same person cannot also pass step 3). */
  managerApprovedBy: string | null;
  /** The engagement reviewer (named manager), who may act at step 2. */
  reviewerId: string | null;
}

/** The step a filing is at, with the pre-chain fallbacks from the header. */
export function currentStep(s: Pick<ChainState, 'stage' | 'step' | 'approved' | 'filed'>): ReviewStep | 'prepare' | 'to-file' | 'filed' {
  if (s.filed || s.stage === 'completed') return 'filed';
  if (s.stage === 'review') return s.step === 'admin' || s.step === 'filing' ? s.step : 'manager';
  if (s.stage === 'waiting' && s.step === 'client') return 'client';
  if (s.approved) return 'to-file';
  return 'prepare';
}

export interface Actor {
  userId: string;
  role: string;
}

/** True when the actor may pass (approve or send back) the filing at its current step. */
export function mayDecide(s: ChainState, actor: Actor): boolean {
  const at = currentStep(s);
  const level = chainLevel(actor.role);
  if (s.sentBy && s.sentBy === actor.userId) return false;
  switch (at) {
    case 'manager':
      return level === 'manager' || level === 'admin' || (Boolean(s.reviewerId) && s.reviewerId === actor.userId && level !== 'client');
    case 'admin':
      return level === 'admin' && s.managerApprovedBy !== actor.userId;
    case 'client':
      return level === 'client';
    case 'filing': {
      // Q4: a manager's or admin's own filing is checked by an admin.
      const senderLevel = chainLevel(s.sentByRole);
      if (senderLevel === 'manager' || senderLevel === 'admin') return level === 'admin';
      return level === 'manager' || level === 'admin';
    }
    default:
      return false;
  }
}

/** True when the actor may send the work up (submit) from where it stands. */
export function maySubmit(s: ChainState, actor: Actor): boolean {
  const at = currentStep(s);
  const level = chainLevel(actor.role);
  if (level !== 'lead' && level !== 'manager' && level !== 'admin') return false;
  return at === 'prepare';
}

/** True when the actor may send the filing details (it was filed on the portal) for the check. */
export function maySendFiling(s: ChainState, actor: Actor): boolean {
  const level = chainLevel(actor.role);
  if (level !== 'lead' && level !== 'manager' && level !== 'admin') return false;
  return currentStep(s) === 'to-file';
}

/** Where a submit goes: a lead's work to the manager, a manager's or admin's own work to the admin. */
export function submitStep(actorRole: string): ReviewStep {
  const level = chainLevel(actorRole);
  return level === 'manager' || level === 'admin' ? 'admin' : 'manager';
}

/** The state after the person at the current step approves (not used for the filing check). */
export type Transition =
  | { stage: Stage; step: ReviewStep | null; approved: boolean }
  | { file: true };

export function approveTransition(s: ChainState, route: AdminRoute | null): Transition | null {
  switch (currentStep(s)) {
    case 'manager':
      return { stage: 'review', step: 'admin', approved: false };
    case 'admin':
      return route === 'client' ? { stage: 'waiting', step: 'client', approved: false } : { stage: 'in-progress', step: null, approved: true };
    case 'client':
      return { stage: 'in-progress', step: null, approved: true };
    case 'filing':
      return { file: true };
    default:
      return null;
  }
}

/** Where a send back (or a client query) puts the work. */
export function sendBackTransition(s: ChainState): { stage: Stage; step: ReviewStep | null; approved: boolean } | null {
  switch (currentStep(s)) {
    case 'manager':
      return { stage: 'rework', step: null, approved: false };
    case 'admin':
      return { stage: 'review', step: 'manager', approved: false };
    case 'client':
      // Q6: the client's query goes back to the lead, then the chain runs again.
      return { stage: 'rework', step: null, approved: false };
    case 'filing':
      return { stage: 'in-progress', step: null, approved: true };
    default:
      return null;
  }
}

/** The words a person reads for where the filing stands. `forClient` hides the firm's inside steps. */
export function chainLabel(s: Pick<ChainState, 'stage' | 'step' | 'approved' | 'filed'>, forClient: boolean): string | null {
  const at = currentStep(s);
  if (forClient) {
    if (at === 'client') return 'Waiting for your approval';
    if (at === 'manager' || at === 'admin' || at === 'filing') return 'In review';
    return null;
  }
  switch (at) {
    case 'manager':
      return 'Manager review';
    case 'admin':
      return 'Admin approval';
    case 'client':
      return 'Client approval';
    case 'filing':
      return 'Filing check';
    default:
      return null;
  }
}

/** Who acts next, in words, for chips and the approvals inbox. */
export function nextActorLabel(s: ChainState): string | null {
  switch (currentStep(s)) {
    case 'prepare':
      return 'Lead';
    case 'manager':
      return 'Manager';
    case 'admin':
      return 'Admin';
    case 'client':
      return 'Client';
    case 'to-file':
      return 'Lead';
    case 'filing': {
      const senderLevel = chainLevel(s.sentByRole);
      return senderLevel === 'manager' || senderLevel === 'admin' ? 'Admin' : 'Manager';
    }
    default:
      return null;
  }
}

/**
 * Q5: the filing details a lead sends need an acknowledgement (a return) or a challan (a payment).
 * A working is optional and stays with the firm.
 */
export function hasFilingProof(kinds: readonly string[]): boolean {
  return kinds.some((k) => k === 'acknowledgement' || k === 'challan');
}

/** Proof kinds. `working` and `return` were added with the chain; a client never sees a working. */
export const PROOF_KIND_LIST = ['acknowledgement', 'challan', 'return', 'working', 'certificate', 'other'] as const;
export type ProofKind = (typeof PROOF_KIND_LIST)[number];

export const PROOF_KIND_LABEL: Record<ProofKind, string> = {
  acknowledgement: 'Acknowledgement',
  challan: 'Challan',
  return: 'Return',
  working: 'Working',
  certificate: 'Certificate',
  other: 'Other',
};

/** The kind a file most likely is, from its name, when the person did not pick one. */
export function guessProofKind(fileName: string): ProofKind {
  const n = fileName.toLowerCase();
  if (/challan|pmt[\s_-]?06|itns|281/.test(n)) return 'challan';
  if (/(^|[^a-z])(ack|arn|srn)([^a-z]|$)|acknowledg|receipt/.test(n)) return 'acknowledgement';
  if (/working|computation|recon|(^|[^a-z])reco([^a-z]|$)|calc/.test(n)) return 'working';
  if (/return|gstr|draft|form/.test(n)) return 'return';
  return 'other';
}

/** True for a proof kind the client may see. */
export function clientMaySeeProof(kind: string): boolean {
  return kind !== 'working';
}

/** The workflow columns the chain reads. Every field may be missing on a filing from before the chain. */
export interface ChainWorkflowFields {
  reviewStep?: string | null;
  submittedBy?: string | null;
  managerApprovedBy?: string | null;
  adminApprovedBy?: string | null;
  filingSentBy?: string | null;
}

/** Who sent the filing into a step. The checks in `mayDecide` compare the actor with this person. */
export function sentByAt(at: ReturnType<typeof currentStep>, wf: ChainWorkflowFields | null): string | null {
  switch (at) {
    case 'manager':
    case 'admin':
      return wf?.submittedBy ?? null;
    case 'client':
      return wf?.adminApprovedBy ?? null;
    case 'filing':
      return wf?.filingSentBy ?? null;
    default:
      return null;
  }
}

/** The chain state of one filing from its stage, workflow row and filing details. */
export function chainStateOf(input: {
  stage: Stage;
  workflow: ChainWorkflowFields | null;
  approvedOn: string | null | undefined;
  filed: boolean;
  reviewerId: string | null;
  /** The role of the person who sent the filing details, when the filing is at the filing check. */
  filingSentByRole?: string | null;
}): ChainState {
  const step = isReviewStep(input.workflow?.reviewStep) ? input.workflow.reviewStep : null;
  const base = { stage: input.stage, step, approved: Boolean(input.approvedOn), filed: input.filed };
  const at = currentStep(base);
  return {
    ...base,
    sentBy: sentByAt(at, input.workflow),
    sentByRole: at === 'filing' ? (input.filingSentByRole ?? null) : null,
    managerApprovedBy: input.workflow?.managerApprovedBy ?? null,
    reviewerId: input.reviewerId,
  };
}

/** The plain words for a refused chain action, by its error code. The API sends the code. */
export const CHAIN_ERROR_TEXT: Record<string, string> = {
  own_submission: 'Nobody approves their own work. Another person approves it.',
  not_your_step: 'Another person acts at this step.',
  route_required: 'Choose file direct or send to the client.',
  not_at_client_step: 'This filing is not waiting for the client.',
  not_ready_to_file: 'This filing is not approved yet. It is filed after approval.',
  filing_proof_required: 'Add the acknowledgement or the challan first.',
};

/** The status `PATCH /api/filings/:id/status` returns when a "Mark filed" sent the details for the check. */
export const FILING_CHECK_STATUS = 'filing-check';
