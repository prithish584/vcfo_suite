import 'server-only';
import { and, desc, eq, inArray, lt, or, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { auditEvents } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { engagementDbId } from '@/lib/projects/legacy-engagement-ids';
import { auditResultOf, checklistItemLabel } from '@/lib/audit/audit-log';
import type { AuditEventRow, RecordAuditEventInput } from '@/lib/audit/audit-log';

/**
 * AUDIT EVENTS REPOSITORY — the write/read half of src/lib/audit/audit-log.ts.
 *
 * >>> ACCESS CONTROL (Path A) <<<
 * Predicate: `src/lib/audit/audit-event-access.ts`.
 *   admin / super_admin — unrestricted (firm-wide)
 *   manager — events whose engagement_id is in owned/assigned set
 *             (`manager_id` + `engagement_managers` + legacy admin_id).
 *             Null engagement_id rows are dropped.
 *   intern  — actor_user_id = self OR engagement_id in assigned set
 *             (`intern_id` + `engagement_leads`). Own actor always.
 *             Unrelated-company and unscoped admin noise stay hidden.
 *   client  — engagement_id in own set (primary + `engagement_clients`).
 *
 * Insert: any authenticated user; actor_user_id forced to session user.
 */

/** A database row as the shared `AuditEventRow` (also read by `sent-emails.ts`). */
export function toAuditEventRow(r: typeof auditEvents.$inferSelect): AuditEventRow {
  return {
    id: r.id,
    created_at: r.createdAt.toISOString(),
    actor_user_id: r.actorUserId,
    actor_role: r.actorRole,
    actor_email: r.actorEmail,
    actor_name: r.actorName,
    engagement_id: r.engagementId,
    action: r.action,
    summary: r.summary,
    metadata: (r.metadata ?? {}) as Record<string, unknown>,
    result: auditResultOf({ result: r.result as AuditEventRow['result'] }),
  };
}

/** The row values for one write. Actor is ALWAYS the session user (the old WITH CHECK clause). */
/**
 * Zoho profiles (Z5): the box and the profile behind the action, from the guard (`ctx.gate`,
 * `ctx.profile`). Kept under one `access` key so it never clashes with the caller's own fields.
 */
function withAccess(ctx: AuthContext, metadata: Record<string, unknown>): Record<string, unknown> {
  if (!ctx.gate && !ctx.profile) return metadata;
  if ('access' in metadata) return metadata;
  return {
    ...metadata,
    access: {
      ...(ctx.gate ? { box: ctx.gate.box, byBox: ctx.gate.byBox } : {}),
      ...(ctx.profile ? { profileId: ctx.profile.id, profile: ctx.profile.name } : {}),
    },
  };
}

function auditRowValues(ctx: AuthContext, input: RecordAuditEventInput, rawMetadata: Record<string, unknown>) {
  const metadata = withAccess(ctx, rawMetadata);
  // View as (roles plus): the admin who is looking is the actor, never the viewed person.
  if (ctx.viewAs) {
    return {
      actorUserId: ctx.viewAs.userId,
      actorRole: ctx.viewAs.role,
      actorEmail: ctx.viewAs.email || null,
      actorName: ctx.viewAs.name || null,
      engagementId: input.engagementId ? engagementDbId(input.engagementId) : null,
      action: input.action,
      summary: input.summary,
      metadata: { ...metadata, viewingAs: ctx.userId },
      result: input.result ?? 'ok',
    };
  }
  return {
    actorUserId: ctx.userId,
    actorRole: ctx.role,
    actorEmail: input.actorEmail ?? ctx.email ?? null,
    actorName: input.actorName ?? ctx.name ?? null,
    engagementId: input.engagementId ? engagementDbId(input.engagementId) : null,
    action: input.action,
    summary: input.summary,
    metadata,
    result: input.result ?? 'ok',
  };
}

/**
 * The audit write, throwing when the database refuses it. For a caller that must report a failed
 * write itself, such as the live browser audit, which logs and alerts on it (LB-13).
 */
export async function recordAuditEventOrThrow(ctx: AuthContext, input: RecordAuditEventInput): Promise<void> {
  await db.insert(auditEvents).values(auditRowValues(ctx, input, input.metadata ?? {}));
}

/**
 * Best-effort audit write; failures are logged and never thrown to callers.
 * That contract is deliberate and preserved from the original — an audit
 * failure must not roll back or block the user action it was describing.
 */
export async function recordAuditEvent(
  ctx: AuthContext,
  input: RecordAuditEventInput,
): Promise<void> {
  try {
    await recordAuditEventOrThrow(ctx, input);
  } catch (err) {
    console.warn('[audit] record threw', err instanceof Error ? err.message : err);
  }
}

/**
 * The write for an event that must exist at most once, throwing when the database refuses it.
 * The key is stored as `metadata.dedupeKey`; a transaction-scoped advisory lock on it makes the
 * check and the insert one step, so two writers racing on the same key leave one row. Answers true
 * when this call wrote the row and false when the row was already there.
 */
export async function recordAuditEventOnceOrThrow(
  ctx: AuthContext,
  input: RecordAuditEventInput,
  dedupeKey: string,
): Promise<boolean> {
  const engagementUuid = input.engagementId ? engagementDbId(input.engagementId) : null;
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${dedupeKey}))`);
    const [hit] = await tx
      .select({ id: auditEvents.id })
      .from(auditEvents)
      // The engagement narrows the search to its index; the key alone decides.
      .where(
        and(
          engagementUuid ? eq(auditEvents.engagementId, engagementUuid) : undefined,
          sql`${auditEvents.metadata}->>'dedupeKey' = ${dedupeKey}`,
        ),
      )
      .limit(1);
    if (hit) return false;
    await tx.insert(auditEvents).values(auditRowValues(ctx, input, { ...(input.metadata ?? {}), dedupeKey }));
    return true;
  });
}

/**
 * `recordAuditEvent` for an event that must exist at most once, such as the start or the end of a
 * live browser session, whichever writer gets there first (`recordAuditEventOnceOrThrow`).
 * Best-effort like the plain write: failures are logged and never thrown. Answers true when this
 * call wrote the row.
 */
export async function recordAuditEventOnce(
  ctx: AuthContext,
  input: RecordAuditEventInput,
  dedupeKey: string,
): Promise<boolean> {
  try {
    return await recordAuditEventOnceOrThrow(ctx, input, dedupeKey);
  } catch (err) {
    console.warn('[audit] record once threw', err instanceof Error ? err.message : err);
    return false;
  }
}

export interface ListAuditEventsOptions {
  engagementId?: string | null;
  /** Keyset pagination cursor — return events strictly older than this. */
  before?: Date;
  /**
   * Tie-break for `before`: the id of the last row already shown. With it, rows in the same
   * millisecond as the cursor are split by id, so a page boundary never skips or repeats one.
   */
  beforeId?: string;
  limit?: number;
  /** Only rows with this action, e.g. `email.sent` (GL-07: who emailed from a step, and when). */
  action?: string;
}

/**
 * `created_at` to the millisecond. A JS Date carries milliseconds and Postgres keeps
 * microseconds, so the cursor compares and orders on the truncated value, then on id.
 */
const createdMs = sql`date_trunc('milliseconds', ${auditEvents.createdAt})`;

/** Admin/super (all), manager (owned clients), intern (own actor + shared clients). */
export async function listAuditEvents(
  ctx: AuthContext,
  options: ListAuditEventsOptions = {},
): Promise<AuditEventRow[]> {
  const { isAdminOrManager, isFirmWideAdmin } = await import('@/lib/auth');

  if (!isAdminOrManager(ctx.role) && ctx.role !== 'intern' && ctx.role !== 'client') {
    return [];
  }

  // Dynamic import avoids circular init with engagements → auditChecklistItemPatch.
  const { listScopedEngagementIds } = await import('@/db/repositories/engagements');
  const { engagementDbId } = await import('@/lib/projects/legacy-engagement-ids');

  const conds = [];
  if (options.engagementId) {
    const dbId = engagementDbId(options.engagementId);
    // Path A allowlist (includes lead/manager membership, not only primary pointer).
    if (!isFirmWideAdmin(ctx.role)) {
      const ids = await listScopedEngagementIds(ctx);
      if (!ids.includes(dbId)) return [];
    }
    conds.push(eq(auditEvents.engagementId, dbId));
  } else if (isFirmWideAdmin(ctx.role)) {
    // Firm-wide: no extra predicate.
  } else if (ctx.role === 'intern') {
    const ids = await listScopedEngagementIds(ctx);
    const internScope =
      ids.length > 0
        ? or(eq(auditEvents.actorUserId, ctx.userId), inArray(auditEvents.engagementId, ids))
        : eq(auditEvents.actorUserId, ctx.userId);
    conds.push(internScope);
  } else {
    const ids = await listScopedEngagementIds(ctx);
    if (ids.length === 0) return [];
    conds.push(inArray(auditEvents.engagementId, ids));
  }

  // A client sees only the client-visible actions, the same allowlist as the portal's own
  // Audit page (`client-audit.ts`), never staff-only actions on their engagement.
  const clientAudit = ctx.role === 'client' ? await import('@/db/repositories/client-audit') : null;
  if (clientAudit) conds.push(clientAudit.clientVisibleAuditPredicate());

  if (options.action) conds.push(eq(auditEvents.action, options.action));

  if (options.before && !Number.isNaN(options.before.getTime())) {
    if (options.beforeId) {
      // Sargable bound first, then the exact (millisecond, id) keyset.
      conds.push(lt(auditEvents.createdAt, new Date(options.before.getTime() + 1)));
      conds.push(
        or(
          sql`${createdMs} < ${options.before}`,
          and(sql`${createdMs} = ${options.before}`, lt(auditEvents.id, options.beforeId)),
        ),
      );
    } else {
      conds.push(lt(auditEvents.createdAt, options.before));
    }
  }

  // 501 so a route can ask for one more than its page and know whether an older page exists.
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 501);
  const rows = await db
    .select()
    .from(auditEvents)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(createdMs), desc(auditEvents.id))
    .limit(limit);

  if (clientAudit) {
    // Client-safe projection: no staff e-mail addresses, ids or metadata.
    return rows.map((r) => ({
      ...toAuditEventRow(r),
      actor_email: null,
      summary: clientAudit.scrubForClient(r.summary),
      metadata: {},
    }));
  }
  return rows.map(toAuditEventRow);
}

function isMilestoneDocStoragePath(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || /^https?:\/\//i.test(trimmed)) return false;
  const parts = trimmed.split('/');
  if (parts.length < 3) return false;
  const segment = parts[parts.length - 1] ?? '';
  const dash = segment.indexOf('-');
  return dash > 0 && /^\d+$/.test(segment.slice(0, dash));
}

function fileNameFromMilestonePath(path: string): string {
  const segment = path.split('/').pop() ?? path;
  const dash = segment.indexOf('-');
  if (dash > 0 && /^\d+$/.test(segment.slice(0, dash))) {
    return segment.slice(dash + 1);
  }
  return segment;
}

/**
 * SA-02: answers whose every change is logged with the old value, the new value, the user and the
 * time (the user and the time are the event's own columns).
 */
const VALUE_AUDITED_FIELDS: Readonly<Record<string, { fieldId: string; action: RecordAuditEventInput['action']; label: string }[]>> = {
  'pre-5': [{ fieldId: 'nameApprovalExpiryDate', action: 'checklist.name_expiry_change', label: 'name approval expiry date' }],
};

/**
 * Log deliver / milestone-document-remove / audited-value side effects after a checklist patch.
 * Fire-and-forget, exactly as before — callers do not await this.
 */
export function auditChecklistItemPatch(
  ctx: AuthContext,
  appEngagementId: string,
  itemId: string,
  patch: {
    deliveredToClientAt?: string;
    responses?: Record<string, string>;
  },
  previous?: Record<string, { responses?: Record<string, string> }>,
): void {
  if (patch.deliveredToClientAt?.trim()) {
    void recordAuditEvent(ctx, {
      engagementId: appEngagementId,
      action: 'checklist.deliver',
      summary: `Delivered milestone to client: ${checklistItemLabel(itemId)}`,
      metadata: { itemId },
    });
  }

  if (!patch.responses || !previous) return;

  const prevResponses = previous[itemId]?.responses ?? {};
  for (const audited of VALUE_AUDITED_FIELDS[itemId] ?? []) {
    if (!(audited.fieldId in patch.responses)) continue;
    const oldValue = (prevResponses[audited.fieldId] ?? '').trim();
    const newValue = (patch.responses[audited.fieldId] ?? '').trim();
    if (oldValue === newValue) continue;
    void recordAuditEvent(ctx, {
      engagementId: appEngagementId,
      action: audited.action,
      summary: `Changed the ${audited.label} from ${oldValue || 'empty'} to ${newValue || 'empty'}`,
      metadata: { itemId, fieldId: audited.fieldId, oldValue: oldValue || null, newValue: newValue || null },
    });
  }
  for (const [fieldId, newVal] of Object.entries(patch.responses)) {
    const oldVal = (prevResponses[fieldId] ?? '').trim();
    const nextVal = (newVal ?? '').trim();
    if (oldVal && isMilestoneDocStoragePath(oldVal) && !nextVal) {
      void recordAuditEvent(ctx, {
        engagementId: appEngagementId,
        action: 'milestone_document.remove',
        summary: `Removed milestone document: ${fileNameFromMilestonePath(oldVal)}`,
        metadata: { itemId, fieldId, previousPath: oldVal },
      });
    }
  }
}
