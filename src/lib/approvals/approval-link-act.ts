import { selfApprovalReason } from '@/lib/access/approve';
import 'server-only';
import { getEngagementById, checklistStateFromRow, NOTHING_TO_REVIEW } from '@/db/repositories/engagements';
import {
  systemApprovalActor,
  systemApprovalLinkTarget,
  systemApprovalLinkUsed,
  systemStepsWaitingSince,
  systemUseApprovalLink,
  type ApprovalLinkTarget,
} from '@/db/repositories/approval-flow';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { readApprovalLink, type ApprovalLink } from '@/lib/approvals/action-token';
import { reviewBoardResolutionAndNotify, reviewStepAndNotify } from '@/lib/approvals/decide-step';
import { keyForApiRequest } from '@/lib/access/paths';
import { can } from '@/lib/access/effective';
import { publicErrorMessage } from '@/lib/api-error';
import { ChecklistStepLockedError } from '@/lib/checklist/checklist-step-gate';
import { sendBackReason } from '@/lib/checklist/send-back-reason';
import { isAwaitingManagerDecision, MANAGER_APPROVAL_STEP_ID } from '@/lib/incorporation/pre-inc-direct-flow';
import { appEngagementId } from '@/lib/projects/legacy-engagement-ids';

/**
 * APPROVE FROM EMAIL — what the confirm page shows and what its POST does (owner answer Q12).
 *
 * The POST acts only when every check passes, in this order:
 *   1. the link is signed by this server and has not lapsed (`readApprovalLink`);
 *   2. a send-back carries a reason (BUG-02);
 *   3. the approver is still active staff who may approve, with no password change pending, and
 *      still holds the module key the step's own Accept button needs;
 *   4. the approver can still read the engagement (the normal role scope, with leave cover);
 *   5. the step still waits for the same round the link was sent for;
 *   6. the link was not used before (its id is claimed in `approval_link_uses`, so two clicks at
 *      once act once).
 * Then it runs the very same decision as the step's buttons (`decide-step.ts`) with the
 * approver's own AuthContext, and writes an audit line. A refusal with a known approver is
 * audited as denied.
 */

export type ApprovalLinkRefusal =
  | 'invalid'
  | 'expired'
  | 'used'
  | 'moved'
  | 'no_access'
  | 'sign_in'
  | 'reason_required'
  | 'own_work'
  | 'failed';

export type ApprovalLinkView =
  | { ok: true; link: ApprovalLink; target: ApprovalLinkTarget; used: boolean }
  | { ok: false; reason: ApprovalLinkRefusal };

/** The confirm page's read. Changes nothing. */
export async function viewApprovalLink(token: string | null | undefined): Promise<ApprovalLinkView> {
  const read = readApprovalLink(token);
  if (read.ok === false) return { ok: false, reason: read.reason === 'expired' ? 'expired' : 'invalid' };
  const target = await systemApprovalLinkTarget(read.link);
  if (!target) return { ok: false, reason: 'invalid' };
  return { ok: true, link: read.link, target, used: await systemApprovalLinkUsed(read.link.linkId) };
}

export type ApprovalLinkResult =
  | { ok: true; action: 'accept' | 'reject'; companyName: string; stepTitle: string }
  | { ok: false; reason: ApprovalLinkRefusal; message?: string };

/** The plain sentence for each refusal, shown on the confirm page. */
export const APPROVAL_LINK_REFUSAL_TEXT: Record<ApprovalLinkRefusal, string> = {
  invalid: 'This link does not work. Open the step in VCFO Suite instead.',
  expired: 'This link has expired. Open the step in VCFO Suite instead.',
  used: 'This link was already used.',
  moved: 'This step is no longer waiting for this approval. Someone may have decided it already.',
  no_access: 'You no longer have access to approve this step.',
  sign_in: 'Sign in to VCFO Suite and change your password first, then decide the step there.',
  reason_required: 'Add a short reason so they know what to change.',
  own_work: 'You sent this step for approval or edited it last, so another person with Approve signs it off.',
  failed: 'The decision did not go through. Open the step in VCFO Suite to try again.',
};

async function deny(ctx: Parameters<typeof recordAuditEvent>[0], link: ApprovalLink, reason: ApprovalLinkRefusal): Promise<ApprovalLinkResult> {
  await recordAuditEvent(ctx, {
    engagementId: link.engagementDbId,
    action: 'checklist.review_email_link',
    summary: `Email link refused (${reason})`,
    metadata: { linkId: link.linkId, itemId: link.stepId, decision: link.action, reason },
    result: 'denied',
  });
  return { ok: false, reason };
}

/** The confirm form's POST. */
export async function actOnApprovalLink(token: string | null | undefined, note: string | null | undefined): Promise<ApprovalLinkResult> {
  const read = readApprovalLink(token);
  if (read.ok === false) return { ok: false, reason: read.reason === 'expired' ? 'expired' : 'invalid' };
  const link = read.link;
  const reason = sendBackReason(note);
  if (link.action === 'reject' && !reason) return { ok: false, reason: 'reason_required' };

  const actor = await systemApprovalActor(link.approverId);
  if (!actor) return { ok: false, reason: 'no_access' };
  const { ctx } = actor;
  if (actor.mustChangePassword) return deny(ctx, link, 'sign_in');

  const appId = appEngagementId(link.engagementDbId);
  // The module key the step's own Accept and Send back buttons need (src/lib/access/paths.ts).
  const key = keyForApiRequest(`/api/engagements/${appId}/checklist/review`, 'POST');
  if (key && !can(ctx, key)) return deny(ctx, link, 'no_access');

  const row = await getEngagementById(ctx, link.engagementDbId);
  if (!row) return deny(ctx, link, 'no_access');
  const slice = checklistStateFromRow(row)[link.stepId];
  if (!isAwaitingManagerDecision(link.stepId, slice) || slice?.clientSubmittedAt !== link.since) {
    return deny(ctx, link, 'moved');
  }
  // Z3: nobody approves their own work. Checked before the link is used, so it stays usable by no one
  // else but is not burnt by a refusal. Send back stays open.
  if (link.action === 'accept' && selfApprovalReason(slice, ctx.userId)) return deny(ctx, link, 'own_work');

  if (!(await systemUseApprovalLink(link))) return deny(ctx, link, 'used');

  try {
    if (link.stepId === MANAGER_APPROVAL_STEP_ID) {
      await reviewBoardResolutionAndNotify(ctx, appId, link.action, reason);
    } else {
      await reviewStepAndNotify(ctx, appId, link.stepId, link.action, reason);
    }
  } catch (err) {
    // The decision may have been saved before a later notice threw. If the step no longer waits
    // for this round, the decision went through: say so, rather than invite a second try.
    const committed =
      !(err instanceof ChecklistStepLockedError) &&
      !(await systemStepsWaitingSince(link.engagementDbId, [link.stepId]).then((m) => m.has(link.stepId)).catch(() => true));
    if (committed) {
      console.warn('[approval-link] decision saved; a notice after it failed', err instanceof Error ? err.message.slice(0, 200) : err);
      return done(ctx, link, reason);
    }
    const message = err instanceof ChecklistStepLockedError ? err.message : publicErrorMessage(err, 'review_failed');
    const refusal: ApprovalLinkRefusal = message === NOTHING_TO_REVIEW || message === 'board_resolution_not_pending' ? 'moved' : 'failed';
    await recordAuditEvent(ctx, {
      engagementId: link.engagementDbId,
      action: 'checklist.review_email_link',
      summary: `Email link decision failed (${refusal})`,
      metadata: { linkId: link.linkId, itemId: link.stepId, decision: link.action, error: message.slice(0, 200) },
      result: 'failed',
    });
    return { ok: false, reason: refusal, ...(err instanceof ChecklistStepLockedError ? { message } : {}) };
  }

  return done(ctx, link, reason, row.companyName);
}

async function done(
  ctx: Parameters<typeof recordAuditEvent>[0],
  link: ApprovalLink,
  reason: string | null,
  companyName?: string,
): Promise<ApprovalLinkResult> {
  await recordAuditEvent(ctx, {
    engagementId: link.engagementDbId,
    action: 'checklist.review_email_link',
    summary: `${link.action === 'accept' ? 'Approved' : 'Sent back'} from an email link`,
    metadata: { linkId: link.linkId, itemId: link.stepId, decision: link.action, ...(reason ? { reason } : {}) },
  });
  const target = await systemApprovalLinkTarget(link).catch(() => null);
  return {
    ok: true,
    action: link.action,
    companyName: target?.companyName ?? companyName ?? '',
    stepTitle: target?.stepTitle ?? link.stepId,
  };
}
