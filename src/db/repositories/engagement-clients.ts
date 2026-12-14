import 'server-only';

import { and, asc, eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { engagementClients, engagements, profiles } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { assertEngagementAccess } from '@/db/repositories/engagements';
import { isFirmWideAdmin } from '@/lib/auth';
import { LEGACY_ENGAGEMENT_IDS } from '@/lib/projects/legacy-engagement-ids';
import bcrypt from 'bcryptjs';
import { clientPasswordFor } from '@/lib/password/client-temp-password';
import { recordAuditEvent } from '@/db/repositories/audit-events';

export type EngagementClientMember = {
  userId: string;
  email: string;
  name: string;
  memberRole: 'owner' | 'member';
  invitedBy: string | null;
  createdAt: string;
};

function appEngagementId(dbId: string): string {
  return LEGACY_ENGAGEMENT_IDS[dbId] ?? dbId;
}

function generateClientId(): string {
  return `c${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
}

/**
 * A client replaced off their last project keeps their profile row but leaves
 * the active roster: People > Removed clients is the only place they show up.
 * Still on another engagement (member row or primary pointer) = untouched.
 */
async function markClientRemovedIfOrphaned(input: {
  userId: string;
  reason: string;
}): Promise<boolean> {
  const [stillMember] = await db
    .select({ id: engagementClients.id })
    .from(engagementClients)
    .where(eq(engagementClients.userId, input.userId))
    .limit(1);
  if (stillMember) return false;

  const [stillPrimary] = await db
    .select({ id: engagements.id })
    .from(engagements)
    .where(eq(engagements.clientUserId, input.userId))
    .limit(1);
  if (stillPrimary) return false;

  const updated = await db
    .update(profiles)
    .set({
      status: 'removed',
      removedAt: new Date(),
      removedReason: input.reason,
      updatedAt: new Date(),
    })
    .where(and(eq(profiles.id, input.userId), eq(profiles.role, 'client')))
    .returning({ id: profiles.id });
  return updated.length > 0;
}

/** A previously removed client rejoining a project returns to the active roster. */
async function reactivateRemovedClient(profileId: string): Promise<void> {
  await db
    .update(profiles)
    .set({ status: 'active', removedAt: null, removedReason: null, updatedAt: new Date() })
    .where(eq(profiles.id, profileId));
}

/**
 * Primary contact = `engagements.client_user_id` or an `owner` membership row.
 * Exported for the client portal Team page (`client-team.ts`).
 */
export async function isPrimaryClient(
  userId: string,
  engagementDbId: string,
  clientUserId?: string | null,
): Promise<boolean> {
  if (clientUserId && clientUserId === userId) return true;
  const [row] = await db
    .select({ role: engagementClients.memberRole })
    .from(engagementClients)
    .where(and(eq(engagementClients.engagementId, engagementDbId), eq(engagementClients.userId, userId)))
    .limit(1);
  return row?.role === 'owner';
}

/** Engagement DB ids the user may access as a client collaborator. */
export async function listClientMemberEngagementIds(userId: string): Promise<string[]> {
  const rows = await db
    .select({ engagementId: engagementClients.engagementId })
    .from(engagementClients)
    .where(eq(engagementClients.userId, userId));
  return rows.map((r) => r.engagementId);
}

export async function ensureEngagementClientMember(input: {
  engagementDbId: string;
  userId: string;
  memberRole?: 'owner' | 'member';
  invitedBy?: string | null;
}): Promise<void> {
  await db
    .insert(engagementClients)
    .values({
      engagementId: input.engagementDbId,
      userId: input.userId,
      memberRole: input.memberRole ?? 'member',
      invitedBy: input.invitedBy ?? null,
    })
    .onConflictDoNothing({
      target: [engagementClients.engagementId, engagementClients.userId],
    });
}

export async function listEngagementClients(
  ctx: AuthContext,
  appOrDbEngagementId: string,
): Promise<EngagementClientMember[]> {
  const access = await assertEngagementAccess(ctx, appOrDbEngagementId);
  if (!access.ok) {
    throw new Error('Engagement not found or not permitted');
  }

  const rows = await db
    .select({
      userId: engagementClients.userId,
      memberRole: engagementClients.memberRole,
      invitedBy: engagementClients.invitedBy,
      createdAt: engagementClients.createdAt,
      email: profiles.email,
      name: profiles.name,
    })
    .from(engagementClients)
    .innerJoin(profiles, eq(profiles.id, engagementClients.userId))
    .where(eq(engagementClients.engagementId, access.dbId))
    .orderBy(asc(engagementClients.createdAt));

  return rows.map((r) => ({
    userId: r.userId,
    email: r.email,
    name: r.name?.trim() || r.email,
    memberRole: r.memberRole === 'owner' ? 'owner' : 'member',
    invitedBy: r.invitedBy,
    createdAt: r.createdAt.toISOString(),
  }));
}

export interface InviteEngagementClientInput {
  engagementId: string;
  email: string;
  fullName?: string;
  password: string;
}

export interface InviteEngagementClientResult {
  userId: string;
  email: string;
  name: string;
  tempPassword: string;
  createdNewUser: boolean;
}

/**
 * Client (or staff) adds another client user to the same engagement.
 * New users share the engagement's clientId org key.
 */
export async function inviteEngagementClient(
  ctx: AuthContext,
  input: InviteEngagementClientInput,
): Promise<InviteEngagementClientResult> {
  const access = await assertEngagementAccess(ctx, input.engagementId);
  if (!access.ok) {
    throw new Error('Engagement not found or not permitted');
  }

  const canInvite =
    ctx.role === 'client' ||
    ctx.role === 'intern' ||
    ctx.role === 'manager' ||
    isFirmWideAdmin(ctx.role);
  if (!canInvite) {
    throw new Error('Not permitted to invite clients');
  }

  const email = input.email.trim().toLowerCase();
  if (!email || !email.includes('@')) {
    throw new Error('invalid_email');
  }
  // The shared default becomes the client temporary password from Secrets Manager.
  const password = await clientPasswordFor(input.password.trim());
  if (password.length < 8) {
    throw new Error('password_too_short');
  }

  const [eng] = await db
    .select()
    .from(engagements)
    .where(eq(engagements.id, access.dbId))
    .limit(1);
  if (!eng) throw new Error('Engagement not found or not permitted');

  // Owner decision (client portal v7): only the Primary contact may invite.
  if (ctx.role === 'client' && !(await isPrimaryClient(ctx.userId, access.dbId, eng.clientUserId))) {
    throw new Error('Only the Primary contact can invite (not permitted)');
  }

  const orgClientId = eng.clientId || generateClientId();
  const name = input.fullName?.trim() || email.split('@')[0] || 'Client';

  const [existing] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.email, email))
    .limit(1);

  let userId: string;
  let createdNewUser = false;

  if (existing) {
    // A client may only invite brand-new people (security review H1): attaching
    // an existing account — possibly another company's client — to this
    // engagement is staff-only. One generic error, no account-type hint.
    if (ctx.role === 'client') {
      throw new Error('invite_existing_account_not_allowed');
    }
    if (existing.role !== 'client') {
      throw new Error('email_not_a_client');
    }
    userId = existing.id;
    if (existing.status === 'removed') {
      await reactivateRemovedClient(existing.id);
    }
    // Ensure they share org client id when joining this project.
    if (!existing.clientId && orgClientId) {
      await db
        .update(profiles)
        .set({ clientId: orgClientId, updatedAt: new Date() })
        .where(eq(profiles.id, existing.id));
    }
  } else {
    const passwordHash = await bcrypt.hash(password, 10);
    const [row] = await db
      .insert(profiles)
      .values({
        email,
        passwordHash,
        // Audit I-058: a temporary password; the client sets their own at first sign-in.
        mustChangePassword: true,
        name,
        role: 'client',
        status: 'active',
        clientId: orgClientId,
      })
      .returning({ id: profiles.id });
    userId = row.id;
    createdNewUser = true;
  }

  const already = await db
    .select({ id: engagementClients.id })
    .from(engagementClients)
    .where(
      and(
        eq(engagementClients.engagementId, access.dbId),
        eq(engagementClients.userId, userId),
      ),
    )
    .limit(1);

  if (already.length > 0) {
    throw new Error('already_a_member');
  }

  // Also treat primary owner pointer as member if inviting someone new while
  // owner row might be missing — ensure owner exists first.
  if (eng.clientUserId) {
    await ensureEngagementClientMember({
      engagementDbId: access.dbId,
      userId: eng.clientUserId,
      memberRole: 'owner',
    });
  }

  // A project with no client yet: the first person added becomes its primary contact, so the
  // portal, the welcome email and "Change client" all find them.
  const firstClient = !eng.clientUserId;
  if (firstClient) {
    await db
      .update(engagements)
      .set({ clientUserId: userId, ...(eng.clientId ? {} : { clientId: orgClientId }), updatedAt: new Date() })
      .where(eq(engagements.id, access.dbId));
  }

  await ensureEngagementClientMember({
    engagementDbId: access.dbId,
    userId,
    memberRole: firstClient ? 'owner' : 'member',
    invitedBy: ctx.userId,
  });

  await recordAuditEvent(ctx, {
    engagementId: appEngagementId(access.dbId),
    action: 'client.invite',
    summary: `Invited client ${email} to project`,
    actorEmail: ctx.email,
    actorName: ctx.name,
    metadata: { invitedUserId: userId, createdNewUser },
  });

  return {
    userId,
    email,
    name: existing?.name?.trim() || name,
    tempPassword: password,
    createdNewUser,
  };
}

export interface SubstituteEngagementClientInput {
  engagementId: string;
  /** Existing member to remove (self or another client on this project). */
  replaceUserId: string;
  email: string;
  fullName?: string;
  password: string;
}

export interface SubstituteEngagementClientResult {
  replacedUserId: string;
  replacedEmail: string;
  replacedName: string;
  userId: string;
  email: string;
  name: string;
  tempPassword: string;
  createdNewUser: boolean;
  memberRole: 'owner' | 'member';
  becamePrimary: boolean;
  /** True when the actor replaced themselves and no longer has access. */
  actorLostAccess: boolean;
  /** True when the outgoing client left their last project and moved to Removed clients. */
  replacedRemoved: boolean;
  companyName: string;
}

/**
 * Replace one client on a project with another person (new or existing client account).
 * - Any client member may substitute themselves or another client on the same project.
 * - Staff / firm admins with access may also substitute.
 * - The replacement inherits the outgoing member's role; if they were primary
 *   (`engagements.client_user_id`), the pointer moves to the new user.
 */
export async function substituteEngagementClient(
  ctx: AuthContext,
  input: SubstituteEngagementClientInput,
): Promise<SubstituteEngagementClientResult> {
  const access = await assertEngagementAccess(ctx, input.engagementId);
  if (!access.ok) {
    throw new Error('Engagement not found or not permitted');
  }

  const canSubstitute =
    ctx.role === 'client' ||
    ctx.role === 'intern' ||
    ctx.role === 'manager' ||
    isFirmWideAdmin(ctx.role);
  if (!canSubstitute) {
    throw new Error('Not permitted to substitute clients');
  }

  const replaceUserId = input.replaceUserId.trim();
  if (!replaceUserId) throw new Error('missing_replace_user');

  const email = input.email.trim().toLowerCase();
  if (!email || !email.includes('@')) throw new Error('invalid_email');
  const password = await clientPasswordFor(input.password.trim());
  if (password.length < 8) throw new Error('password_too_short');

  const [eng] = await db
    .select()
    .from(engagements)
    .where(eq(engagements.id, access.dbId))
    .limit(1);
  if (!eng) throw new Error('Engagement not found or not permitted');

  // Ensure primary pointer has a membership row before resolving roles.
  if (eng.clientUserId) {
    await ensureEngagementClientMember({
      engagementDbId: access.dbId,
      userId: eng.clientUserId,
      memberRole: 'owner',
    });
  }

  const members = await db
    .select({
      userId: engagementClients.userId,
      memberRole: engagementClients.memberRole,
      email: profiles.email,
      name: profiles.name,
    })
    .from(engagementClients)
    .innerJoin(profiles, eq(profiles.id, engagementClients.userId))
    .where(eq(engagementClients.engagementId, access.dbId));

  const outgoing = members.find((m) => m.userId === replaceUserId);
  if (!outgoing) {
    // Primary without membership row — treat as owner if pointer matches.
    if (eng.clientUserId === replaceUserId) {
      const [primary] = await db
        .select({
          id: profiles.id,
          email: profiles.email,
          name: profiles.name,
        })
        .from(profiles)
        .where(eq(profiles.id, replaceUserId))
        .limit(1);
      if (!primary) throw new Error('replace_user_not_on_project');
      members.push({
        userId: primary.id,
        memberRole: 'owner',
        email: primary.email,
        name: primary.name,
      });
    } else {
      throw new Error('replace_user_not_on_project');
    }
  }

  const target = members.find((m) => m.userId === replaceUserId);
  if (!target) throw new Error('replace_user_not_on_project');

  if (ctx.role === 'client') {
    const actorOnProject =
      members.some((m) => m.userId === ctx.userId) || eng.clientUserId === ctx.userId;
    if (!actorOnProject) {
      throw new Error('Not permitted to substitute clients');
    }
    // Client portal v7: a member may hand off their own seat; replacing
    // someone else is the Primary contact's call (same rule as inviting).
    if (
      replaceUserId !== ctx.userId &&
      !(await isPrimaryClient(ctx.userId, access.dbId, eng.clientUserId))
    ) {
      throw new Error('Only the Primary contact can substitute others (not permitted)');
    }
  }

  const orgClientId = eng.clientId || generateClientId();
  const name = input.fullName?.trim() || email.split('@')[0] || 'Client';
  const wasPrimary = eng.clientUserId === replaceUserId;
  const inheritedRole: 'owner' | 'member' =
    wasPrimary || target.memberRole === 'owner' ? 'owner' : 'member';

  const [existing] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.email, email))
    .limit(1);

  let newUserId: string;
  let createdNewUser = false;

  if (existing) {
    if (existing.id === replaceUserId) {
      throw new Error('cannot_substitute_with_same_user');
    }
    if (existing.role !== 'client') {
      throw new Error('email_not_a_client');
    }
    const already = members.some((m) => m.userId === existing.id);
    if (already) {
      throw new Error('already_a_member');
    }
    newUserId = existing.id;
    if (existing.status === 'removed') {
      await reactivateRemovedClient(existing.id);
    }
    if (!existing.clientId && orgClientId) {
      await db
        .update(profiles)
        .set({ clientId: orgClientId, updatedAt: new Date() })
        .where(eq(profiles.id, existing.id));
    }
  } else {
    const passwordHash = await bcrypt.hash(password, 10);
    const [row] = await db
      .insert(profiles)
      .values({
        email,
        passwordHash,
        // Audit I-058: a temporary password; the client sets their own at first sign-in.
        mustChangePassword: true,
        name,
        role: 'client',
        status: 'active',
        clientId: orgClientId,
      })
      .returning({ id: profiles.id });
    newUserId = row.id;
    createdNewUser = true;
  }

  const displayName =
    (createdNewUser ? name : existing?.name?.trim() || name) || email;

  await db.transaction(async (tx) => {
    await tx
      .delete(engagementClients)
      .where(
        and(
          eq(engagementClients.engagementId, access.dbId),
          eq(engagementClients.userId, replaceUserId),
        ),
      );

    await tx
      .insert(engagementClients)
      .values({
        engagementId: access.dbId,
        userId: newUserId,
        memberRole: inheritedRole,
        invitedBy: ctx.userId,
      })
      .onConflictDoNothing({
        target: [engagementClients.engagementId, engagementClients.userId],
      });

    await tx
      .update(engagementClients)
      .set({ memberRole: inheritedRole, invitedBy: ctx.userId })
      .where(
        and(
          eq(engagementClients.engagementId, access.dbId),
          eq(engagementClients.userId, newUserId),
        ),
      );

    if (wasPrimary) {
      await tx
        .update(engagements)
        .set({
          clientUserId: newUserId,
          clientName: displayName,
          clientId: orgClientId,
          updatedAt: new Date(),
        })
        .where(eq(engagements.id, access.dbId));

      // Single owner role after primary handoff.
      await tx
        .update(engagementClients)
        .set({ memberRole: 'member' })
        .where(
          and(
            eq(engagementClients.engagementId, access.dbId),
            eq(engagementClients.memberRole, 'owner'),
          ),
        );
      await tx
        .update(engagementClients)
        .set({ memberRole: 'owner' })
        .where(
          and(
            eq(engagementClients.engagementId, access.dbId),
            eq(engagementClients.userId, newUserId),
          ),
        );
    }
  });

  const replacedRemoved = await markClientRemovedIfOrphaned({
    userId: replaceUserId,
    reason: `Replaced by ${email} on ${eng.companyName}`,
  });

  await recordAuditEvent(ctx, {
    engagementId: appEngagementId(access.dbId),
    action: 'client.substitute',
    summary: `Substituted ${target.email} with ${email} on project`,
    actorEmail: ctx.email,
    actorName: ctx.name,
    metadata: {
      replacedUserId: replaceUserId,
      replacedEmail: target.email,
      newUserId,
      newEmail: email,
      createdNewUser,
      memberRole: wasPrimary ? 'owner' : inheritedRole,
      becamePrimary: wasPrimary,
      replacedRemoved,
    },
  });

  return {
    replacedUserId: replaceUserId,
    replacedEmail: target.email,
    replacedName: target.name?.trim() || target.email,
    userId: newUserId,
    email,
    name: displayName,
    tempPassword: password,
    createdNewUser,
    memberRole: wasPrimary ? 'owner' : inheritedRole,
    becamePrimary: wasPrimary,
    actorLostAccess: ctx.role === 'client' && ctx.userId === replaceUserId,
    replacedRemoved,
    companyName: eng.companyName,
  };
}
