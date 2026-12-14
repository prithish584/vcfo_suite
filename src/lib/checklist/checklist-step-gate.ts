import {
  coerceStatusCode,
  getActiveCatalogItems,
  type ChecklistItem,
  type ChecklistResponsibleRole,
  type StatusCode,
} from '@/data/checklist';
import { isClientSubmissionLocked } from '@/lib/checklist/checklist-item-lock';
import { isLeadRequestPending, isReviewRejected } from '@/lib/checklist/checklist-item-review';
import type { ChecklistItemStateSlice } from '@/lib/checklist/checklist-state-key';
import {
  isDirectFlowStep,
  isDirectFlowStepComplete,
  isWaitingOnLead,
} from '@/lib/incorporation/pre-inc-direct-flow';

export type ChecklistStepGateKind = 'done' | 'active' | 'waiting' | 'locked';
export type ChecklistGateViewer = 'client' | 'staff' | 'intern';

export interface ChecklistStepGate {
  kind: ChecklistStepGateKind;
  /** Title of the current incomplete step that blocks this one. */
  blockedByTitle?: string;
  canOpen: boolean;
  canEdit: boolean;
  /** User-facing copy. Never "access denied". */
  message: string | null;
  /** Settled because the step does not apply (an LLP's board resolution): drawn empty, never as a green tick. */
  notApplicable?: true;
}

const WAITING_CLIENT = 'Waiting on the client…';
const WAITING_LEAD = 'Waiting on your project lead…';
const WAITING_MANAGER = 'Waiting on your manager…';
const WAITING_YOUR_APPROVAL = 'Waiting on your approval…';
const WAITING_FILLERS = 'Waiting on the client or the project lead…';

export function checklistGateViewerFrom(
  variant: 'admin' | 'client',
  role?: string | null,
): ChecklistGateViewer {
  if (variant === 'client' || role === 'client') return 'client';
  if (role === 'intern') return 'intern';
  return 'staff';
}

/** Intern leads can open and fill any catalog step; sequence `kind` is unchanged. */
function internViewerAccess(gate: ChecklistStepGate): ChecklistStepGate {
  return {
    ...gate,
    canOpen: true,
    canEdit: true,
    message: gate.kind === 'locked' ? null : gate.message,
  };
}

function ownerParty(item: ChecklistItem): ChecklistResponsibleRole {
  return item.responsibleRole === 'client' ? 'client' : 'intern';
}

function viewerOwnsStep(item: ChecklistItem, viewer: ChecklistGateViewer): boolean {
  const owner = ownerParty(item);
  return viewer === 'client' ? owner === 'client' : owner === 'intern';
}

function waitingMessage(item: ChecklistItem): string {
  return ownerParty(item) === 'client' ? WAITING_CLIENT : WAITING_LEAD;
}

/** A lead request sits with the manager: nobody else's turn, whoever is looking. */
function pendingApprovalMessage(viewer: ChecklistGateViewer): string {
  if (viewer === 'intern') return WAITING_MANAGER;
  if (viewer === 'staff') return WAITING_YOUR_APPROVAL;
  return WAITING_LEAD;
}

function lockedMessage(title: string): string {
  return `This opens after ${title} is complete.`;
}

/**
 * Terminal complete for sequencing: N/A, delivered, approved/marked complete,
 * or client submit — not a save draft. Rejected / unlocked-for-correction
 * re-opens the step so later items re-lock. A lead's request for approval is
 * not complete either: the tick, and the next step, wait for the manager.
 */
export function isChecklistStepSequentiallyComplete(
  status: StatusCode,
  slice?: ChecklistItemStateSlice | null,
  itemId?: string,
): boolean {
  if (status === 'not-applicable') return true;
  // Pre-incorporation direct flow: Submit completes the step; old approval-era
  // states are read through the policy module (section 3.12 of the spec).
  if (itemId && isDirectFlowStep(itemId)) {
    return isDirectFlowStepComplete(itemId, { ...(slice ?? {}), status });
  }
  if (isReviewRejected(slice)) return false;
  if (isLeadRequestPending(slice)) return false;

  const reopened = (slice?.unlockedFields?.length ?? 0) > 0;
  if (reopened) return false;

  if (status === 'completed') return true;
  if (slice?.deliveredToClientAt?.trim()) return true;
  if (isClientSubmissionLocked(slice) && Boolean(slice?.clientSubmittedAt?.trim())) return true;
  return false;
}

/**
 * The current direct-flow step: the client and the lead both fill it. After a
 * client submit that stopped on lead-only fields it waits on the lead.
 *
 * `fillsSetup` is the staff person's "Company setup forms" Edit box (Z2). Undefined keeps the old
 * rule (the lead fills, other staff wait). A staff filler fills like the lead, lead-only fields too.
 */
function directFlowCurrentGate(viewer: ChecklistGateViewer, waitingOnLead: boolean, fillsSetup?: boolean): ChecklistStepGate {
  const staffFills = viewer === 'client' ? false : fillsSetup ?? viewer === 'intern';
  if (staffFills) return { kind: 'active', canOpen: true, canEdit: true, message: null };
  if (waitingOnLead) {
    return { kind: 'waiting', canOpen: true, canEdit: false, message: WAITING_LEAD };
  }
  if (viewer === 'client') return { kind: 'active', canOpen: true, canEdit: true, message: null };
  return { kind: 'waiting', canOpen: true, canEdit: false, message: WAITING_FILLERS };
}

export function gateDisplayStatus(
  status: StatusCode,
  gate: ChecklistStepGate | undefined,
): StatusCode {
  if (gate?.kind === 'locked' && status === 'overdue') return 'not-started';
  // A re-requested step keeps `completed` from its earlier accept; while the
  // manager decides again it is not done, and the badge must not say so.
  if (gate?.kind === 'waiting' && status === 'completed') return 'in-progress';
  return status;
}

/**
 * Steps that moved later in the order. First board meeting moved behind Company letterhead
 * (owner, 14 Dec 2026). An engagement that had already finished the board meeting before the
 * move keeps it as done, even while the letterhead step now in front of it is still open,
 * so finished work is never shown locked again. FC-GPR moved behind the nominee shareholder
 * step (MGT-4/5/6) on the same day, so an FC-GPR already finished stays done too.
 */
const MOVED_LATER = new Set(['post-1', 'post-7']);

export function gateChecklistSteps(params: {
  items: readonly ChecklistItem[];
  state?: Record<string, ChecklistItemStateSlice | undefined>;
  viewer: ChecklistGateViewer;
  /** The viewer's "Company setup forms" Edit box (src/lib/access/company-setup.ts); undefined = old rule. */
  fillsSetup?: boolean;
}): Record<string, ChecklistStepGate> {
  const { items, state = {}, viewer, fillsSetup } = params;
  const complete = items.map((item) =>
    isChecklistStepSequentiallyComplete(
      coerceStatusCode(state[item.id]?.status),
      state[item.id],
      item.id,
    ),
  );
  const currentIndex = complete.findIndex((done) => !done);
  const blockerTitle =
    currentIndex >= 0 ? items[currentIndex]?.title : undefined;

  const out: Record<string, ChecklistStepGate> = {};
  items.forEach((item, index) => {
    // N/A is settled wherever it sits in the sequence (an independent
    // company's board-resolution steps, say) — never "opens after".
    const notApplicable = state[item.id]?.status === 'not-applicable';
    const directFlow = isDirectFlowStep(item.id);
    if (complete[index] && (notApplicable || MOVED_LATER.has(item.id) || currentIndex < 0 || index < currentIndex)) {
      out[item.id] = {
        kind: 'done',
        canOpen: true,
        // A manager reads a submitted direct-flow step; reopening is separate.
        canEdit: viewer === 'staff' && !directFlow,
        message: null,
        ...(notApplicable ? { notApplicable: true as const } : {}),
      };
      return;
    }

    if (directFlow && (currentIndex < 0 || index === currentIndex)) {
      out[item.id] = directFlowCurrentGate(viewer, isWaitingOnLead(item.id, state[item.id]), fillsSetup);
      return;
    }

    if (directFlow && viewer === 'client') {
      // The client may read ahead; the form stays read-only until it opens.
      out[item.id] = {
        kind: 'locked',
        blockedByTitle: blockerTitle,
        canOpen: true,
        canEdit: false,
        message: blockerTitle ? lockedMessage(blockerTitle) : 'This opens after the previous step is complete.',
      };
      return;
    }

    if (currentIndex < 0 || index === currentIndex) {
      if (isLeadRequestPending(state[item.id])) {
        out[item.id] = {
          kind: 'waiting',
          canOpen: true,
          canEdit: false,
          message: pendingApprovalMessage(viewer),
        };
        return;
      }
      const owns = viewerOwnsStep(item, viewer);
      if (owns) {
        out[item.id] = {
          kind: 'active',
          canOpen: true,
          canEdit: true,
          message: null,
        };
      } else {
        out[item.id] = {
          kind: 'waiting',
          canOpen: true,
          canEdit: false,
          message: waitingMessage(item),
        };
      }
      return;
    }

    out[item.id] = {
      kind: 'locked',
      blockedByTitle: blockerTitle,
      canOpen: false,
      canEdit: false,
      message: blockerTitle ? lockedMessage(blockerTitle) : 'This opens after the previous step is complete.',
    };
  });

  if (viewer === 'intern') {
    for (const id of Object.keys(out)) {
      // A lead whose profile has no "Company setup forms" Edit box reads company setup steps only.
      if (fillsSetup === false && isDirectFlowStep(id)) {
        out[id] = { ...out[id]!, canOpen: true, canEdit: false };
        continue;
      }
      out[id] = internViewerAccess(out[id]!);
    }
  }

  return out;
}

export function gateActiveCatalog(
  state: Record<string, ChecklistItemStateSlice | undefined> | undefined,
  viewer: ChecklistGateViewer,
  opts: { fillsSetup?: boolean } = {},
): Record<string, ChecklistStepGate> {
  return gateChecklistSteps({
    items: getActiveCatalogItems(),
    state,
    viewer,
    fillsSetup: opts.fillsSetup,
  });
}

export function getStepGate(
  gates: Record<string, ChecklistStepGate>,
  itemId: string,
): ChecklistStepGate {
  // Fail closed. An id missing from the map means the gate was never computed
  // for it, which is not evidence the step is open. UI-only defence in depth —
  // the server still decides through `sequentialLockMessage`.
  return (
    gates[itemId] ?? {
      kind: 'locked',
      canOpen: false,
      canEdit: false,
      message: 'This opens after the previous step is complete.',
    }
  );
}

/** Server-side: user-facing reason if this catalog item is still locked. */
export function sequentialLockMessage(
  itemId: string,
  state: Record<string, ChecklistItemStateSlice | undefined> | undefined,
): string | null {
  const catalog = getActiveCatalogItems();
  if (!catalog.some((item) => item.id === itemId)) return null;
  const gate = gateChecklistSteps({ items: catalog, state, viewer: 'staff' })[itemId];
  return gate?.kind === 'locked' ? gate.message : null;
}

/**
 * Steps whose wait a lead should see before starting, not only at "Request approval". A lead may
 * fill any step ahead, so the lock is normally silent for them; FC-GPR is filed only after the
 * nominee shareholder step (MGT-4/5/6), and the lead is told so up front (owner, 14 Dec 2026).
 */
const LEAD_SEES_WAIT = new Set(['post-7']);

/** The up-front notice for a lead on a step that still waits on an earlier one, else null. */
export function leadAheadNotice(
  itemId: string,
  state: Record<string, ChecklistItemStateSlice | undefined> | undefined,
): string | null {
  if (!LEAD_SEES_WAIT.has(itemId)) return null;
  const lock = sequentialLockMessage(itemId, state);
  if (!lock) return null;
  return `${lock} You can fill it now, and ask your manager to approve it once that step is done.`;
}

/**
 * A save refused because the step is still behind the sequential lock. Routes answer it
 * with 409 and the lock message.
 */
export class ChecklistStepLockedError extends Error {
  readonly status = 409;
  constructor(message: string) {
    super(message);
    this.name = 'ChecklistStepLockedError';
  }
}

type StepPatchLike = Pick<
  ChecklistItemStateSlice,
  'status' | 'reviewStatus' | 'deliveredToClientAt' | 'completedOn'
>;

/**
 * Server-side, for staff saves: the lock message when this patch would move a locked step
 * forward, else null.
 *
 * A locked step is not late, not in progress and not done for anyone. Staff may still save
 * answers, notes, assignments and drafts on it ahead of time (a lead prepares a later step),
 * so only these moves are refused:
 *   - a status change to in progress, awaiting client, overdue or completed;
 *   - a request for approval or an accept (`reviewStatus` reviewing or accepted, when it
 *     was not already so);
 *   - a new delivery or completion stamp.
 * These stay allowed: moving the status back to not started, marking the step not
 * applicable (a manager settles a parent-entity step by hand), a reject, and a reopen of a
 * step that already reads complete (its status goes back to in progress).
 */
export function staffStatusLockMessage(
  itemId: string,
  patch: Partial<StepPatchLike>,
  state: Record<string, ChecklistItemStateSlice | undefined> | undefined,
): string | null {
  const lock = sequentialLockMessage(itemId, state);
  if (!lock) return null;
  const slice = state?.[itemId];
  const prevStatus = coerceStatusCode(slice?.status);

  const next = patch.status;
  const reopen =
    next === 'in-progress' && isChecklistStepSequentiallyComplete(prevStatus, slice, itemId);
  const statusMoves =
    next !== undefined &&
    next !== prevStatus &&
    next !== 'not-started' &&
    next !== 'not-applicable' &&
    !reopen;
  const review = patch.reviewStatus;
  const reviewMoves =
    (review === 'reviewing' || review === 'accepted') && review !== slice?.reviewStatus;
  const stamped =
    (Boolean(patch.deliveredToClientAt?.trim()) && !slice?.deliveredToClientAt?.trim()) ||
    (Boolean(patch.completedOn?.trim()) && !slice?.completedOn?.trim());

  return statusMoves || reviewMoves || stamped ? lock : null;
}
