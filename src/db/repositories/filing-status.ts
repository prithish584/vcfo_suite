import 'server-only';
import { eq } from 'drizzle-orm';
import { db } from '@/db/client';
import {
  complianceInstanceDetails,
  complianceInstanceWorkflow,
  complianceInstances,
  complianceObligations,
} from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { recordFilingEvent } from '@/db/repositories/filing-events';
import { assertEngagementAccess } from '@/db/repositories/engagements';
import { resolveEngagementRecipients } from '@/db/repositories/engagement-recipients';
import { createNotificationsForUsers } from '@/db/repositories/notifications';
import { statutoryHref } from '@/db/repositories/compliance-tasks/shared';
import { isAdminOrManager } from '@/lib/auth';
import { titleWithPeriod } from '@/lib/compliance/period-title';
import { appEngagementId } from '@/lib/projects/legacy-engagement-ids';

/**
 * FILING STATUS — staff mark a compliance filing filed, or reopen it.
 *
 * Before this there was no write path for `compliance_instances.filed_on`, so the
 * Filings bulk bar and the task drawer could not finish a filing.
 *
 * ACCESS:
 *   - mark filed: admin, super admin, a manager on an owned engagement, a lead on an
 *     assigned engagement (the same set that works the filing). Clients never mark
 *     a filing filed; their proof upload leaves the decision to staff.
 *     A filing in review (sent for review, sent back, or with a named reviewer and not yet
 *     approved) is the reviewer's to pass first: a lead's "Mark filed" there is refused, so
 *     "Mark filed" cannot skip the review (BUG-08). A manager, admin or the named reviewer
 *     may still mark it filed.
 *   - reopen: admin, super admin or a manager on an owned engagement.
 *   - an instance on an engagement outside the caller's scope reads as not found.
 * Every change writes an audit event with the old and new state. Marking filed also records who
 * filed it (`compliance_instance_details.filed_by`, with the time) and tells the engagement's
 * managers and clients in the bell.
 */

export class FilingStatusError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409,
  ) {
    super(message);
  }
}

type FiledRow = { id: string; status: string; filedOn: string | null };

async function loadScoped(ctx: AuthContext, instanceId: string) {
  if (ctx.role === 'client' || ctx.role === 'developer' || ctx.role === 'partner') {
    throw new FilingStatusError('Only firm staff can change a filing', 403);
  }
  const [row] = await db
    .select({
      id: complianceInstances.id,
      engagementId: complianceInstances.engagementId,
      obligationId: complianceInstances.obligationId,
      periodLabel: complianceInstances.periodLabel,
      status: complianceInstances.status,
      filedOn: complianceInstances.filedOn,
      filedNote: complianceInstances.filedNote,
      dueDate: complianceInstances.dueDate,
      particular: complianceObligations.particular,
      stage: complianceInstanceWorkflow.stage,
      reviewerId: complianceInstanceWorkflow.reviewerId,
      approvedOn: complianceInstanceDetails.approvedOn,
    })
    .from(complianceInstances)
    .leftJoin(complianceObligations, eq(complianceObligations.id, complianceInstances.obligationId))
    .leftJoin(complianceInstanceWorkflow, eq(complianceInstanceWorkflow.instanceId, complianceInstances.id))
    .leftJoin(complianceInstanceDetails, eq(complianceInstanceDetails.instanceId, complianceInstances.id))
    .where(eq(complianceInstances.id, instanceId))
    .limit(1);
  if (!row) throw new FilingStatusError('Filing not found', 404);
  const access = await assertEngagementAccess(ctx, row.engagementId);
  if (!access.ok) throw new FilingStatusError('Filing not found', 404);
  return row;
}

/** Today in India time as YYYY-MM-DD, the firm's calendar day. */
function todayIst(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
}

type ScopedFiling = Awaited<ReturnType<typeof loadScoped>>;

/** True when the filing waits on its reviewer, so only the reviewer, a manager or an admin may file it. */
export function filingAwaitsReview(row: Pick<ScopedFiling, 'stage' | 'reviewerId' | 'approvedOn'>): boolean {
  if (row.approvedOn) return false;
  return row.stage === 'review' || row.stage === 'rework' || Boolean(row.reviewerId);
}

/** The bell rows for a filing marked filed: the engagement's managers and its clients. Never throws. */
async function notifyFiled(ctx: AuthContext, row: ScopedFiling, filedOn: string): Promise<void> {
  try {
    const recipients = await resolveEngagementRecipients(row.engagementId);
    if (!recipients) return;
    const title = `Filed: ${titleWithPeriod(row.particular ?? 'Filing', row.periodLabel)}`;
    const people = [
      ...recipients.managers.map((p) => ({ userId: p.userId, role: 'manager' })),
      ...recipients.clients.map((p) => ({ userId: p.userId, role: 'client' })),
    ].filter((p, i, all) => p.userId && p.userId !== ctx.userId && all.findIndex((q) => q.userId === p.userId) === i);
    if (people.length === 0) return;
    await createNotificationsForUsers(
      people.map((p) => ({
        userId: p.userId,
        kind: 'compliance.task' as const,
        title,
        body: `${recipients.companyName}: filed on ${filedOn}.`,
        engagementId: appEngagementId(row.engagementId),
        companyName: recipients.companyName,
        itemId: row.id,
        href: statutoryHref(p.role, row.obligationId, row.id),
        actorId: ctx.userId,
        actorName: ctx.name,
      })),
    );
  } catch (err) {
    console.error('[filing-status] filed notification failed', row.id, err);
  }
}

/**
 * Where a "filed" mark comes from. `staff`: someone marks it filed in the app; the review rule
 * applies, the filer is recorded and the team and client are told. `portal`: the app itself just
 * filed it on the government portal (GSTZen), so no review step is left; the filer is recorded and
 * people are told. `import`: a filing done earlier, outside the app, recorded from evidence or a
 * tracker; nothing is checked, recorded as the filer or announced.
 */
export type FiledSource = 'staff' | 'portal' | 'import';

export async function markFilingFiled(
  ctx: AuthContext,
  instanceId: string,
  input: { filedOn?: string; note?: string | null; source?: FiledSource } = {},
): Promise<FiledRow> {
  const source = input.source ?? 'staff';
  const row = await loadScoped(ctx, instanceId);
  if (row.status === 'filed' && row.filedOn) throw new FilingStatusError('Already filed', 409);
  const filedOn = input.filedOn ?? todayIst();
  if (filedOn > todayIst()) throw new FilingStatusError('The filed date cannot be in the future', 400);
  if (source === 'staff' && filingAwaitsReview(row) && !isAdminOrManager(ctx.role) && row.reviewerId !== ctx.userId) {
    throw new FilingStatusError('This filing waits for review. The reviewer approves it before it is filed.', 409);
  }

  const [updated] = await db
    .update(complianceInstances)
    .set({ status: 'filed', filedOn, filedNote: input.note?.trim() || row.filedNote })
    .where(eq(complianceInstances.id, instanceId))
    .returning({ id: complianceInstances.id, status: complianceInstances.status, filedOn: complianceInstances.filedOn });

  if (source !== 'import') {
    // Who filed it, and when: the filing's "Filed by" line reads this row.
    const now = new Date();
    await db
      .insert(complianceInstanceDetails)
      .values({ instanceId, filedBy: ctx.userId, updatedBy: ctx.userId, updatedAt: now })
      .onConflictDoUpdate({
        target: complianceInstanceDetails.instanceId,
        set: { filedBy: ctx.userId, updatedBy: ctx.userId, updatedAt: now },
      });
  }

  void recordAuditEvent(ctx, {
    engagementId: row.engagementId,
    action: 'compliance.filed',
    summary: `Filing marked filed on ${filedOn}`,
    metadata: { instanceId, filedOn, dueDate: row.dueDate, from: row.status, onTime: filedOn <= row.dueDate },
  });
  void recordFilingEvent(ctx, { instanceId, side: 'sbc', label: filedOn <= row.dueDate ? 'Filed' : 'Filed late' });
  if (source !== 'import') await notifyFiled(ctx, row, filedOn);
  return updated!;
}

export async function reopenFiling(ctx: AuthContext, instanceId: string): Promise<FiledRow> {
  const row = await loadScoped(ctx, instanceId);
  if (!isAdminOrManager(ctx.role)) throw new FilingStatusError('Only a manager or admin can reopen a filing', 403);
  if (row.status !== 'filed' && !row.filedOn) throw new FilingStatusError('The filing is not filed', 409);
  const status = row.dueDate < todayIst() ? 'overdue' : 'in-progress';

  const [updated] = await db
    .update(complianceInstances)
    .set({ status, filedOn: null })
    .where(eq(complianceInstances.id, instanceId))
    .returning({ id: complianceInstances.id, status: complianceInstances.status, filedOn: complianceInstances.filedOn });

  void recordAuditEvent(ctx, {
    engagementId: row.engagementId,
    action: 'compliance.reopened',
    summary: 'Filing reopened',
    metadata: { instanceId, previousFiledOn: row.filedOn, to: status },
  });
  void recordFilingEvent(ctx, { instanceId, side: 'sbc', label: 'Filing reopened' });
  return updated!;
}
