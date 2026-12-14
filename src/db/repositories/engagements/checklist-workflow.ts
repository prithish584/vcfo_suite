import 'server-only';
import type { AuthContext } from '@/auth/guards';
import { getItem } from '@/data/checklist';
import {
  type ChecklistItemStateSlice,
  type ClientFillRequest,
  normalizeEngagementChecklistState,
} from '@/lib/checklist/checklist-state-key';
import {
  buildClientFillRequest,
  canRequestClientFill,
  decideClientFillRequest as applyClientFillDecision,
  fulfillClientFillRequest,
  isClientFillPending,
  type ClientFillDecision,
} from '@/lib/checklist/checklist-client-fill';
import { buildManagerApproval } from '@/lib/checklist/checklist-step-approval';
import { extractItemResponses, responseFieldIdsForItem } from '@/lib/checklist/checklist-responses';
import { filedInc22Address } from '@/lib/checklist/registered-office-responses';
import {
  canRoleEditField,
  directReopenPatch,
  directSubmitPatch,
  clientOnlyFieldsChangedBy,
  isDirectFlowStep,
  isDirectFlowStepComplete,
  isWaitingOnLead,
  lastEditedPatch,
  stripClientOnlyResponses,
  stripLeadOnlyResponses,
  waitingOnLeadPatch,
} from '@/lib/incorporation/pre-inc-direct-flow';
import { validateStepAgainstState } from '@/lib/checklist/checklist-step-validation';
import { clientChangesNameExpiry } from '@/lib/checklist/name-approval-expiry';
import { LEGACY_ENGAGEMENT_IDS, engagementDbId } from '@/lib/projects/legacy-engagement-ids';
import { auditChecklistItemPatch, recordAuditEvent } from '@/db/repositories/audit-events';
import { isFirmWideAdmin } from '@/lib/auth';
import { holdsApprove, NO_APPROVE_BOX, OWN_REQUEST, selfApprovalReason } from '@/lib/access/approve';
import { fillsCompanySetup } from '@/lib/access/company-setup';
import {
  ChecklistStepLockedError,
  sequentialLockMessage,
  staffStatusLockMessage,
} from '@/lib/checklist/checklist-step-gate';
import { isAwaitingReview } from '@/lib/checklist/checklist-item-review';
import { pre1DefaultsToStore } from '@/lib/checklist/checklist-pre1-validation';
import { complianceTriggersChanged } from '@/lib/compliance/extract-triggers';
import type { EngagementChecklistState } from './scope';
import { getEngagementById, toAppEngagement, assertEngagementAccess, checklistStateFromRow, leadContextFor } from './read';
import { recordIncorporation, updateChecklistState, updateEngagement } from './write';

/** A send-back on a step nobody sent for approval (BUG-03). The review route answers 409. */
export const NOTHING_TO_REVIEW = 'nothing_to_review';

/** The certificate of incorporation step: completing it starts the post-incorporation stage. */
const COI_STEP_ID = 'pre-12';

/**
 * Rebuilds the compliance calendar after a save changed one of its dates (the incorporation date,
 * or a GST, TAN, PF, ESI or PT registration date). Periods before a registration's date then
 * leave the calendar instead of staying overdue (BUG-15). Never throws.
 */
async function regenerateCalendar(engagementDbId: string): Promise<void> {
  try {
    const { requestComplianceRegenerate } = await import('@/lib/compliance/regenerate-event');
    await requestComplianceRegenerate(engagementDbId);
  } catch (err) {
    console.error('[checklist] compliance regenerate failed', engagementDbId, err);
  }
}

/** Checklist item writes: save, client submit, direct-flow submit, review, client fill requests, unlocks. */

/**
 * Merge one checklist item into checklist_state and persist.
 *
 * The base is always the persisted row, never a copy the browser sends back:
 * a viewer's copy is redacted for their role (see `checklistStateForViewer`),
 * and a stale copy would overwrite whatever another party wrote meanwhile.
 */
export async function patchChecklistItem(
  ctx: AuthContext,
  appEngagementId: string,
  itemId: string,
  patch: Partial<ChecklistItemStateSlice>,
  /**
   * `serverCopy`: the patch is a repository's own copy of values the caller was already
   * allowed to save elsewhere (the GST and LUT trackers' GSTIN and LUT values), not the
   * client editing the step, so the client's step-order lock does not apply.
   */
  opts?: { serverCopy?: boolean },
): Promise<EngagementChecklistState> {
  const existing = await getEngagementById(ctx, engagementDbId(appEngagementId));
  if (!existing) throw new Error('Engagement not found or not permitted');

  const persisted = checklistStateFromRow(existing);
  if (ctx.role === 'client' && !opts?.serverCopy) {
    const lockMessage = sequentialLockMessage(itemId, persisted);
    if (lockMessage) {
      throw new Error(lockMessage);
    }
  } else if (ctx.role !== 'client') {
    // Staff may prepare a locked step's answers ahead, but may not move it forward
    // (in progress, overdue, requested, accepted, completed or delivered).
    const lockMessage = staffStatusLockMessage(itemId, patch, persisted);
    if (lockMessage) throw new ChecklistStepLockedError(lockMessage);
  }

  patch = withApprovalStamps(ctx, patch);

  // The merge runs inside updateChecklistState's row lock, on the state as
  // stored at that moment, so a save that finished meanwhile is kept.
  let base: EngagementChecklistState = persisted;
  let normalized: EngagementChecklistState = persisted;
  await updateChecklistState(ctx, existing.id, (current) => {
    base = current && !Array.isArray(current) ? normalizeEngagementChecklistState(current) : {};
    normalized = normalizeEngagementChecklistState(mergeChecklistItemPatch(base, itemId, patch));
    return normalized;
  });
  auditChecklistItemPatch(ctx, LEGACY_ENGAGEMENT_IDS[existing.id] ?? existing.id, itemId, patch, base);
  if (complianceTriggersChanged(base, normalized)) await regenerateCalendar(existing.id);
  if (itemId === INC22_STEP_ID) await syncFiledRegisteredOffice(ctx, existing, normalized);
  return normalized;
}

/**
 * Zoho profiles Z3: who edited a step and who sent it for approval are stamped here, from the
 * signed-in person, never from the browser's patch. An approval itself (an accepted review) is not
 * an edit, so the approver is not stamped as the editor.
 */
export function withApprovalStamps(
  ctx: Pick<AuthContext, 'userId'>,
  patch: Partial<ChecklistItemStateSlice>,
): Partial<ChecklistItemStateSlice> {
  const { lastEditedBy: _edited, approvalRequestedBy: _requested, ...rest } = patch;
  const out: Partial<ChecklistItemStateSlice> = rest;
  if (patch.responses && Object.keys(patch.responses).length > 0 && patch.reviewStatus !== 'accepted') {
    out.lastEditedBy = ctx.userId;
  }
  if (patch.reviewSource === 'lead_manager_request' && patch.reviewStatus === 'reviewing') {
    out.approvalRequestedBy = ctx.userId;
  }
  return out;
}

/** The registered office change step (INC-22). */
const INC22_STEP_ID = 'post-11';

/**
 * After an INC-22 save: once the new address and the filed acknowledgement are both on the
 * step, the project record's registered office takes the new address (owner, 14 Dec 2026).
 * Only a project that keeps a registered office on its record (a subsidiary) is changed; the
 * readers of the checklist (notice footer, GST profile, portal logins) take the new address
 * from the step itself. Best effort: a failure here never fails the save.
 */
async function syncFiledRegisteredOffice(
  ctx: AuthContext,
  existing: NonNullable<Awaited<ReturnType<typeof getEngagementById>>>,
  state: EngagementChecklistState,
): Promise<void> {
  const item = getItem(INC22_STEP_ID);
  if (!item || ctx.role === 'client') return;
  const address = filedInc22Address(extractItemResponses(item, state[INC22_STEP_ID]));
  const current = existing.subsidiaryRegisteredAddress?.trim();
  if (!address || !current || current === address) return;
  try {
    await updateEngagement(ctx, existing.id, { subsidiaryRegisteredAddress: address });
  } catch (err) {
    console.error('[checklist] could not update the registered office after INC-22', existing.id, err);
  }
}

/** One step's patch merged over the stored state; its answers merge field by field. */
export function mergeChecklistItemPatch(
  base: EngagementChecklistState,
  itemId: string,
  patch: Partial<ChecklistItemStateSlice>,
): EngagementChecklistState {
  return {
    ...base,
    [itemId]: {
      status: 'not-started',
      ...base[itemId],
      ...patch,
      ...(patch.responses
        ? { responses: { ...(base[itemId]?.responses ?? {}), ...patch.responses } }
        : {}),
    },
  };
}

/** Client submit: lock responses and mark awaiting manager/lead review. */
export async function submitChecklistItem(
  ctx: AuthContext,
  appEngagementId: string,
  itemId: string,
  responses: Record<string, string>,
): Promise<EngagementChecklistState> {
  const access = await assertEngagementAccess(ctx, appEngagementId);
  if (!access.ok) {
    throw new Error('Engagement not found or not permitted');
  }
  if (ctx.role !== 'client') {
    throw new Error('Only clients may submit checklist items');
  }
  const now = new Date().toISOString();
  const existing = await getEngagementById(ctx, engagementDbId(appEngagementId));
  const openRequest = existing
    ? checklistStateFromRow(existing)[itemId]?.clientFillRequest
    : undefined;
  const fulfilled = fulfillClientFillRequest(openRequest, now);
  return patchChecklistItem(ctx, appEngagementId, itemId, {
    responses,
    clientSubmittedAt: now,
    locked: true,
    reviewStatus: 'reviewing',
    reviewSource: 'client_submission',
    unlockedFields: [],
    rejectionNote: undefined,
    reviewedAt: undefined,
    reviewedBy: undefined,
    ...(fulfilled ? { clientFillRequest: fulfilled } : {}),
  });
}

export type DirectSubmitOutcome =
  | { outcome: 'submitted'; checklistState: EngagementChecklistState }
  | { outcome: 'waiting_on_lead'; checklistState: EngagementChecklistState }
  | {
      outcome: 'invalid';
      checklistState: EngagementChecklistState;
      fieldErrors: Record<string, string>;
    };

/**
 * Pre-incorporation direct flow: the client or the project lead submits a step
 * and the submit completes it — no approval (see `pre-inc-direct-flow.ts`).
 *
 * 1. The sent answers merge onto the persisted row (a client's lead-only keys
 *    are dropped first).
 * 2. The merged answers run through the same validator the form uses.
 * 3. An error on a field the caller may edit refuses the submit; only the
 *    answers are saved.
 * 4. A client whose only gaps are lead-only fields (the NIC codes) leaves the
 *    step waiting on the lead.
 * 5. Otherwise the step is complete.
 */
export async function submitDirectFlowStep(
  ctx: AuthContext,
  appEngagementId: string,
  itemId: string,
  responses: Record<string, string>,
): Promise<DirectSubmitOutcome> {
  if (!isDirectFlowStep(itemId)) throw new Error('step_not_direct_flow');
  // Roles plus (Q7): a manager named lead on this client submits as its lead.
  const asked = ctx;
  ctx = await leadContextFor(ctx, appEngagementId);
  const namedLead = asked.role === 'manager' && ctx.role === 'intern';
  // Zoho profiles (Z2): staff fill and submit company setup steps when their profile ticks
  // "Company setup forms" Edit. The default profiles tick it for the Project lead only.
  const fills = ctx.role !== 'client' && (namedLead || fillsCompanySetup(ctx));
  if (ctx.role !== 'client' && !fills) {
    throw new Error(
      ctx.role === 'intern'
        ? 'Your profile does not let you fill company setup forms'
        : 'Only the client or the project lead may submit this step',
    );
  }
  // A staff filler fills as the lead does (lead-only fields too, never the client's own answers).
  const fillRole = ctx.role === 'client' ? 'client' : 'intern';
  const existing = await getEngagementById(ctx, engagementDbId(appEngagementId));
  if (!existing) throw new Error('Engagement not found or not permitted');

  const persisted = checklistStateFromRow(existing);
  const slice = persisted[itemId];
  if (ctx.role === 'client') {
    if (isDirectFlowStepComplete(itemId, slice)) throw new Error('step_already_submitted');
    if (isWaitingOnLead(itemId, slice)) throw new Error('step_waiting_on_lead');
    // SA-02: the client reads the name approval expiry date; staff change it.
    if (clientChangesNameExpiry(itemId, responses, slice?.responses)) throw new Error('name_expiry_staff_only');
  }
  // DR-02: a lead's submit that would change the client's own answers is refused, not trimmed.
  if (clientOnlyFieldsChangedBy(fillRole, itemId, responses, slice).length > 0) {
    throw new Error('client_only_fields');
  }

  const sent =
    ctx.role === 'client' ? stripLeadOnlyResponses(itemId, responses) : stripClientOnlyResponses(itemId, responses, slice);
  const merged: Record<string, string> = { ...(slice?.responses ?? {}) };
  for (const [key, value] of Object.entries(sent)) merged[key] = value;

  const validation = validateStepAgainstState({
    itemId,
    responses: merged,
    state: persisted,
    engagement: toAppEngagement(existing),
  });
  const blocking: Record<string, string> = {};
  for (const [key, message] of Object.entries(validation.errors)) {
    if (canRoleEditField(fillRole, itemId, key, slice)) blocking[key] = message;
  }

  const now = new Date().toISOString();
  const answers = {
    ...(Object.keys(sent).length ? { responses: sent } : {}),
    ...lastEditedPatch({ actorName: ctx.name, actorRole: ctx.role, now }),
  };

  // A project lead cannot finish a step while the client's own answers (Part A)
  // are still missing: those errors come back so the form can say so.
  if (fillRole === 'intern' && Object.keys(blocking).length === 0 && Object.keys(validation.errors).length > 0) {
    Object.assign(blocking, validation.errors);
  }

  if (Object.keys(blocking).length > 0) {
    const checklistState = Object.keys(sent).length
      ? await patchChecklistItem(ctx, appEngagementId, itemId, answers)
      : persisted;
    return { outcome: 'invalid', checklistState, fieldErrors: blocking };
  }

  // BUG-14: a Part A answer the validator filled from its default (paid-up capital, say) is
  // stored too, so the step keeps what it was checked with.
  const defaults = itemId === 'pre-1' ? pre1DefaultsToStore(merged, toAppEngagement(existing)) : {};
  const stored =
    Object.keys(defaults).length > 0
      ? { ...answers, responses: { ...(answers.responses ?? {}), ...defaults } }
      : answers;

  if (Object.keys(validation.errors).length > 0) {
    const checklistState = await patchChecklistItem(ctx, appEngagementId, itemId, {
      ...stored,
      ...waitingOnLeadPatch({ actorId: ctx.userId, actorName: ctx.name, now }),
    });
    return { outcome: 'waiting_on_lead', checklistState };
  }

  const checklistState = await patchChecklistItem(ctx, appEngagementId, itemId, {
    ...stored,
    ...directSubmitPatch({ actorId: ctx.userId, actorName: ctx.name, actorRole: ctx.role, now }),
  });
  if (itemId === COI_STEP_ID) {
    // BUG-09: the certificate completes incorporation, as the admin's stage change does
    // (PATCH /api/engagements/:id): the date of incorporation reaches the engagement, the stage
    // moves to Post-Incorporation and the compliance calendar is built.
    const incorporationDate = checklistState[itemId]?.responses?.dateOfIncorporation?.trim() || null;
    const changed = await recordIncorporation(ctx, existing.id, { incorporationDate });
    if (changed) await regenerateCalendar(existing.id);
  }
  return { outcome: 'submitted', checklistState };
}

/** Manager/admin accept/reject a client (or lead) submission. Leads may not approve. */
export async function reviewChecklistItem(
  ctx: AuthContext,
  appEngagementId: string,
  itemId: string,
  action: 'accept' | 'reject',
  note?: string | null,
): Promise<EngagementChecklistState> {
  if (ctx.role === 'client') {
    throw new Error('Clients may not review checklist items');
  }
  if (ctx.role === 'intern') {
    throw new Error('Only the project manager or admin may approve KYC / milestone reviews');
  }
  if (!isFirmWideAdmin(ctx.role) && ctx.role !== 'manager') {
    throw new Error('Only the project manager or admin may approve KYC / milestone reviews');
  }
  if (!holdsApprove(ctx)) throw new Error(NO_APPROVE_BOX);
  if (isDirectFlowStep(itemId)) {
    throw new Error('step_has_no_approval');
  }
  const now = new Date().toISOString();
  if (action === 'accept') {
    // Accepting is also the hand-off to the client: the step becomes theirs to
    // approve. Reject is deliberately untouched — it stays on the reject/unlock
    // path that already reopens this step and re-locks the ones after it.
    const existing = await getEngagementById(ctx, engagementDbId(appEngagementId));
    const previousSlice = existing ? checklistStateFromRow(existing)[itemId] : undefined;
    // Z3: nobody approves their own work, the super admin included.
    const own = selfApprovalReason(previousSlice, ctx.userId);
    if (own) throw new Error(own);
    const previous = previousSlice?.approval;
    // A lead's request is delivered BY this accept — there is no separate
    // "Deliver to client" any more — so the delivery stamp lands here, and
    // pre-12's date of incorporation reaches the engagement the same way.
    const leadRequest = previousSlice?.reviewSource === 'lead_manager_request';
    const next = await patchChecklistItem(ctx, appEngagementId, itemId, {
      reviewStatus: 'accepted',
      reviewedAt: now,
      reviewedBy: ctx.userId,
      rejectionNote: undefined,
      status: 'completed',
      completedOn: now.slice(0, 10),
      locked: true,
      ...(leadRequest ? { deliveredToClientAt: now } : {}),
      approval: buildManagerApproval({
        approvedBy: ctx.userId,
        approvedByName: ctx.name,
        now,
        previous,
      }),
    });
    const incorporationDate = next[itemId]?.responses?.dateOfIncorporation?.trim();
    if (
      itemId === 'pre-12' &&
      existing &&
      incorporationDate &&
      existing.incorporationDate !== incorporationDate
    ) {
      await updateEngagement(ctx, existing.id, { incorporationDate });
    }
    return next;
  }
  // BUG-03: only a step that waits for approval can be sent back, and the step order holds for a
  // send-back as it does for an accept.
  const existing = await getEngagementById(ctx, engagementDbId(appEngagementId));
  if (!existing) throw new Error('Engagement not found or not permitted');
  const persisted = checklistStateFromRow(existing);
  const slice = persisted[itemId];
  if (!isAwaitingReview(slice)) throw new Error(NOTHING_TO_REVIEW);
  const lockMessage = sequentialLockMessage(itemId, persisted);
  if (lockMessage) throw new ChecklistStepLockedError(lockMessage);

  const reason = note?.trim() || undefined;
  const next = await patchChecklistItem(ctx, appEngagementId, itemId, {
    reviewStatus: 'rejected',
    reviewedAt: now,
    reviewedBy: ctx.userId,
    rejectionNote: reason,
    locked: true,
    // Auto-reopen all response fields so the client can fix and resubmit.
    unlockedFields: responseFieldIdsForItem(itemId),
  });
  // The reason stays in the history after a new request clears it from the step (BUG-04). A
  // lead's request sent back is internal, so its line is not one the client's audit shows.
  const internal = slice?.reviewSource === 'lead_manager_request' || itemId === 'pre-2';
  void recordAuditEvent(ctx, {
    engagementId: LEGACY_ENGAGEMENT_IDS[existing.id] ?? existing.id,
    action: internal ? 'review.sent_back' : 'checklist.review',
    summary: `Sent back: ${getItem(itemId)?.title ?? itemId}`,
    metadata: { itemId, reason: reason ?? null, reviewSource: slice?.reviewSource ?? null },
  });
  return next;
}

export type ClientFillRequestOutcome = {
  checklistState: EngagementChecklistState;
  request: ClientFillRequest;
};

/**
 * Project lead asks the client to fill a step. Nothing reaches the client until
 * a project manager (or firm admin) approves — the caller fans out the emails.
 */
export async function requestClientFill(
  ctx: AuthContext,
  appEngagementId: string,
  itemId: string,
  note?: string | null,
): Promise<ClientFillRequestOutcome> {
  ctx = await leadContextFor(ctx, appEngagementId);
  if (ctx.role !== 'intern') {
    throw new Error('Only the project lead may ask the client to fill a step');
  }
  if (isDirectFlowStep(itemId)) {
    throw new Error('step_has_no_approval');
  }
  const existing = await getEngagementById(ctx, engagementDbId(appEngagementId));
  if (!existing) throw new Error('Engagement not found or not permitted');
  const persisted = checklistStateFromRow(existing);
  // BUG-07: the same step-order rule as the manager's approval, up front, so a request the
  // manager could never approve is not sent.
  const lockMessage = sequentialLockMessage(itemId, persisted);
  if (lockMessage) throw new ChecklistStepLockedError(lockMessage);
  const current = persisted[itemId]?.clientFillRequest;
  if (!canRequestClientFill(current)) {
    throw new Error(
      current?.status === 'pending_manager'
        ? 'client_fill_already_pending'
        : 'client_fill_already_with_client',
    );
  }

  const request = buildClientFillRequest({
    requestedBy: ctx.userId,
    requestedByName: ctx.name,
    note: note ?? undefined,
    now: new Date().toISOString(),
  });
  const checklistState = await patchChecklistItem(ctx, appEngagementId, itemId, {
    clientFillRequest: request,
  });
  return { checklistState, request };
}

/** Manager / firm admin approves or declines the lead's ask. Leads may not. */
export async function decideClientFillRequest(
  ctx: AuthContext,
  appEngagementId: string,
  itemId: string,
  decision: ClientFillDecision,
  note?: string | null,
): Promise<ClientFillRequestOutcome> {
  if (!isFirmWideAdmin(ctx.role) && ctx.role !== 'manager') {
    throw new Error('Only the project manager or admin may decide a client fill request');
  }
  if (!holdsApprove(ctx)) throw new Error(NO_APPROVE_BOX);
  if (isDirectFlowStep(itemId)) {
    throw new Error('step_has_no_approval');
  }
  const existing = await getEngagementById(ctx, engagementDbId(appEngagementId));
  if (!existing) throw new Error('Engagement not found or not permitted');
  const current = checklistStateFromRow(existing)[itemId]?.clientFillRequest;
  if (!isClientFillPending(current) || !current) {
    throw new Error('client_fill_not_pending');
  }
  // Z3: the lead who asked does not approve their own ask (declining it is fine).
  if (decision === 'approve' && current.requestedBy === ctx.userId) throw new Error(OWN_REQUEST);

  const request = applyClientFillDecision(current, {
    decision,
    decidedBy: ctx.userId,
    decidedByName: ctx.name,
    note: note ?? undefined,
    now: new Date().toISOString(),
  });
  const checklistState = await patchChecklistItem(ctx, appEngagementId, itemId, {
    clientFillRequest: request,
    ...(decision === 'approve' ? { status: 'awaiting-client' as const } : {}),
  });
  return { checklistState, request };
}

/** Staff reopen specific client fields after submit/reject. */
export async function unlockChecklistFields(
  ctx: AuthContext,
  appEngagementId: string,
  itemId: string,
  unlockedFields: string[],
): Promise<EngagementChecklistState> {
  if (ctx.role === 'client') {
    throw new Error('Clients may not unlock checklist fields');
  }
  if (isDirectFlowStep(itemId)) {
    // "Reopen step": the whole step opens again for the client and the lead.
    return patchChecklistItem(ctx, appEngagementId, itemId, directReopenPatch());
  }
  return patchChecklistItem(ctx, appEngagementId, itemId, {
    unlockedFields: unlockedFields.filter((id) => typeof id === 'string' && id.trim()),
  });
}
