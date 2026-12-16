import 'server-only';
import { eq } from 'drizzle-orm';
import { db } from '@/db/client';
import {
  complianceInstanceDetails,
  complianceInstanceProofs,
  complianceInstanceWorkflow,
  complianceInstances,
  complianceObligations,
  profiles,
} from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { recordFilingEvent } from '@/db/repositories/filing-events';
import { assertEngagementAccess } from '@/db/repositories/engagements';
import { resolveEngagementRecipients } from '@/db/repositories/engagement-recipients';
import { createNotificationsForUsers } from '@/db/repositories/notifications';
import { statutoryHref } from '@/db/repositories/compliance-tasks/shared';
import { isAdminOrManager, isFirmWideAdmin } from '@/lib/auth';
import { FILING_CHECK_STATUS, chainStateOf, currentStep, hasFilingProof, mayDecide, maySendFiling, PROOF_KIND_LABEL, type ProofKind } from '@/lib/compliance-tasks/approval-chain';
import { isStage, stageFromRegister } from '@/lib/compliance-tasks/model';
import { createDocument } from '@/db/repositories/documents';
import { bucketKey } from '@/storage/s3';
import { titleWithPeriod } from '@/lib/compliance/period-title';
import { appEngagementId } from '@/lib/projects/legacy-engagement-ids';

/**
 * FILING STATUS — staff mark a compliance filing filed, or reopen it.
 *
 * Before this there was no write path for `compliance_instances.filed_on`, so the
 * Filings bulk bar and the task drawer could not finish a filing.
 *
 * ACCESS (the approval chain, owner decision 16 Dec 2026, `src/lib/compliance-tasks/approval-chain.ts`):
 *   - A filing is filed only after it is approved (by the admin, and by the client when the admin
 *     sent it there). Before that, "Mark filed" is refused.
 *   - When it is approved, a lead's or manager's "Mark filed" does not file it. It sends the
 *     filing details (date and proof) for the filing check. The row comes back with the status
 *     `filing-check`. An acknowledgement or a challan proof must be attached first.
 *   - At the filing check, a manager (an admin, when a manager or admin sent it) marks it filed.
 *     The person who sent the details is recorded as the filer. Nobody checks their own filing.
 *   - An admin or super admin may still record a filing as filed at any other step, for example
 *     a filing done outside the app. The audit event marks it as an admin override.
 *   - Clients never mark a filing filed; their proof upload leaves the decision to staff.
 *   - reopen: admin, super admin or a manager on an owned engagement.
 *   - an instance on an engagement outside the caller's scope reads as not found.
 * Every change writes an audit event with the old and new state. Marking filed also records who
 * filed it (`compliance_instance_details.filed_by`, with the time), copies the proofs to the
 * documents vault, and tells the engagement's managers and clients in the bell.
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

export { FILING_CHECK_STATUS };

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
      complianceArea: complianceObligations.complianceArea,
      stage: complianceInstanceWorkflow.stage,
      reviewerId: complianceInstanceWorkflow.reviewerId,
      reviewStep: complianceInstanceWorkflow.reviewStep,
      submittedBy: complianceInstanceWorkflow.submittedBy,
      managerApprovedBy: complianceInstanceWorkflow.managerApprovedBy,
      adminApprovedBy: complianceInstanceWorkflow.adminApprovedBy,
      filingSentBy: complianceInstanceWorkflow.filingSentBy,
      filingOn: complianceInstanceWorkflow.filingOn,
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

/** The role of one person, or null. */
async function roleOf(userId: string | null | undefined): Promise<string | null> {
  if (!userId) return null;
  const [p] = await db.select({ role: profiles.role }).from(profiles).where(eq(profiles.id, userId)).limit(1);
  return p?.role ?? null;
}

/** Where the filing stands in the approval chain. */
async function chainOfRow(row: ScopedFiling) {
  const stage = isStage(row.stage) ? row.stage : stageFromRegister(row.status, row.filedOn);
  return chainStateOf({
    stage,
    workflow: row,
    approvedOn: row.approvedOn,
    filed: row.status === 'filed' && Boolean(row.filedOn),
    reviewerId: row.reviewerId ?? null,
    filingSentByRole: await roleOf(row.filingSentBy),
  });
}

async function proofKindsOf(instanceId: string): Promise<string[]> {
  const rows = await db.select({ kind: complianceInstanceProofs.kind }).from(complianceInstanceProofs).where(eq(complianceInstanceProofs.instanceId, instanceId));
  return rows.map((r) => r.kind);
}

/** The people who run the filing check: managers, or admins when a manager or admin sent it. Never throws. */
async function notifyFilingCheck(ctx: AuthContext, row: ScopedFiling, toAdmins: boolean): Promise<void> {
  try {
    const recipients = await resolveEngagementRecipients(row.engagementId);
    if (!recipients) return;
    const list = toAdmins ? recipients.admins.map((p) => ({ userId: p.userId, role: 'admin' })) : recipients.managers.map((p) => ({ userId: p.userId, role: 'manager' }));
    const people = list.filter((p, i, all) => p.userId && p.userId !== ctx.userId && all.findIndex((q) => q.userId === p.userId) === i);
    if (people.length === 0) return;
    await createNotificationsForUsers(
      people.map((p) => ({
        userId: p.userId,
        kind: 'compliance.task' as const,
        title: `Check the filing details: ${titleWithPeriod(row.particular ?? 'Filing', row.periodLabel)}`,
        body: `${recipients.companyName}: ${ctx.name} filed it and sent the details.`,
        engagementId: appEngagementId(row.engagementId),
        companyName: recipients.companyName,
        itemId: row.id,
        href: statutoryHref(p.role, row.obligationId, row.id),
        actorId: ctx.userId,
        actorName: ctx.name,
      })),
    );
  } catch (err) {
    console.error('[filing-status] filing check notification failed', row.id, err);
  }
}

/**
 * The lead (or manager) filed it on the portal: the filing date and proof go for the filing check.
 * Only for an approved filing, with an acknowledgement or a challan attached (Q5).
 */
export async function sendFilingForCheck(ctx: AuthContext, instanceId: string, input: { filedOn?: string } = {}): Promise<FiledRow> {
  const row = await loadScoped(ctx, instanceId);
  return sendScopedForCheck(ctx, row, input.filedOn);
}

async function sendScopedForCheck(ctx: AuthContext, row: ScopedFiling, filedOnInput: string | undefined): Promise<FiledRow> {
  if (row.status === 'filed' && row.filedOn) throw new FilingStatusError('Already filed', 409);
  const chain = await chainOfRow(row);
  if (!maySendFiling(chain, ctx)) throw new FilingStatusError(CHAIN_TEXT.not_ready_to_file, 409);
  const filedOn = filedOnInput ?? todayIst();
  if (filedOn > todayIst()) throw new FilingStatusError('The filed date cannot be in the future', 400);
  if (!hasFilingProof(await proofKindsOf(row.id))) throw new FilingStatusError(CHAIN_TEXT.filing_proof_required, 409);
  const now = new Date();
  const set = { stage: 'review', reviewStep: 'filing', filingOn: filedOn, filingSentBy: ctx.userId, filingSentAt: now, reviewNote: null, updatedBy: ctx.userId, updatedAt: now };
  await db
    .insert(complianceInstanceWorkflow)
    .values({ instanceId: row.id, engagementId: row.engagementId, ...set })
    .onConflictDoUpdate({ target: complianceInstanceWorkflow.instanceId, set });
  void recordFilingEvent(ctx, { instanceId: row.id, side: 'sbc', label: 'Filing details sent for check' });
  void recordAuditEvent(ctx, {
    engagementId: row.engagementId,
    action: 'compliance.filing_sent',
    summary: `Filing details sent for check (filed on ${filedOn})`,
    metadata: { instanceId: row.id, filedOn },
  });
  // Q4: a manager's or admin's own filing is checked by an admin.
  await notifyFilingCheck(ctx, row, ctx.role !== 'intern');
  return { id: row.id, status: FILING_CHECK_STATUS, filedOn: null };
}

/** Short refusals for the chain, in plain words. */
const CHAIN_TEXT = {
  not_ready_to_file: 'This filing is not approved yet. It is filed after the admin (and the client, when asked) approve it.',
  filing_proof_required: 'Add the acknowledgement or the challan before you send the filing details.',
  own_check: 'Nobody checks their own filing. Another person checks the filing details.',
  not_checker: 'A manager checks these filing details (an admin, when a manager or admin filed it).',
};

const PROOF_FOLDER: Record<string, string> = {
  acknowledgement: 'Acknowledgements',
  challan: 'Challans',
  return: 'Returns',
  working: 'Workings',
  certificate: 'Certificates',
  other: 'Other papers',
};

/**
 * When a filing is filed, its proofs are copied to the client's documents vault, one folder per
 * kind under the compliance area. A working stays for staff only; the rest are shared with the
 * client. The copy points at the same stored file, so nothing is uploaded twice. Never throws.
 */
async function copyProofsToVault(ctx: AuthContext, row: ScopedFiling): Promise<void> {
  try {
    const proofs = await db
      .select({ storagePath: complianceInstanceProofs.storagePath, fileName: complianceInstanceProofs.fileName, mime: complianceInstanceProofs.mime, sizeBytes: complianceInstanceProofs.sizeBytes, kind: complianceInstanceProofs.kind })
      .from(complianceInstanceProofs)
      .where(eq(complianceInstanceProofs.instanceId, row.id));
    const area = (row.complianceArea ?? 'Compliance').trim() || 'Compliance';
    for (const p of proofs) {
      const folder = PROOF_FOLDER[p.kind] ?? PROOF_KIND_LABEL[p.kind as ProofKind] ?? 'Other papers';
      await createDocument(ctx, {
        engagementId: row.engagementId,
        fileName: p.fileName,
        objectKey: bucketKey('engagement-documents', p.storagePath),
        category: `${area} · ${folder}`.slice(0, 64),
        contentType: p.mime,
        sizeBytes: p.sizeBytes,
        sharedWithClient: p.kind !== 'working',
      });
    }
  } catch (err) {
    console.error('[filing-status] vault copy failed', row.id, err);
  }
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
  let filedOn = input.filedOn ?? todayIst();
  let filedBy = ctx.userId;
  let override = false;

  if (source === 'staff') {
    const chain = await chainOfRow(row);
    const at = currentStep(chain);
    if (at === 'filing') {
      // The filing check passes: the person who sent the details filed it, on the date they gave.
      if (chain.sentBy === ctx.userId) throw new FilingStatusError(CHAIN_TEXT.own_check, 403);
      if (!mayDecide(chain, ctx)) throw new FilingStatusError(CHAIN_TEXT.not_checker, 403);
      filedBy = row.filingSentBy ?? ctx.userId;
      filedOn = input.filedOn ?? row.filingOn ?? todayIst();
    } else if (isFirmWideAdmin(ctx.role)) {
      override = at !== 'to-file';
    } else if (at === 'to-file') {
      return sendScopedForCheck(ctx, row, input.filedOn);
    } else {
      throw new FilingStatusError(CHAIN_TEXT.not_ready_to_file, 409);
    }
  }
  if (filedOn > todayIst()) throw new FilingStatusError('The filed date cannot be in the future', 400);

  const [updated] = await db
    .update(complianceInstances)
    .set({ status: 'filed', filedOn, filedNote: input.note?.trim() || row.filedNote })
    .where(eq(complianceInstances.id, instanceId))
    .returning({ id: complianceInstances.id, status: complianceInstances.status, filedOn: complianceInstances.filedOn });

  if (row.reviewStep) {
    // The chain is done: no step is open any more.
    await db.update(complianceInstanceWorkflow).set({ reviewStep: null, reviewNote: null, updatedBy: ctx.userId, updatedAt: new Date() }).where(eq(complianceInstanceWorkflow.instanceId, instanceId));
  }

  if (source !== 'import') {
    // Who filed it, and when: the filing's "Filed by" line reads this row.
    const now = new Date();
    await db
      .insert(complianceInstanceDetails)
      .values({ instanceId, filedBy, updatedBy: ctx.userId, updatedAt: now })
      .onConflictDoUpdate({
        target: complianceInstanceDetails.instanceId,
        set: { filedBy, updatedBy: ctx.userId, updatedAt: now },
      });
  }

  void recordAuditEvent(ctx, {
    engagementId: row.engagementId,
    action: 'compliance.filed',
    summary: override ? `Filing marked filed on ${filedOn} by an admin, before the approval chain ended` : `Filing marked filed on ${filedOn}`,
    metadata: { instanceId, filedOn, dueDate: row.dueDate, from: row.status, onTime: filedOn <= row.dueDate, ...(override ? { adminOverride: true } : {}) },
  });
  void recordFilingEvent(ctx, { instanceId, side: 'sbc', label: filedOn <= row.dueDate ? 'Filed' : 'Filed late' });
  if (source !== 'import') {
    await copyProofsToVault(ctx, row);
    await notifyFiled(ctx, row, filedOn);
  }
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
