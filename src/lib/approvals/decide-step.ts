import 'server-only';
import { after } from 'next/server';
import type { AuthContext } from '@/auth/guards';
import { reviewChecklistItem } from '@/db/repositories/engagements';
import { approveBoardResolution } from '@/db/repositories/board-resolution';
import { announceOpenedSteps } from '@/lib/checklist/step-opened-notify';
import { notifyEngagementEventSoon } from '@/lib/email/send-after-response';
import type { EmailDispatchResult } from '@/lib/email/email-dispatch';
import { MANAGER_APPROVAL_STEP_ID } from '@/lib/incorporation/pre-inc-direct-flow';
import type { EngagementChecklistState } from '@/db/repositories/engagements/scope';

/**
 * ONE STEP DECISION — a manager's or admin's Accept or Send back on a step, and the news it sends.
 * Shared by the step's own buttons (POST /api/engagements/:id/checklist/review) and the approve
 * from email confirm page (POST /api/public/approval-link, Q12), so both do exactly the same thing.
 * Every check (role, scope, step order, "nothing to review") runs inside the repositories with the
 * caller's own AuthContext; errors are thrown for the caller to map.
 */

export interface StepDecision {
  checklistState: EngagementChecklistState;
  email: EmailDispatchResult;
  clientApprovalEmail: EmailDispatchResult | null;
}

export async function reviewStepAndNotify(
  ctx: AuthContext,
  engagementId: string,
  itemId: string,
  action: 'accept' | 'reject',
  note: string | null | undefined,
): Promise<StepDecision> {
  const checklistState = await reviewChecklistItem(ctx, engagementId, itemId, action, note);
  const email = await notifyEngagementEventSoon({
    engagementId,
    itemId,
    event: action === 'accept' ? 'review_accepted' : 'review_rejected',
    note,
    actorUserId: ctx.userId,
    outlookCtx: ctx,
    // BUG-01: a lead's request sent back is internal; the client hears nothing of it.
    reviewSource: checklistState[itemId]?.reviewSource ?? null,
  });

  // Accepting also hands the step to the client, so they are told it is their turn. Separate from
  // `review_accepted`, which is the team's own record of the decision. A failure here must not
  // fail the review that already committed, so it is reported alongside rather than thrown.
  // DR-03: an accepted step can open Proposed directors; the client hears it once.
  let clientApprovalEmail: EmailDispatchResult | null = null;
  if (action === 'accept') {
    after(() => announceOpenedSteps(ctx, engagementId));
    clientApprovalEmail = await notifyEngagementEventSoon({
      engagementId,
      itemId,
      event: 'step_awaiting_client_approval',
      actorUserId: ctx.userId,
      outlookCtx: ctx,
    }).catch(() => null);
  }
  return { checklistState, email, clientApprovalEmail };
}

/**
 * The board resolution: Accept is "Approve and send to client" (the same function as the step's
 * own button); Send back returns it to the lead only, with the reason.
 */
export async function reviewBoardResolutionAndNotify(
  ctx: AuthContext,
  engagementId: string,
  action: 'accept' | 'reject',
  note: string | null,
): Promise<{ checklistState: EngagementChecklistState; email: EmailDispatchResult }> {
  if (action === 'accept') {
    const { checklistState, firstApproval } = await approveBoardResolution(ctx, engagementId);
    const email = await notifyEngagementEventSoon({
      engagementId,
      itemId: MANAGER_APPROVAL_STEP_ID,
      event: 'board_resolution_shared',
      actorUserId: ctx.userId,
      skipInAppNotifications: !firstApproval,
    });
    return { checklistState, email };
  }
  const checklistState = await reviewChecklistItem(ctx, engagementId, MANAGER_APPROVAL_STEP_ID, 'reject', note);
  // Sent back to the lead only: the client never hears about a draft.
  const email = await notifyEngagementEventSoon({
    engagementId,
    itemId: MANAGER_APPROVAL_STEP_ID,
    event: 'review_rejected',
    note,
    actorUserId: ctx.userId,
  });
  return { checklistState, email };
}
