import 'server-only';
import { and, desc, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import type { AuthContext } from '@/auth/guards';
import { db } from '@/db/client';
import { engagements, notificationPrefs, profiles, staffLeave } from '@/db/schema';
import { listLeadMemberEngagementIds } from '@/db/repositories/engagement-leads-membership';
import { listManagerMemberEngagementIds } from '@/db/repositories/engagement-managers-membership';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { isFirmWideAdmin } from '@/lib/auth';
import { canDelegateTo, leaveInputProblem, leaveRangeLabel, LEAVE_ROLES } from '@/lib/approvals/leave';
import { todayIsoInIndia } from '@/lib/statutory-calendar/fy';

/**
 * STAFF LEAVE REPOSITORY — delegate on leave (owner answer Q6, Dec 2026; rules in
 * `src/lib/approvals/leave.ts`).
 *
 * >>> ACCESS CONTROL <<<
 *   read / write — a staff person (super admin, admin, manager, project lead) reads and sets their
 *                  own leave. A firm-wide admin (admin, super admin) reads and sets anyone's.
 *                  Clients, developers and partners are refused before any query.
 *   delegate     — must be an active staff person other than the leaver whose level can do the
 *                  leaver's work at the same level (`canDelegateTo`): a lead's delegate is a
 *                  lead, a manager's a manager, an admin's an admin or the super admin.
 *   routing      — `listDelegatedEngagementIds(ctx)` is read by the engagement scope
 *                  (`engagements/scope.ts`): while a leave is on, the delegate's scope also holds
 *                  the engagements the leaver manages (a manager) or leads (a project lead). It
 *                  never widens a firm-wide admin, who already reads everything.
 *   system*      — for jobs and notifiers that already passed a scope check (no session).
 */

export class StaffLeaveError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 = 400,
  ) {
    super(message);
    this.name = 'StaffLeaveError';
  }
}

const STAFF = new Set<string>(LEAVE_ROLES);

export interface LeaveView {
  id: string;
  profileId: string;
  delegateId: string;
  delegateName: string;
  startsOn: string;
  endsOn: string;
  note: string | null;
  /** True today; false when it starts later. */
  active: boolean;
  label: string;
}

export interface DelegateOption {
  id: string;
  name: string;
  role: string;
}

function assertStaff(ctx: AuthContext) {
  if (!STAFF.has(ctx.role) || ctx.demo) throw new StaffLeaveError('Only staff can set leave', 403);
}

/** The profile whose leave this call is about: their own, or anyone's for a firm-wide admin. */
function targetOf(ctx: AuthContext, profileId?: string | null): string {
  const target = profileId?.trim() || ctx.userId;
  if (target !== ctx.userId && !isFirmWideAdmin(ctx.role)) {
    throw new StaffLeaveError('Only an admin can set leave for someone else', 403);
  }
  return target;
}

async function staffProfile(id: string) {
  const [row] = await db
    .select({ id: profiles.id, name: profiles.name, email: profiles.email, role: profiles.role, status: profiles.status, removedAt: profiles.removedAt })
    .from(profiles)
    .where(eq(profiles.id, id))
    .limit(1);
  if (!row || row.status !== 'active' || row.removedAt || !STAFF.has(row.role)) return null;
  return row;
}

const displayName = (p: { name: string | null; email: string | null }) => p.name?.trim() || p.email?.split('@')[0] || 'Someone';

/** The person's current or next leave, or null. */
export async function getLeave(ctx: AuthContext, profileId?: string | null): Promise<LeaveView | null> {
  assertStaff(ctx);
  const target = targetOf(ctx, profileId);
  const today = todayIsoInIndia();
  const [row] = await db
    .select({ leave: staffLeave, delegateName: profiles.name, delegateEmail: profiles.email })
    .from(staffLeave)
    .innerJoin(profiles, eq(profiles.id, staffLeave.delegateId))
    .where(and(eq(staffLeave.profileId, target), isNull(staffLeave.cancelledAt), gte(staffLeave.endsOn, today)))
    .orderBy(staffLeave.startsOn)
    .limit(1);
  if (!row) return null;
  const l = row.leave;
  return {
    id: l.id,
    profileId: l.profileId,
    delegateId: l.delegateId,
    delegateName: displayName({ name: row.delegateName, email: row.delegateEmail }),
    startsOn: l.startsOn,
    endsOn: l.endsOn,
    note: l.note,
    active: l.startsOn <= today,
    label: leaveRangeLabel(l.startsOn, l.endsOn),
  };
}

/** Staff who may take over this person's work while they are away. */
export async function listDelegateOptions(ctx: AuthContext, profileId?: string | null): Promise<DelegateOption[]> {
  assertStaff(ctx);
  const target = targetOf(ctx, profileId);
  const leaver = await staffProfile(target);
  if (!leaver) throw new StaffLeaveError('Person not found', 404);
  const rows = await db
    .select({ id: profiles.id, name: profiles.name, email: profiles.email, role: profiles.role })
    .from(profiles)
    .where(and(inArray(profiles.role, [...LEAVE_ROLES]), eq(profiles.status, 'active'), isNull(profiles.removedAt), eq(profiles.isDemo, false)));
  return rows
    .filter((r) => r.id !== target && canDelegateTo(leaver.role, r.role))
    .map((r) => ({ id: r.id, name: displayName(r), role: r.role }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export interface SetLeaveInput {
  profileId?: string | null;
  delegateId: string;
  startsOn: string;
  endsOn: string;
  note?: string | null;
}

/**
 * Save the person's leave. A person has one leave at a time: saving replaces any current or
 * upcoming one. Returns the saved leave and the delegate to notify.
 */
export async function setLeave(
  ctx: AuthContext,
  input: SetLeaveInput,
): Promise<{ leave: LeaveView; delegate: { id: string; name: string; email: string | null }; leaverName: string }> {
  assertStaff(ctx);
  const target = targetOf(ctx, input.profileId);
  const today = todayIsoInIndia();
  const problem = leaveInputProblem(
    { startsOn: input.startsOn, endsOn: input.endsOn, profileId: target, delegateId: input.delegateId },
    today,
  );
  if (problem) throw new StaffLeaveError(problem);
  const [leaver, delegate] = await Promise.all([staffProfile(target), staffProfile(input.delegateId)]);
  if (!leaver) throw new StaffLeaveError('Person not found', 404);
  if (!delegate) throw new StaffLeaveError('Pick an active member of staff as the delegate.');
  if (!canDelegateTo(leaver.role, delegate.role)) {
    throw new StaffLeaveError('The delegate must hold the same role as the person on leave.');
  }

  const note = input.note?.trim().slice(0, 300) || null;
  const row = await db.transaction(async (tx) => {
    await tx
      .update(staffLeave)
      .set({ cancelledAt: new Date() })
      .where(and(eq(staffLeave.profileId, target), isNull(staffLeave.cancelledAt), gte(staffLeave.endsOn, today)));
    const [inserted] = await tx
      .insert(staffLeave)
      .values({ profileId: target, delegateId: delegate.id, startsOn: input.startsOn, endsOn: input.endsOn, note, createdBy: ctx.userId })
      .returning();
    return inserted!;
  });

  const label = leaveRangeLabel(row.startsOn, row.endsOn);
  await recordAuditEvent(ctx, {
    action: 'staff.leave_set',
    summary: `${displayName(leaver)} on leave ${label}; delegate ${displayName(delegate)}`,
    metadata: { leaveId: row.id, profileId: target, delegateId: delegate.id, startsOn: row.startsOn, endsOn: row.endsOn },
  });
  return {
    leave: {
      id: row.id,
      profileId: row.profileId,
      delegateId: row.delegateId,
      delegateName: displayName(delegate),
      startsOn: row.startsOn,
      endsOn: row.endsOn,
      note: row.note,
      active: row.startsOn <= today,
      label,
    },
    delegate: { id: delegate.id, name: displayName(delegate), email: delegate.email },
    leaverName: displayName(leaver),
  };
}

/** Cancel the person's current or upcoming leave. Routing returns at once. */
export async function cancelLeave(ctx: AuthContext, profileId?: string | null): Promise<boolean> {
  assertStaff(ctx);
  const target = targetOf(ctx, profileId);
  const today = todayIsoInIndia();
  const rows = await db
    .update(staffLeave)
    .set({ cancelledAt: new Date() })
    .where(and(eq(staffLeave.profileId, target), isNull(staffLeave.cancelledAt), gte(staffLeave.endsOn, today)))
    .returning({ id: staffLeave.id });
  if (rows.length > 0) {
    await recordAuditEvent(ctx, {
      action: 'staff.leave_cancelled',
      summary: 'Leave cancelled',
      metadata: { profileId: target, leaveIds: rows.map((r) => r.id) },
    });
  }
  return rows.length > 0;
}

/** Active leaves today, leaver → delegate. */
async function activeLeaves(where: ReturnType<typeof eq>, today: string) {
  return db
    .select({ profileId: staffLeave.profileId, delegateId: staffLeave.delegateId })
    .from(staffLeave)
    .where(and(where, isNull(staffLeave.cancelledAt), lte(staffLeave.startsOn, today), gte(staffLeave.endsOn, today)));
}

/**
 * The engagements this person covers today as a delegate: those the people on leave who named
 * them manage (a manager) or lead (a project lead). Empty for a firm-wide admin (already reads
 * all), and on any failure, so a leave lookup can never widen or break the normal scope.
 */
export async function listDelegatedEngagementIds(ctx: Pick<AuthContext, 'userId' | 'role'>): Promise<string[]> {
  if (isFirmWideAdmin(ctx.role) || (ctx.role !== 'manager' && ctx.role !== 'intern')) return [];
  try {
    const today = todayIsoInIndia();
    const leaves = await activeLeaves(eq(staffLeave.delegateId, ctx.userId), today);
    if (leaves.length === 0) return [];
    const leavers = await db
      .select({ id: profiles.id, role: profiles.role, internId: profiles.internId, status: profiles.status })
      .from(profiles)
      .where(inArray(profiles.id, [...new Set(leaves.map((l) => l.profileId))]));
    const ids = new Set<string>();
    for (const p of leavers) {
      if (p.status !== 'active' || !canDelegateTo(p.role, ctx.role)) continue;
      if (p.role === 'manager') {
        const owned = await db
          .select({ id: engagements.id })
          .from(engagements)
          .where(
            and(
              isNull(engagements.deletedAt),
              or(eq(engagements.managerId, p.id), and(isNull(engagements.managerId), eq(engagements.adminId, p.id))),
            ),
          );
        for (const r of owned) ids.add(r.id);
        for (const id of await listManagerMemberEngagementIds(p.id)) ids.add(id);
      } else if (p.role === 'intern' && p.internId?.trim()) {
        const led = await db
          .select({ id: engagements.id })
          .from(engagements)
          .where(and(isNull(engagements.deletedAt), eq(engagements.internId, p.internId.trim())));
        for (const r of led) ids.add(r.id);
        for (const id of await listLeadMemberEngagementIds(p.internId.trim())) ids.add(id);
      }
    }
    return [...ids];
  } catch (err) {
    console.warn('[staff-leave] delegated scope lookup failed; normal scope only', err instanceof Error ? err.message : err);
    return [];
  }
}

/**
 * SYSTEM: who covers each of these people today, `profileId → delegateId`, for those on leave.
 * Never throws; an empty map on failure, so routing falls back to the person themselves.
 */
export async function systemDelegatesFor(profileIds: string[], today: string = todayIsoInIndia()): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const ids = [...new Set(profileIds.filter(Boolean))];
  if (ids.length === 0) return out;
  try {
    const rows = await db
      .select({ profileId: staffLeave.profileId, delegateId: staffLeave.delegateId, createdAt: staffLeave.createdAt })
      .from(staffLeave)
      .where(and(inArray(staffLeave.profileId, ids), isNull(staffLeave.cancelledAt), lte(staffLeave.startsOn, today), gte(staffLeave.endsOn, today)))
      .orderBy(desc(staffLeave.createdAt));
    for (const r of rows) if (!out.has(r.profileId)) out.set(r.profileId, r.delegateId);
  } catch (err) {
    console.warn('[staff-leave] delegate lookup failed', err instanceof Error ? err.message : err);
  }
  return out;
}

export interface LeaveNoticeTarget {
  leaveId: string;
  leaverName: string;
  startsOn: string;
  endsOn: string;
  delegate: {
    profileId: string;
    name: string;
    email: string | null;
    role: string;
    quiet: { quietHours: boolean; quietStart: string; quietEnd: string; tz: string };
  };
}

/**
 * SYSTEM: what the delegate's notice needs for one saved leave, or null when the leave was
 * cancelled or replaced since, or the delegate is no longer active (then nobody is told).
 */
export async function systemLeaveNoticeTarget(leaveId: string): Promise<LeaveNoticeTarget | null> {
  const [leave] = await db.select().from(staffLeave).where(eq(staffLeave.id, leaveId)).limit(1);
  if (!leave || leave.cancelledAt) return null;
  const [leaver] = await db.select({ name: profiles.name, email: profiles.email }).from(profiles).where(eq(profiles.id, leave.profileId)).limit(1);
  const [d] = await db
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
      role: profiles.role,
      status: profiles.status,
      removedAt: profiles.removedAt,
      quietHours: notificationPrefs.quietHours,
      quietStart: notificationPrefs.quietStart,
      quietEnd: notificationPrefs.quietEnd,
      tz: notificationPrefs.tz,
    })
    .from(profiles)
    .leftJoin(notificationPrefs, eq(notificationPrefs.profileId, profiles.id))
    .where(eq(profiles.id, leave.delegateId))
    .limit(1);
  if (!leaver || !d || d.status !== 'active' || d.removedAt) return null;
  return {
    leaveId: leave.id,
    leaverName: displayName(leaver),
    startsOn: leave.startsOn,
    endsOn: leave.endsOn,
    delegate: {
      profileId: d.id,
      name: displayName(d),
      email: d.email?.trim() || null,
      role: d.role,
      quiet: { quietHours: d.quietHours ?? true, quietStart: d.quietStart ?? '21:00', quietEnd: d.quietEnd ?? '08:00', tz: d.tz || 'Asia/Kolkata' },
    },
  };
}
