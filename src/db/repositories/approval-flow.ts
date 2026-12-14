import 'server-only';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { AuthContext } from '@/auth/guards';
import { db } from '@/db/client';
import { approvalLinkUses, approvalReminderLog, engagements, notificationPrefs, profiles } from '@/db/schema';
import { listManagerIdsForEngagement } from '@/db/repositories/engagement-managers-membership';
import { systemDelegatesFor } from '@/db/repositories/staff-leave';
import { toRecipients, type AlertRecipient } from '@/db/repositories/staff-alerts';
import { checklistStateFromRow } from '@/db/repositories/engagements/read';
import { ACTOR_PROFILE_COLUMNS, actorContextOf } from '@/db/repositories/actor-context';
import { systemAccessRoleKeys } from '@/db/repositories/access';
import { accessLevelOf, effectiveAccess } from '@/lib/access/effective';
import { getItem } from '@/data/checklist';
import { listPendingApprovals, pendingApprovalKind } from '@/lib/projects/pending-approvals';
import { isAwaitingManagerDecision } from '@/lib/incorporation/pre-inc-direct-flow';
import { appEngagementId } from '@/lib/projects/legacy-engagement-ids';
import { reminderKey, type DueReminder, type WaitingApproval } from '@/lib/approvals/reminders';

/**
 * APPROVAL FLOW — SYSTEM readers and writers for the approval reminders job (Q5) and the approve
 * from email links (Q12). No session: the job and the public link page call these, and every
 * decision they lead to runs again through the scoped repositories with the approver's own
 * AuthContext (`src/lib/approvals/decide-step.ts`).
 *
 *   waiting       — every step on a live engagement that waits on a manager or admin decision, by
 *                   the Approvals page's own rule (`listPendingApprovals`), with its "waiting since"
 *                   stamp: the submit or request time of a review, the request time of a "send to
 *                   client" ask. A "send to client" ask is keyed `<step>:send`.
 *   approvers     — the engagement's managers (manager_id, or admin_id on a legacy row, plus
 *                   co-managers). A manager on leave is replaced by their delegate (Q6).
 *   escalation    — the admin each approver reports to (`reports_to_admin_id`), else every active
 *                   firm admin, else the super admins. An admin on leave is replaced by their
 *                   delegate.
 *   claim         — `approval_reminder_log` unique key; a claimed round is never sent again.
 *   link uses     — `approval_link_uses` primary key; a used link is never accepted again.
 */

export interface WaitingApprovalRow extends WaitingApproval {
  appId: string;
  slug: string;
  companyName: string;
  /** The checklist step (without `:send`). */
  itemId: string;
  /** "Lead request: Name approval", for the reminder's words. */
  title: string;
  /** True for a review a manager accepts or sends back; false for a "send to client" ask. */
  review: boolean;
}

/** Every approval waiting on a manager or admin across live engagements. */
export async function systemWaitingApprovals(): Promise<WaitingApprovalRow[]> {
  // Leftover demo and test records on the live site never remind anyone (`liveOnly`'s rule).
  const rows = await db.select().from(engagements).where(and(isNull(engagements.deletedAt), eq(engagements.isDemo, false)));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const states = new Map(rows.map((r) => [r.id, checklistStateFromRow(r)]));
  const pending = listPendingApprovals(
    rows.map((r) => ({ id: r.id, companyName: r.companyName, slug: r.slug, stage: r.stage as never })),
    (eng) => states.get(eng.id) ?? {},
  );
  return pending.map((p) => {
    const slice = states.get(p.engagementId)?.[p.itemId];
    const row = byId.get(p.engagementId)!;
    const since = p.clientFill ? (slice?.clientFillRequest?.requestedAt ?? null) : (slice?.clientSubmittedAt ?? null);
    return {
      engagementDbId: p.engagementId,
      stepId: p.clientFill ? `${p.itemId}:send` : p.itemId,
      itemId: p.itemId,
      since,
      appId: appEngagementId(row.id),
      slug: row.slug,
      companyName: row.companyName,
      title: `${pendingApprovalKind(p)}: ${getItem(p.itemId)?.title ?? p.itemId}`,
      review: !p.clientFill,
    };
  });
}

/** The keys of rounds already sent for these engagements (`reminderKey`). */
export async function systemSentReminderKeys(engagementDbIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(engagementDbIds)];
  if (ids.length === 0) return new Set();
  const rows = await db
    .select({
      engagementId: approvalReminderLog.engagementId,
      stepId: approvalReminderLog.stepId,
      kind: approvalReminderLog.kind,
      waitingSince: approvalReminderLog.waitingSince,
    })
    .from(approvalReminderLog)
    .where(inArray(approvalReminderLog.engagementId, ids));
  return new Set(
    rows.map((r) =>
      reminderKey({ engagementDbId: r.engagementId, stepId: r.stepId, kind: r.kind as DueReminder['kind'], since: r.waitingSince }),
    ),
  );
}

/**
 * Claim one round before sending it. True when this call wrote the row; false when another run
 * already did, in which case the caller sends nothing.
 */
export async function systemClaimReminder(due: Pick<DueReminder, 'engagementDbId' | 'stepId' | 'kind' | 'since'>): Promise<boolean> {
  const rows = await db
    .insert(approvalReminderLog)
    .values({ engagementId: due.engagementDbId, stepId: due.stepId, kind: due.kind, waitingSince: due.since })
    .onConflictDoNothing({ target: [approvalReminderLog.engagementId, approvalReminderLog.stepId, approvalReminderLog.kind, approvalReminderLog.waitingSince] })
    .returning({ id: approvalReminderLog.id });
  return rows.length > 0;
}

/** Record how many people a claimed round reached. Best effort. */
export async function systemSetReminderReach(due: Pick<DueReminder, 'engagementDbId' | 'stepId' | 'kind' | 'since'>, count: number): Promise<void> {
  try {
    await db
      .update(approvalReminderLog)
      .set({ recipients: count })
      .where(
        and(
          eq(approvalReminderLog.engagementId, due.engagementDbId),
          eq(approvalReminderLog.stepId, due.stepId),
          eq(approvalReminderLog.kind, due.kind),
          eq(approvalReminderLog.waitingSince, due.since),
        ),
      );
  } catch (err) {
    console.warn('[approval-flow] reach not recorded', err instanceof Error ? err.message : err);
  }
}

export interface ReminderAudience {
  /** Everyone who gets the bell. */
  bell: Array<{ profileId: string; role: string }>;
  /** Those of them with the email switch on, with their quiet hours. */
  email: AlertRecipient[];
}

const APPROVER_ROLES = ['manager', 'admin', 'super_admin'];
const ADMIN_ROLES: Array<'admin' | 'super_admin'> = ['admin', 'super_admin'];

async function audience(ids: string[], roles: string[], key: 'approvalsWaiting' | 'escalations'): Promise<ReminderAudience> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return { bell: [], email: [] };
  const rows = await db
    .select({
      id: profiles.id,
      email: profiles.email,
      name: profiles.name,
      role: profiles.role,
      status: profiles.status,
      removedAt: profiles.removedAt,
      prefsEmail: notificationPrefs.email,
      quietHours: notificationPrefs.quietHours,
      quietStart: notificationPrefs.quietStart,
      quietEnd: notificationPrefs.quietEnd,
      tz: notificationPrefs.tz,
    })
    .from(profiles)
    .leftJoin(notificationPrefs, eq(notificationPrefs.profileId, profiles.id))
    .where(and(inArray(profiles.id, unique), eq(profiles.status, 'active'), isNull(profiles.removedAt)));
  const bell = rows.filter((r) => roles.includes(r.role)).map((r) => ({ profileId: r.id, role: r.role }));
  return { bell, email: toRecipients(rows, roles, key) };
}

/** Replace each person on leave with their delegate. */
async function withDelegates(ids: string[]): Promise<string[]> {
  const delegates = await systemDelegatesFor(ids);
  return [...new Set(ids.map((id) => delegates.get(id) ?? id))];
}

async function approverIds(engagementDbId: string): Promise<string[]> {
  const [eng] = await db
    .select({ managerId: engagements.managerId, adminId: engagements.adminId })
    .from(engagements)
    .where(eq(engagements.id, engagementDbId))
    .limit(1);
  if (!eng) return [];
  const members = await listManagerIdsForEngagement(engagementDbId);
  const owner = eng.managerId ?? eng.adminId ?? null;
  return [...new Set([...(owner ? [owner] : []), ...members])];
}

/**
 * SYSTEM: the people who approve on one engagement (its managers, or their delegates while on
 * leave), for a bell after the caller has already checked the request. TDS certificate shares use it.
 */
export async function systemEngagementApproverIds(engagementDbId: string): Promise<string[]> {
  return withDelegates(await approverIds(engagementDbId));
}

/** The people a 24-hour reminder goes to: the approvers, or their delegates while on leave. */
export async function systemReminderAudience(engagementDbId: string): Promise<ReminderAudience> {
  const ids = await withDelegates(await approverIds(engagementDbId));
  return audience(ids, APPROVER_ROLES, 'approvalsWaiting');
}

/** The people a 48-hour escalation goes to: one level above each approver. */
export async function systemEscalationAudience(engagementDbId: string): Promise<ReminderAudience> {
  const approvers = await approverIds(engagementDbId);
  const above = approvers.length
    ? await db
        .select({ id: profiles.id, role: profiles.role, reportsToAdminId: profiles.reportsToAdminId })
        .from(profiles)
        .where(inArray(profiles.id, approvers))
    : [];
  const ids = new Set<string>();
  let needAllAdmins = above.length === 0;
  for (const p of above) {
    // An approver who is already an admin, or a manager who reports to nobody, escalates to the
    // firm admins as a group.
    if (p.role === 'manager' && p.reportsToAdminId) ids.add(p.reportsToAdminId);
    else needAllAdmins = true;
  }
  if (needAllAdmins) {
    const admins = await db
      .select({ id: profiles.id, role: profiles.role })
      .from(profiles)
      .where(and(inArray(profiles.role, ADMIN_ROLES), eq(profiles.status, 'active'), isNull(profiles.removedAt), eq(profiles.isDemo, false)));
    const plain = admins.filter((a) => a.role === 'admin');
    for (const a of plain.length ? plain : admins) ids.add(a.id);
  }
  // An approver who is an admin is not told "escalated" about their own wait.
  for (const id of approvers) ids.delete(id);
  return audience(await withDelegates([...ids]), ADMIN_ROLES, 'escalations');
}

/** The "waiting since" stamp of each of these steps that still waits on a manager decision. */
export async function systemStepsWaitingSince(engagementDbId: string, stepIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const [row] = await db.select().from(engagements).where(eq(engagements.id, engagementDbId)).limit(1);
  if (!row || row.deletedAt) return out;
  const state = checklistStateFromRow(row);
  for (const id of stepIds) {
    const slice = state[id];
    if (isAwaitingManagerDecision(id, slice) && slice?.clientSubmittedAt) out.set(id, slice.clientSubmittedAt);
  }
  return out;
}

/* ---------------------------- approve from email (Q12) ---------------------------- */

export interface ApprovalLinkTarget {
  companyName: string;
  appId: string;
  slug: string;
  stepTitle: string;
  /** Still waiting, for the same round the link was sent for. */
  stillWaiting: boolean;
  approverName: string;
}

/** What the confirm page shows for a link. Null when the engagement or the person is gone. */
export async function systemApprovalLinkTarget(link: {
  engagementDbId: string;
  stepId: string;
  approverId: string;
  since: string;
}): Promise<ApprovalLinkTarget | null> {
  const [row] = await db.select().from(engagements).where(eq(engagements.id, link.engagementDbId)).limit(1);
  if (!row || row.deletedAt) return null;
  const [person] = await db.select({ name: profiles.name, email: profiles.email }).from(profiles).where(eq(profiles.id, link.approverId)).limit(1);
  if (!person) return null;
  const slice = checklistStateFromRow(row)[link.stepId];
  return {
    companyName: row.companyName,
    appId: appEngagementId(row.id),
    slug: row.slug,
    stepTitle: getItem(link.stepId)?.title ?? link.stepId,
    stillWaiting: isAwaitingManagerDecision(link.stepId, slice) && slice?.clientSubmittedAt === link.since,
    approverName: person.name?.trim() || person.email?.split('@')[0] || 'there',
  };
}

/** True when this link was already used. */
export async function systemApprovalLinkUsed(linkId: string): Promise<boolean> {
  const [row] = await db.select({ id: approvalLinkUses.linkId }).from(approvalLinkUses).where(eq(approvalLinkUses.linkId, linkId)).limit(1);
  return Boolean(row);
}

/** Mark a link used. True when this call did it; false when it was already used. */
export async function systemUseApprovalLink(link: {
  linkId: string;
  approverId: string;
  engagementDbId: string;
  stepId: string;
  action: string;
}): Promise<boolean> {
  const rows = await db
    .insert(approvalLinkUses)
    .values({ linkId: link.linkId, profileId: link.approverId, engagementId: link.engagementDbId, stepId: link.stepId, action: link.action })
    .onConflictDoNothing({ target: approvalLinkUses.linkId })
    .returning({ id: approvalLinkUses.linkId });
  return rows.length > 0;
}

/**
 * The approver as the request guard would see them, for a link's POST: their AuthContext with
 * their module keys, or null when the guard would refuse them (inactive, removed, a demo login,
 * a role that never approves). `mustChangePassword` is returned so the caller can refuse too.
 */
export async function systemApprovalActor(
  profileId: string,
): Promise<{ ctx: AuthContext; mustChangePassword: boolean } | null> {
  const [person] = await db
    .select({
      ...ACTOR_PROFILE_COLUMNS,
      removedAt: profiles.removedAt,
      isDemo: profiles.isDemo,
      mustChangePassword: profiles.mustChangePassword,
      accessRoleId: profiles.accessRoleId,
      accessAdded: profiles.accessAdded,
      accessRemoved: profiles.accessRemoved,
    })
    .from(profiles)
    .where(eq(profiles.id, profileId))
    .limit(1);
  if (!person || person.removedAt || person.isDemo || !APPROVER_ROLES.includes(person.role)) return null;
  const base = actorContextOf(person);
  if (!base) return null;
  let access: string[] | null;
  if (person.role === 'super_admin') {
    access = effectiveAccess({ role: person.role, roleKeys: [] });
  } else {
    const level = accessLevelOf(person.role);
    const roleKeys = level ? await systemAccessRoleKeys(person.accessRoleId ?? null, level) : null;
    access = effectiveAccess({ role: person.role, roleKeys, added: person.accessAdded, removed: person.accessRemoved });
  }
  return { ctx: { ...base, ...(access ? { access } : {}) }, mustChangePassword: Boolean(person.mustChangePassword) };
}
