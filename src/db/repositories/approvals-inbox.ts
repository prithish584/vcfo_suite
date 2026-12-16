import 'server-only';

import { and, desc, eq, gt, inArray, isNull, ne, notInArray, or, sql, type SQL } from 'drizzle-orm';
import type { AuthContext } from '@/auth/guards';
import { db } from '@/db/client';
import {
  agentOtpRequests,
  assistAgentRuns,
  assistRunAttestations,
  complianceInstanceDetails,
  complianceInstanceWorkflow,
  complianceInstances,
  complianceObligations,
  engagements,
  profiles,
} from '@/db/schema';
import { askChangesetRows, askChangesets } from '@/db/schema-ask';
import { listScopedEngagementIds } from '@/db/repositories/engagements';
import { listMyPendingOtpRequests } from '@/db/repositories/agent-otp';
import { systemGetAssistCertifierMustDiffer } from '@/db/repositories/firm-settings';
import { getItem } from '@/data/checklist';
import { mergeApprovals, toApprovalItem, type ApprovalItem } from '@/lib/approvals';
import { findSubAgent } from '@/lib/assist-agents/catalog';
import { ATTESTABLE_STATES } from '@/lib/assist-agents/attestation';
import { assistStepPath } from '@/lib/assist-agents/step-link';
import { isAdminOrManager, isFirmWideAdmin } from '@/lib/auth';
import { roleAppSegment } from '@/lib/auth-routes';
import { cardHref } from '@/lib/ask/drop/summary';
import { loadStaffEngagements } from '@/lib/ask/tools/staff-data';
import { listPendingApprovals, pendingApprovalKind } from '@/lib/projects/pending-approvals';
import { appEngagementId } from '@/lib/projects/legacy-engagement-ids';
import { chainLabel, chainStateOf, currentStep, mayDecide } from '@/lib/compliance-tasks/approval-chain';
import { isStage } from '@/lib/compliance-tasks/model';
import { titleWithPeriod } from '@/lib/compliance/period-title';
import { statutoryHref } from '@/db/repositories/compliance-tasks/shared';

/**
 * APPROVALS INBOX REPOSITORY — read only. Everything waiting for this person in one list
 * (docs/specs/ask-vcfo/MEMORY-AND-AGENTS-PLAN.md, Phase 4 item 4): the control room card and the
 * chat's `approvals` block both read `listApprovalsInbox`. Shapes and sorting are in
 * `src/lib/approvals/`. "Before I fill" lists live only in the browser and are added by the page.
 *
 * >>> ACCESS CONTROL <<<
 *   Staff (super admin, admin, manager, project lead) and clients only; the developer and the
 *   partner are refused before any query. The engagement scope is the engagement list's:
 *   firm-wide admins every engagement, a manager the ones they manage, a lead the ones they lead,
 *   a client their own (`listScopedEngagementIds`). Soft-deleted engagements are left out.
 *
 *   changeset   — a card prepared for this person (any role, the same rule as
 *                 `getAskChangesetForDecision`), plus, for a manager or admin, another person's card
 *                 in scope that holds an open row only a manager may approve.
 *   step        — managers and admins only: the Approvals page's rule over the scoped engagements.
 *   otp         — staff: pending staff-audience requests in scope. Client: their own client-audience
 *                 requests, through `listMyPendingOtpRequests`.
 *   attestation — staff only: open Assist runs in scope whose form is filled, with no certifier
 *                 checks yet. With `assistCertifierMustDiffer` on, the filer reads it but may not act.
 *   filing      — statutory filings in scope at an approval-chain step this person may pass
 *                 (`mayDecide`): staff at manager review, admin approval or the filing check; a
 *                 client at its own client approval. Nobody sees their own work here.
 */

export class ApprovalsInboxForbiddenError extends Error {
  constructor(message = 'Not permitted to read the approval inbox') {
    super(message);
    this.name = 'ApprovalsInboxForbiddenError';
  }
}

const STAFF = new Set(['super_admin', 'admin', 'manager', 'intern']);
const ROW_LIMIT = 100;
/** The literals match OPEN and OPEN_ROW in src/lib/ask/changeset/apply.ts. */
const CARD_OPEN = ['proposed', 'partly_applied'];
const CARD_ROW_OPEN = ['proposed', 'edited', 'accepted', 'held', 'failed'];
const ASSIST_CLOSED = ['done', 'failed', 'cancelled'];

type Scope = 'all' | string[];

async function scopeOf(ctx: AuthContext): Promise<Scope> {
  return isFirmWideAdmin(ctx.role) ? 'all' : listScopedEngagementIds(ctx);
}

const emptyScope = (scope: Scope) => scope !== 'all' && scope.length === 0;

/** The engagement condition for a table's `engagement_id`, with soft-deleted engagements left out. */
function inScope(column: Parameters<typeof inArray>[0], scope: Scope): SQL {
  const live = isNull(engagements.deletedAt);
  return scope === 'all' ? live : and(live, inArray(column, scope))!;
}

/** Cards prepared for this person, and for a manager or admin, cards in scope that need them. */
async function changesetItems(ctx: AuthContext, scope: Scope, now: Date): Promise<ApprovalItem[]> {
  const open = and(inArray(askChangesets.status, CARD_OPEN), gt(askChangesets.expiresAt, now));
  const cols = {
    id: askChangesets.id,
    title: askChangesets.title,
    createdAt: askChangesets.createdAt,
    expiresAt: askChangesets.expiresAt,
    profileId: askChangesets.profileId,
    companyName: engagements.companyName,
  };
  // Own cards: with no engagement, or an engagement still in reach.
  const ownWhere = emptyScope(scope)
    ? and(eq(askChangesets.profileId, ctx.userId), open, isNull(askChangesets.engagementId))
    : and(eq(askChangesets.profileId, ctx.userId), open, or(isNull(askChangesets.engagementId), inScope(askChangesets.engagementId, scope)));
  const own = await db
    .select(cols)
    .from(askChangesets)
    .leftJoin(engagements, eq(engagements.id, askChangesets.engagementId))
    .where(ownWhere)
    .orderBy(desc(askChangesets.createdAt))
    .limit(ROW_LIMIT);

  const needsMe =
    isAdminOrManager(ctx.role) && !emptyScope(scope)
      ? await db
          .selectDistinct(cols)
          .from(askChangesets)
          .innerJoin(engagements, eq(engagements.id, askChangesets.engagementId))
          .innerJoin(askChangesetRows, eq(askChangesetRows.changesetId, askChangesets.id))
          .where(
            and(
              ne(askChangesets.profileId, ctx.userId),
              open,
              inScope(askChangesets.engagementId, scope),
              inArray(askChangesetRows.status, CARD_ROW_OPEN),
              sql`${askChangesetRows.target} ->> 'needsManager' = 'true'`,
            ),
          )
          .orderBy(desc(askChangesets.createdAt))
          .limit(ROW_LIMIT)
      : [];

  return [...own, ...needsMe].flatMap((row) => {
    const mine = row.profileId === ctx.userId;
    const item = toApprovalItem({
      kind: 'changeset',
      sourceId: row.id,
      title: row.title,
      client: row.companyName,
      since: row.createdAt,
      due: row.expiresAt,
      href: cardHref(ctx.role, row.id),
      actor: mine ? { label: 'You', you: true } : { label: 'Manager or admin', you: true },
    });
    return item ? [item] : [];
  });
}

/** Steps waiting on a manager or admin, by the Approvals page's own rule. */
async function stepItems(ctx: AuthContext, now: Date): Promise<ApprovalItem[]> {
  if (!isAdminOrManager(ctx.role)) return [];
  const staff = await loadStaffEngagements(ctx);
  const byId = new Map(staff.map((e) => [e.engagement.id, e]));
  const rows = listPendingApprovals(
    staff.filter((e) => e.engagement.stage !== 'Operational Readiness').map((e) => e.engagement),
    (eng) => byId.get(eng.id)?.state ?? {},
  );
  return rows.flatMap((row) => {
    const slice = byId.get(row.engagementId)?.state[row.itemId];
    const since = row.clientFill ? slice?.clientFillRequest?.requestedAt : slice?.clientSubmittedAt;
    const item = toApprovalItem({
      kind: 'step',
      sourceId: `${row.engagementId}:${row.itemId}${row.clientFill ? ':send' : ''}`,
      title: `${pendingApprovalKind(row)}: ${getItem(row.itemId)?.title ?? row.itemId}`,
      client: row.companyName,
      since: since ?? now,
      href: assistStepPath(ctx.role, { slug: row.slug, id: row.engagementId }, row.itemId),
      actor: { label: 'Manager or admin', you: true },
    });
    return item ? [item] : [];
  });
}

const OTP_WORD: Record<string, string> = { evc: 'EVC OTP', gstn_consent: 'consent OTP' };

async function staffOtpItems(ctx: AuthContext, scope: Scope, now: Date): Promise<ApprovalItem[]> {
  if (emptyScope(scope)) return [];
  const rows = await db
    .select({ r: agentOtpRequests, companyName: engagements.companyName })
    .from(agentOtpRequests)
    .innerJoin(engagements, eq(engagements.id, agentOtpRequests.engagementId))
    .where(
      and(
        inScope(agentOtpRequests.engagementId, scope),
        eq(agentOtpRequests.audience, 'staff'),
        eq(agentOtpRequests.status, 'pending'),
        gt(agentOtpRequests.expiresAt, now),
      ),
    )
    .orderBy(desc(agentOtpRequests.requestedAt))
    .limit(ROW_LIMIT);
  const seg = roleAppSegment(ctx.role);
  return rows.flatMap(({ r, companyName }) => {
    const item = toApprovalItem({
      kind: 'otp',
      sourceId: r.id,
      title: `Type the ${OTP_WORD[r.purpose] ?? 'OTP'}${r.sentTo ? ` sent to ${r.sentTo}` : ''}`,
      client: companyName,
      since: r.requestedAt,
      due: r.expiresAt,
      href: `/app/${seg}/assist-runs?state=your_turn`,
      actor: { label: 'Staff on this client', you: true },
    });
    return item ? [item] : [];
  });
}

async function clientOtpItems(ctx: AuthContext, now: Date): Promise<ApprovalItem[]> {
  const requests = await listMyPendingOtpRequests(ctx, now);
  if (requests.length === 0) return [];
  const names = await db
    .select({ id: engagements.id, companyName: engagements.companyName })
    .from(engagements)
    .where(inArray(engagements.id, [...new Set(requests.map((r) => r.engagementId))]));
  const nameOf = new Map(names.flatMap((n) => [[n.id, n.companyName] as const, [appEngagementId(n.id), n.companyName] as const]));
  return requests.flatMap((r) => {
    const item = toApprovalItem({
      kind: 'otp',
      sourceId: r.id,
      title: r.title,
      client: nameOf.get(r.engagementId) ?? null,
      since: r.requestedAt,
      due: r.expiresAt,
      href: '/app/client/overview',
      actor: { label: 'You', you: true },
    });
    return item ? [item] : [];
  });
}

async function attestationItems(ctx: AuthContext, scope: Scope): Promise<ApprovalItem[]> {
  if (emptyScope(scope)) return [];
  const rows = await db
    .select({
      id: assistAgentRuns.id,
      subAgent: assistAgentRuns.subAgent,
      userId: assistAgentRuns.userId,
      userName: assistAgentRuns.userName,
      startedAt: assistAgentRuns.startedAt,
      companyName: engagements.companyName,
    })
    .from(assistAgentRuns)
    .innerJoin(engagements, eq(engagements.id, assistAgentRuns.engagementId))
    .leftJoin(assistRunAttestations, eq(assistRunAttestations.runId, assistAgentRuns.id))
    .where(
      and(
        inScope(assistAgentRuns.engagementId, scope),
        notInArray(assistAgentRuns.status, ASSIST_CLOSED),
        inArray(assistAgentRuns.state, [...ATTESTABLE_STATES]),
        isNull(assistRunAttestations.id),
      ),
    )
    .orderBy(desc(assistAgentRuns.startedAt))
    .limit(ROW_LIMIT);
  if (rows.length === 0) return [];
  const mustDiffer = await systemGetAssistCertifierMustDiffer();
  const seg = roleAppSegment(ctx.role);
  return rows.flatMap((row) => {
    const filer = row.userId === ctx.userId;
    const item = toApprovalItem({
      kind: 'attestation',
      sourceId: row.id,
      title: `Record the certifier's checks: ${findSubAgent(row.subAgent)?.form ?? row.subAgent}`,
      client: row.companyName,
      since: row.startedAt,
      href: `/app/${seg}/assist-runs?run=${row.id}`,
      actor:
        mustDiffer && row.userId
          ? { label: `A certifier other than ${row.userName?.trim() || 'the filer'}`, you: !filer }
          : { label: 'Staff on this client', you: true },
    });
    return item ? [item] : [];
  });
}

const STEP_TITLE: Record<string, string> = {
  manager: 'Review',
  admin: 'Approve',
  client: 'Approve',
  filing: 'Check the filing details',
};

/** Statutory filings at an approval-chain step this person may pass (approval chain, 16 Dec 2026). */
async function filingItems(ctx: AuthContext, scope: Scope): Promise<ApprovalItem[]> {
  if (emptyScope(scope)) return [];
  const rows = await db
    .select({
      id: complianceInstances.id,
      obligationId: complianceInstances.obligationId,
      periodLabel: complianceInstances.periodLabel,
      status: complianceInstances.status,
      filedOn: complianceInstances.filedOn,
      particular: complianceObligations.particular,
      companyName: engagements.companyName,
      managerId: engagements.managerId,
      adminId: engagements.adminId,
      stage: complianceInstanceWorkflow.stage,
      reviewStep: complianceInstanceWorkflow.reviewStep,
      reviewerId: complianceInstanceWorkflow.reviewerId,
      submittedBy: complianceInstanceWorkflow.submittedBy,
      submittedAt: complianceInstanceWorkflow.submittedAt,
      managerApprovedBy: complianceInstanceWorkflow.managerApprovedBy,
      adminApprovedBy: complianceInstanceWorkflow.adminApprovedBy,
      filingSentBy: complianceInstanceWorkflow.filingSentBy,
      updatedAt: complianceInstanceWorkflow.updatedAt,
      approvedOn: complianceInstanceDetails.approvedOn,
      filingSentByRole: profiles.role,
    })
    .from(complianceInstanceWorkflow)
    .innerJoin(complianceInstances, eq(complianceInstances.id, complianceInstanceWorkflow.instanceId))
    .innerJoin(complianceObligations, eq(complianceObligations.id, complianceInstances.obligationId))
    .innerJoin(engagements, eq(engagements.id, complianceInstances.engagementId))
    .leftJoin(complianceInstanceDetails, eq(complianceInstanceDetails.instanceId, complianceInstances.id))
    .leftJoin(profiles, eq(profiles.id, complianceInstanceWorkflow.filingSentBy))
    .where(
      and(
        inScope(complianceInstances.engagementId, scope),
        isNull(complianceInstances.filedOn),
        ctx.role === 'client'
          ? and(eq(complianceInstanceWorkflow.stage, 'waiting'), eq(complianceInstanceWorkflow.reviewStep, 'client'))
          : eq(complianceInstanceWorkflow.stage, 'review'),
      ),
    )
    .orderBy(desc(complianceInstanceWorkflow.updatedAt))
    .limit(ROW_LIMIT);
  const actor = { userId: ctx.userId, role: ctx.role };
  return rows.flatMap((row) => {
    if (!isStage(row.stage)) return [];
    const chain = chainStateOf({
      stage: row.stage,
      workflow: row,
      approvedOn: row.approvedOn,
      filed: row.status === 'filed',
      reviewerId: row.reviewerId ?? row.managerId ?? row.adminId ?? null,
      filingSentByRole: row.filingSentByRole,
    });
    if (!mayDecide(chain, actor)) return [];
    const at = currentStep(chain);
    const item = toApprovalItem({
      kind: 'filing',
      sourceId: row.id,
      title: `${STEP_TITLE[at] ?? 'Review'}: ${titleWithPeriod(row.particular, row.periodLabel)}`,
      client: row.companyName,
      since: row.updatedAt ?? row.submittedAt ?? new Date(),
      href: statutoryHref(ctx.role, row.obligationId, row.id),
      actor: { label: chainLabel(chain, ctx.role === 'client') ?? 'Review', you: true },
    });
    return item ? [item] : [];
  });
}

/** Everything waiting for this person, merged and sorted (`sortApprovals`). */
export async function listApprovalsInbox(ctx: AuthContext, now: Date = new Date()): Promise<ApprovalItem[]> {
  if (ctx.role === 'client') {
    const scope = await listScopedEngagementIds(ctx);
    const cards = await changesetItems(ctx, scope, now);
    const otps = await clientOtpItems(ctx, now);
    const filings = await filingItems(ctx, scope);
    return mergeApprovals(cards, otps, filings);
  }
  if (!STAFF.has(ctx.role)) throw new ApprovalsInboxForbiddenError();
  const scope = await scopeOf(ctx);
  const cards = await changesetItems(ctx, scope, now);
  const steps = await stepItems(ctx, now);
  const otps = await staffOtpItems(ctx, scope, now);
  const checks = await attestationItems(ctx, scope);
  const filings = await filingItems(ctx, scope);
  return mergeApprovals(cards, steps, otps, checks, filings);
}
