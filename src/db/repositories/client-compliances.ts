import 'server-only';

import { and, asc, count, eq, gte, inArray, isNull, lte, ne, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '@/db/client';
import {
  complianceInstanceDetails,
  complianceInstanceProofs,
  complianceInstanceWorkflow,
  complianceInstances,
  complianceObligations,
  complianceReminders,
  engagements,
  notificationPrefs,
  profiles,
  engagementBranches,
} from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { placeLabel } from '@/lib/branches/labels';
import { assertEngagementAccess, listScopedEngagementIds } from '@/db/repositories/engagements';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { recordFilingEvent } from '@/db/repositories/filing-events';
import { reminderIsDue } from '@/lib/notify/reminder-days';
import { createNotificationsForUsers } from '@/db/repositories/notifications';
import { appEngagementId } from '@/lib/projects/legacy-engagement-ids';
import { bucketKey, putObject, signedDownloadUrl, deleteObject } from '@/storage/s3';
import { systemGetReminderDays } from '@/db/repositories/firm-settings';
import { systemGetRemindDays } from '@/db/repositories/notification-prefs';
import {
  addDays,
  areaOf,
  authorityName,
  daysBetween,
  displayName,
  displayPeriod,
  fmtDM,
  freqLabel,
  fyMonths,
  periodLong,
  todayIso,
  type PortalFiling,
} from '@/lib/client-portal/compliances';
import { titleWithPeriod } from '@/lib/compliance/period-title';
import { keepLeadOwned } from '@/db/repositories/lead-ownership';
import { notMarkedNotApplicable } from '@/db/repositories/compliance-na';
import { isAdminOrManager } from '@/lib/auth';
import { mirrorUploadToSharepoint } from '@/lib/sharepoint/mirror-upload';

/**
 * CLIENT COMPLIANCES REPOSITORY — the client portal's calendar / filings read,
 * proof files (rule 15), the per-filing detail facts and "Remind me".
 *
 * >>> ACCESS CONTROL (Path A, mirrors the compliance_* RLS rows in README) <<<
 *  - READ (filings, details, proofs, signed proof URLs): every role, limited to
 *    `listScopedEngagementIds(ctx)` — admin/super firm-wide, manager owned /
 *    co-managed, lead assigned, client OWN engagement only. A filing id outside
 *    that list reads as "not found" (no existence leak across tenants).
 *  - WRITE proofs / details: staff only (super_admin, admin, manager, intern)
 *    and only inside the same scope ("write via assigned engagement"). Clients
 *    are read-only on the register, exactly as compliance_instances RLS.
 *  - CLIENT PROOF (G-03): `addClientFilingProof` lets a client ADD a file to a
 *    filing of their own engagement (same scope check). The row is never the
 *    primary proof, it is shown as uploaded by the client, and it never changes
 *    the filing's status: staff still decide whether it is filed. The lead is
 *    told through the notifications repository.
 *  - REMINDERS: any role inside scope, and only ever the caller's own row
 *    (`user_id = ctx.userId`). Nobody can read or change another user's reminder.
 *  - Filing windows stay manager-only (POST /api/filings/[id]/window) — the
 *    portal timeline is read-only for clients.
 */

class ComplianceNotFoundError extends Error {
  constructor() {
    super('Filing not found');
  }
}
class ComplianceForbiddenError extends Error {
  constructor(msg = 'Only SBC staff can change filings') {
    super(msg);
  }
}

const STAFF = new Set(['super_admin', 'admin', 'manager', 'intern']);

const owner = alias(profiles, 'owner_profile');
const filer = alias(profiles, 'filer_profile');

export interface PortalFilingsQuery {
  fyStartYear?: number;
  /** Only these instance ids (single-filing reads: .ics, detail). */
  ids?: string[];
  /**
   * Staff viewing one client's page: only this engagement, if the caller may access it. A
   * client always reads its own engagement, so the value is ignored for a client.
   */
  engagementId?: string;
}

/** The engagements a register read covers: the caller's scope, or the one engagement staff named. */
async function filingsScope(ctx: AuthContext, engagementId?: string): Promise<string[]> {
  if (!engagementId || ctx.role === 'client') return listScopedEngagementIds(ctx);
  const access = await assertEngagementAccess(ctx, engagementId);
  return access.ok ? [access.dbId] : [];
}

export async function getPortalFilings(ctx: AuthContext, query: PortalFilingsQuery = {}): Promise<PortalFiling[]> {
  const scope = await filingsScope(ctx, query.engagementId);
  if (scope.length === 0) return [];
  const conditions = [inArray(complianceInstances.engagementId, scope)];
  if (query.fyStartYear !== undefined) {
    const months = fyMonths(query.fyStartYear);
    conditions.push(gte(complianceInstances.dueDate, `${months[0]}-01`));
    conditions.push(lte(complianceInstances.dueDate, `${months[11]}-31`));
  }
  if (query.ids) {
    if (query.ids.length === 0) return [];
    conditions.push(inArray(complianceInstances.id, query.ids));
  }

  const all = await db
    .select({
      id: complianceInstances.id,
      engagementId: complianceInstances.engagementId,
      dueDate: complianceInstances.dueDate,
      filedOn: complianceInstances.filedOn,
      periodStart: complianceInstances.periodStart,
      periodEnd: complianceInstances.periodEnd,
      periodLabel: complianceInstances.periodLabel,
      fyLabel: complianceInstances.fyLabel,
      branchKey: complianceInstances.branchKey,
      status: complianceInstances.status,
      windowFrom: complianceInstances.windowFrom,
      windowTo: complianceInstances.windowTo,
      evidenceUrl: complianceInstances.evidenceUrl,
      companyName: engagements.companyName,
      managerId: engagements.managerId,
      adminId: engagements.adminId,
      complianceArea: complianceObligations.complianceArea,
      particular: complianceObligations.particular,
      authority: complianceObligations.authority,
      frequency: complianceObligations.frequency,
      penaltyRisk: complianceObligations.penaltyRisk,
      ownerId: complianceInstances.ownerId,
      ownerName: owner.name,
      ack: complianceInstanceDetails.acknowledgementNo,
      amountPaid: complianceInstanceDetails.amountPaid,
      filedByName: filer.name,
      dataReceivedOn: complianceInstanceDetails.dataReceivedOn,
      preparingSince: complianceInstanceDetails.preparingSince,
      draftDueOn: complianceInstanceDetails.draftDueOn,
      approvalDueOn: complianceInstanceDetails.approvalDueOn,
      approvedOn: complianceInstanceDetails.approvedOn,
    })
    .from(complianceInstances)
    .innerJoin(engagements, eq(engagements.id, complianceInstances.engagementId))
    .innerJoin(complianceObligations, eq(complianceObligations.id, complianceInstances.obligationId))
    .leftJoin(owner, eq(owner.id, complianceInstances.ownerId))
    .leftJoin(complianceInstanceDetails, eq(complianceInstanceDetails.instanceId, complianceInstances.id))
    .leftJoin(filer, eq(filer.id, complianceInstanceDetails.filedBy))
    .where(and(...conditions, notMarkedNotApplicable))
    .orderBy(asc(complianceInstances.dueDate));
  // A lead keeps only the periods assigned to them or shared by the engagement's leads.
  const rows = await keepLeadOwned(ctx, all, (r) => ({ engagementDbId: r.engagementId, ownerProfileId: r.ownerId }));

  const ids = rows.map((r) => r.id);
  const proofCounts = new Map<string, number>();
  const reminders = new Map<string, string>();
  if (ids.length) {
    const pc = await db
      .select({ instanceId: complianceInstanceProofs.instanceId, n: count() })
      .from(complianceInstanceProofs)
      .where(inArray(complianceInstanceProofs.instanceId, ids))
      .groupBy(complianceInstanceProofs.instanceId);
    for (const p of pc) proofCounts.set(p.instanceId, Number(p.n));
    const rm = await db
      .select({ instanceId: complianceReminders.instanceId, remindOn: complianceReminders.remindOn })
      .from(complianceReminders)
      .where(and(eq(complianceReminders.userId, ctx.userId), inArray(complianceReminders.instanceId, ids)));
    for (const r of rm) reminders.set(r.instanceId, r.remindOn);
  }
  const awaiting = ctx.role === 'client' ? new Set<string>() : await awaitingReviewBy(ctx, rows);
  const branchNames = await branchNamesFor(rows);

  return rows.map((r) => {
    const name = displayName(r.particular);
    return {
      id: r.id,
      engagementId: appEngagementId(r.engagementId),
      companyName: r.companyName,
      particular: r.particular,
      name,
      area: areaOf(r.authority, r.complianceArea),
      authority: r.authority,
      authorityName: authorityName(r.authority),
      frequency: r.frequency,
      freqLabel: freqLabel(r.frequency),
      dueDate: r.dueDate,
      filedOn: r.filedOn ?? null,
      period: displayPeriod(r.periodStart, r.periodEnd, r.periodLabel, r.fyLabel, r.particular, r.dueDate),
      periodLong: periodLong(r.periodStart, r.periodEnd),
      fyLabel: r.fyLabel ?? null,
      rawStatus: r.status,
      windowFrom: r.windowFrom ?? null,
      windowTo: r.windowTo ?? null,
      penaltyRisk: r.penaltyRisk,
      ownerName: r.ownerName ?? null,
      acknowledgementNo: r.ack ?? null,
      amountPaid: r.amountPaid ?? null,
      filedByName: r.filedByName ?? null,
      dataReceivedOn: r.dataReceivedOn ?? null,
      preparingSince: r.preparingSince ?? null,
      draftDueOn: r.draftDueOn ?? null,
      approvalDueOn: r.approvalDueOn ?? null,
      approvedOn: r.approvedOn ?? null,
      proofCount: (proofCounts.get(r.id) ?? 0) + (r.evidenceUrl?.trim() ? 1 : 0),
      reminderOn: reminders.get(r.id) ?? null,
      ...(awaiting.has(r.id) ? { awaitingMyReview: true } : {}),
      ...(r.branchKey ? { branchKey: r.branchKey, place: placeLabel(r.branchKey, branchNames) } : {}),
    } satisfies PortalFiling;
  });
}

/** The names of the branches these rows' own copies belong to, by branch id. */
async function branchNamesFor(rows: Array<{ engagementId: string; branchKey: string | null }>): Promise<Map<string, string>> {
  const engagementIds = [...new Set(rows.filter((r) => r.branchKey?.startsWith('br:')).map((r) => r.engagementId))];
  if (engagementIds.length === 0) return new Map();
  const names = await db
    .select({ id: engagementBranches.id, name: engagementBranches.name })
    .from(engagementBranches)
    .where(inArray(engagementBranches.engagementId, engagementIds));
  return new Map(names.map((n) => [n.id, n.name]));
}

/**
 * The filings submitted for review that wait on this staff member (owner request, 14 Dec 2026):
 * the named reviewer, else the engagement's manager or admin, and any admin or manager, but never
 * the person who submitted it (the same rule as `updateStatutory`).
 */
async function awaitingReviewBy(
  ctx: AuthContext,
  rows: Array<{ id: string; filedOn: string | null; managerId: string | null; adminId: string | null }>,
): Promise<Set<string>> {
  const open = rows.filter((r) => !r.filedOn);
  if (!open.length) return new Set();
  const wf = await db
    .select({ instanceId: complianceInstanceWorkflow.instanceId, reviewerId: complianceInstanceWorkflow.reviewerId, submittedBy: complianceInstanceWorkflow.submittedBy })
    .from(complianceInstanceWorkflow)
    .where(and(inArray(complianceInstanceWorkflow.instanceId, open.map((r) => r.id)), eq(complianceInstanceWorkflow.stage, 'review')));
  const byId = new Map(open.map((r) => [r.id, r]));
  const manages = isAdminOrManager(ctx.role);
  const out = new Set<string>();
  for (const w of wf) {
    if (w.submittedBy === ctx.userId) continue;
    const row = byId.get(w.instanceId);
    const reviewer = w.reviewerId ?? row?.managerId ?? row?.adminId ?? null;
    if (manages || reviewer === ctx.userId) out.add(w.instanceId);
  }
  return out;
}

/** The instance (with its engagement) if — and only if — it is inside the caller's scope. */
async function scopedInstance(ctx: AuthContext, instanceId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(instanceId)) throw new ComplianceNotFoundError();
  const scope = await listScopedEngagementIds(ctx);
  if (scope.length === 0) throw new ComplianceNotFoundError();
  const [row] = await db
    .select({
      id: complianceInstances.id,
      engagementId: complianceInstances.engagementId,
      dueDate: complianceInstances.dueDate,
      filedOn: complianceInstances.filedOn,
      evidenceUrl: complianceInstances.evidenceUrl,
    })
    .from(complianceInstances)
    .where(and(eq(complianceInstances.id, instanceId), inArray(complianceInstances.engagementId, scope)))
    .limit(1);
  if (!row) throw new ComplianceNotFoundError();
  return row;
}

/* ------------------------------------------------------------------ proofs */

export interface FilingProof {
  id: string;
  fileName: string;
  mime: string | null;
  sizeBytes: number | null;
  kind: string;
  isPrimary: boolean;
  uploadedAt: string;
  uploadedBy: string | null;
  /** True when the client uploaded it (G-03); staff review it before it counts. */
  byClient?: boolean;
  /** Legacy `compliance_instances.evidence_url` entry (external link or storage path). */
  legacy?: boolean;
  /** Where the proof sits in SharePoint: the file it was copied from, or the copy saved there. */
  sharepointWebUrl?: string | null;
}

const LEGACY_PROOF_ID = 'evidence';

/** The proofs of one filing a reader may see. A client never sees a working (approval chain, 16 Dec 2026). */
function proofsVisibleTo(ctx: AuthContext, instanceId: string) {
  const own = eq(complianceInstanceProofs.instanceId, instanceId);
  return ctx.role === 'client' ? and(own, ne(complianceInstanceProofs.kind, 'working')) : own;
}

export async function listFilingProofs(ctx: AuthContext, instanceId: string): Promise<FilingProof[]> {
  const inst = await scopedInstance(ctx, instanceId);
  const rows = await db
    .select({
      id: complianceInstanceProofs.id,
      fileName: complianceInstanceProofs.fileName,
      mime: complianceInstanceProofs.mime,
      sizeBytes: complianceInstanceProofs.sizeBytes,
      kind: complianceInstanceProofs.kind,
      isPrimary: complianceInstanceProofs.isPrimary,
      uploadedAt: complianceInstanceProofs.uploadedAt,
      uploadedBy: profiles.name,
      uploaderRole: profiles.role,
      sharepointWebUrl: complianceInstanceProofs.sharepointWebUrl,
    })
    .from(complianceInstanceProofs)
    .leftJoin(profiles, eq(profiles.id, complianceInstanceProofs.uploadedBy))
    .where(proofsVisibleTo(ctx, inst.id))
    .orderBy(asc(complianceInstanceProofs.uploadedAt));
  const out: FilingProof[] = rows
    .map((r) => ({
      id: r.id,
      fileName: r.fileName,
      mime: r.mime ?? null,
      sizeBytes: r.sizeBytes ?? null,
      kind: r.kind,
      isPrimary: r.isPrimary,
      uploadedAt: r.uploadedAt.toISOString(),
      uploadedBy: r.uploadedBy ?? null,
      byClient: r.uploaderRole === 'client',
      // The firm's own SharePoint address is for staff; a client gets the file through the app.
      sharepointWebUrl: ctx.role === 'client' ? null : (r.sharepointWebUrl ?? null),
    }))
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
  if (inst.evidenceUrl?.trim()) {
    const path = inst.evidenceUrl.trim();
    out.push({
      id: LEGACY_PROOF_ID,
      fileName: decodeURIComponent(path.split('?')[0]!.split('/').pop() || 'Proof'),
      mime: /\.pdf$/i.test(path) ? 'application/pdf' : null,
      sizeBytes: null,
      kind: 'acknowledgement',
      isPrimary: out.length === 0,
      uploadedAt: inst.filedOn ? `${inst.filedOn}T00:00:00.000Z` : new Date().toISOString(),
      uploadedBy: null,
      legacy: true,
    });
  }
  return out;
}

/** What a staff upload needs to be saved into SharePoint as well: the project and the filing's name. */
export async function filingProofSharepointTarget(ctx: AuthContext, instanceId: string): Promise<{ engagementId: string; filingName: string }> {
  if (!STAFF.has(ctx.role)) throw new ComplianceForbiddenError();
  const inst = await scopedInstance(ctx, instanceId);
  const [about] = await db
    .select({ particular: complianceObligations.particular, periodLabel: complianceInstances.periodLabel })
    .from(complianceInstances)
    .innerJoin(complianceObligations, eq(complianceObligations.id, complianceInstances.obligationId))
    .where(eq(complianceInstances.id, inst.id))
    .limit(1);
  return { engagementId: inst.engagementId, filingName: about ? titleWithPeriod(displayName(about.particular), about.periodLabel) : 'Filing' };
}

/**
 * Queues the SharePoint upload mirror for one proof (upload mirror, Dec 2026): a client's proof
 * always, and a staff proof when the staff copy (`saveProofToSharepoint`) did not save it. A proof
 * that already has a SharePoint item (it came from SharePoint, or the staff copy saved it) is never
 * queued, so nothing is copied twice or copied back. It lands in the same `Compliance proofs/<filing>`
 * folder the staff copy uses. Never throws.
 */
export async function mirrorFilingProof(ctx: AuthContext, instanceId: string, proofId: string): Promise<void> {
  try {
    const inst = await scopedInstance(ctx, instanceId);
    const [proof] = await db
      .select({
        storagePath: complianceInstanceProofs.storagePath,
        fileName: complianceInstanceProofs.fileName,
        mime: complianceInstanceProofs.mime,
        sizeBytes: complianceInstanceProofs.sizeBytes,
        sharepointItemId: complianceInstanceProofs.sharepointItemId,
      })
      .from(complianceInstanceProofs)
      .where(and(eq(complianceInstanceProofs.id, proofId), eq(complianceInstanceProofs.instanceId, inst.id)))
      .limit(1);
    if (!proof || proof.sharepointItemId) return;
    const [about] = await db
      .select({ particular: complianceObligations.particular, periodLabel: complianceInstances.periodLabel, dueDate: complianceInstances.dueDate })
      .from(complianceInstances)
      .innerJoin(complianceObligations, eq(complianceObligations.id, complianceInstances.obligationId))
      .where(eq(complianceInstances.id, inst.id))
      .limit(1);
    await mirrorUploadToSharepoint(ctx, {
      engagementId: inst.engagementId,
      area: 'filing_proof',
      s3Key: bucketKey('engagement-documents', proof.storagePath),
      fileName: proof.fileName,
      contentType: proof.mime,
      sizeBytes: proof.sizeBytes,
      label: about ? titleWithPeriod(displayName(about.particular), about.periodLabel) : 'Filing',
      periodDate: about?.dueDate ?? null,
    });
  } catch (error) {
    console.error('[sharepoint-mirror] proof not queued', error instanceof Error ? error.message.slice(0, 200) : error);
  }
}

/**
 * Records where a staff upload was saved in SharePoint, on the proof row itself, so the proof shows
 * an "Open in SharePoint" link and the evidence crawl never copies the same file back as a second
 * proof. Only a proof of a filing in the caller's scope, and only one with no SharePoint item yet.
 */
export async function recordProofSharepointCopy(
  ctx: AuthContext,
  instanceId: string,
  proofId: string,
  copy: { driveId: string; itemId: string; webUrl: string | null },
): Promise<void> {
  if (!STAFF.has(ctx.role)) throw new ComplianceForbiddenError();
  const inst = await scopedInstance(ctx, instanceId);
  await db
    .update(complianceInstanceProofs)
    .set({ sharepointDriveId: copy.driveId, sharepointItemId: copy.itemId, sharepointWebUrl: copy.webUrl })
    .where(and(eq(complianceInstanceProofs.id, proofId), eq(complianceInstanceProofs.instanceId, inst.id), isNull(complianceInstanceProofs.sharepointItemId)));
  void recordFilingEvent(ctx, { instanceId: inst.id, side: 'sbc', label: 'Proof saved to SharePoint' });
}

/** Short-lived URL for one proof (preview / download). */
export async function getFilingProofUrl(
  ctx: AuthContext,
  instanceId: string,
  proofId: string,
  download = false,
): Promise<{ url: string; fileName: string }> {
  const inst = await scopedInstance(ctx, instanceId);
  // A download is served as an attachment by storage, so following the link never leaves the page.
  const as = (fileName: string) => ({ disposition: download ? ('attachment' as const) : ('inline' as const), fileName });
  if (proofId === LEGACY_PROOF_ID) {
    const path = inst.evidenceUrl?.trim();
    if (!path) throw new ComplianceNotFoundError();
    const fileName = decodeURIComponent(path.split('?')[0]!.split('/').pop() || 'Proof');
    if (/^https?:\/\//i.test(path)) return { url: path, fileName };
    return { url: await signedDownloadUrl(bucketKey('engagement-documents', path), 300, as(fileName)), fileName };
  }
  const [p] = await db
    .select({ storagePath: complianceInstanceProofs.storagePath, fileName: complianceInstanceProofs.fileName })
    .from(complianceInstanceProofs)
    .where(and(eq(complianceInstanceProofs.id, proofId), proofsVisibleTo(ctx, inst.id)))
    .limit(1);
  if (!p) throw new ComplianceNotFoundError();
  return { url: await signedDownloadUrl(bucketKey('engagement-documents', p.storagePath), 300, as(p.fileName)), fileName: p.fileName };
}

/** One stored proof file of a filing, for the ZIP of all proofs. Server only. */
export interface FilingProofFile {
  fileName: string;
  storageKey: string;
  sizeBytes: number | null;
  uploadedAt: string;
}

/**
 * The stored proof files of one filing the caller may read (the same scope as
 * `listFilingProofs`: a client reaches only its own engagements, staff their scope), with the
 * client's name for the archive and its engagement id for the audit. An external legacy link is left out: it is not in storage.
 */
export async function listFilingProofFiles(
  ctx: AuthContext,
  instanceId: string,
): Promise<{ engagementId: string; companyName: string | null; files: FilingProofFile[] }> {
  const inst = await scopedInstance(ctx, instanceId);
  const rows = await db
    .select({
      fileName: complianceInstanceProofs.fileName,
      storagePath: complianceInstanceProofs.storagePath,
      sizeBytes: complianceInstanceProofs.sizeBytes,
      uploadedAt: complianceInstanceProofs.uploadedAt,
    })
    .from(complianceInstanceProofs)
    .where(proofsVisibleTo(ctx, inst.id))
    .orderBy(asc(complianceInstanceProofs.uploadedAt));
  const [eng] = await db.select({ companyName: engagements.companyName }).from(engagements).where(eq(engagements.id, inst.engagementId)).limit(1);
  const files: FilingProofFile[] = rows.map((r) => ({
    fileName: r.fileName,
    storageKey: bucketKey('engagement-documents', r.storagePath),
    sizeBytes: r.sizeBytes ?? null,
    uploadedAt: r.uploadedAt.toISOString(),
  }));
  const legacy = inst.evidenceUrl?.trim();
  if (legacy && !/^https?:\/\//i.test(legacy)) {
    files.push({
      fileName: decodeURIComponent(legacy.split('?')[0]!.split('/').pop() || 'Proof'),
      storageKey: bucketKey('engagement-documents', legacy),
      sizeBytes: null,
      uploadedAt: inst.filedOn ? `${inst.filedOn}T00:00:00.000Z` : new Date().toISOString(),
    });
  }
  return { engagementId: appEngagementId(inst.engagementId), companyName: eng?.companyName ?? null, files };
}

const MAX_PROOF_BYTES = 15 * 1024 * 1024;
// `return` and `working` came with the approval chain (16 Dec 2026). A client never sees a working.
const PROOF_KINDS = new Set(['acknowledgement', 'challan', 'return', 'working', 'certificate', 'other']);

/**
 * Where a copied proof came from, when a person did not upload it from their computer: the
 * onboarding evidence step copies a client's SharePoint file (client onboarding M4), and keeps the
 * file's drive and item ids, its address and its content tag beside the copy.
 */
export interface FilingProofOrigin {
  source: 'sharepoint' | 'gstzen';
  sharepointDriveId?: string | null;
  sharepointItemId?: string | null;
  sharepointWebUrl?: string | null;
  sourceCTag?: string | null;
}

/** A proof just added, or the one already there when the same SharePoint file was copied before. */
export type AddedFilingProof = FilingProof & { existing?: boolean };

async function sharepointProofOf(instanceId: string, itemId: string) {
  const [row] = await db
    .select({
      id: complianceInstanceProofs.id,
      fileName: complianceInstanceProofs.fileName,
      mime: complianceInstanceProofs.mime,
      sizeBytes: complianceInstanceProofs.sizeBytes,
      kind: complianceInstanceProofs.kind,
      isPrimary: complianceInstanceProofs.isPrimary,
      uploadedAt: complianceInstanceProofs.uploadedAt,
      uploadedBy: profiles.name,
    })
    .from(complianceInstanceProofs)
    .leftJoin(profiles, eq(profiles.id, complianceInstanceProofs.uploadedBy))
    .where(and(eq(complianceInstanceProofs.instanceId, instanceId), eq(complianceInstanceProofs.sharepointItemId, itemId)))
    .limit(1);
  if (!row) return null;
  return {
    id: row.id,
    fileName: row.fileName,
    mime: row.mime ?? null,
    sizeBytes: row.sizeBytes ?? null,
    kind: row.kind,
    isPrimary: row.isPrimary,
    uploadedAt: row.uploadedAt.toISOString(),
    uploadedBy: row.uploadedBy ?? null,
    existing: true,
  } satisfies AddedFilingProof;
}

/**
 * Staff add a proof file to a filing. With an `origin`, the file is a copy of a SharePoint file
 * (or a GSTZen download) and the source is recorded beside it. One SharePoint file is copied to
 * one filing once: when that file is already attached, the existing proof comes back with
 * `existing: true` and nothing is uploaded, so a second run of the evidence step is safe.
 */
export async function addFilingProof(
  ctx: AuthContext,
  instanceId: string,
  file: { name: string; type: string; bytes: Uint8Array },
  kind = 'acknowledgement',
  origin?: FilingProofOrigin,
): Promise<AddedFilingProof> {
  if (!STAFF.has(ctx.role)) throw new ComplianceForbiddenError();
  const inst = await scopedInstance(ctx, instanceId);
  const sharepointItemId = origin?.sharepointItemId?.trim() || null;
  if (sharepointItemId) {
    const already = await sharepointProofOf(inst.id, sharepointItemId);
    if (already) return already;
  }
  if (file.bytes.byteLength === 0 || file.bytes.byteLength > MAX_PROOF_BYTES) throw new Error('File must be 1 byte – 15 MB');
  const safe = file.name.replace(/[^\w.\- ()]+/g, '_').slice(0, 120) || 'proof';
  const storagePath = `${inst.engagementId}/compliance-proofs/${inst.id}/${Date.now()}-${safe}`;
  await putObject(bucketKey('engagement-documents', storagePath), file.bytes, file.type || undefined);
  const [{ n }] = (await db
    .select({ n: count() })
    .from(complianceInstanceProofs)
    .where(eq(complianceInstanceProofs.instanceId, inst.id))) as [{ n: number }];
  const [row] = await db
    .insert(complianceInstanceProofs)
    .values({
      instanceId: inst.id,
      engagementId: inst.engagementId,
      storagePath,
      fileName: safe,
      mime: file.type || null,
      sizeBytes: file.bytes.byteLength,
      kind: PROOF_KINDS.has(kind) ? kind : 'other',
      isPrimary: Number(n) === 0,
      uploadedBy: ctx.userId,
      ...(origin
        ? {
            source: origin.source,
            sharepointDriveId: origin.sharepointDriveId?.trim() || null,
            sharepointItemId,
            sharepointWebUrl: origin.sharepointWebUrl?.trim() || null,
            sourceCTag: origin.sourceCTag?.trim() || null,
          }
        : {}),
    })
    // Two runs copying the same SharePoint file at once meet on the (instance, item) index.
    .onConflictDoNothing()
    .returning();
  if (!row) {
    await deleteObject(bucketKey('engagement-documents', storagePath)).catch(() => undefined);
    const already = sharepointItemId ? await sharepointProofOf(inst.id, sharepointItemId) : null;
    if (already) return already;
    throw new Error('Could not save the file');
  }
  void recordFilingEvent(ctx, { instanceId: inst.id, side: 'sbc', label: origin?.source === 'sharepoint' ? 'Proof copied from SharePoint' : 'Proof uploaded' });
  return {
    id: row.id,
    fileName: row.fileName,
    mime: row.mime,
    sizeBytes: row.sizeBytes,
    kind: row.kind,
    isPrimary: row.isPrimary,
    uploadedAt: row.uploadedAt.toISOString(),
    uploadedBy: ctx.name,
  };
}

const CLIENT_PROOF_KINDS = new Set(['acknowledgement', 'challan', 'other']);

/**
 * G-03: the client adds a proof file (a challan they paid, an acknowledgement
 * they hold) to one filing of their OWN engagement. The scope check is the same
 * `scopedInstance` read every other proof call uses, so a filing of another
 * company reads as not found. The row is never primary, the filing's status and
 * filed date are not touched, and the engagement's lead gets a bell
 * notification so staff can check it.
 */
export async function addClientFilingProof(
  ctx: AuthContext,
  instanceId: string,
  file: { name: string; type: string; bytes: Uint8Array },
  kind = 'other',
): Promise<FilingProof> {
  if (ctx.role !== 'client') throw new ComplianceForbiddenError('Only the client adds proof here');
  const inst = await scopedInstance(ctx, instanceId);
  if (file.bytes.byteLength === 0 || file.bytes.byteLength > MAX_PROOF_BYTES) throw new Error('File must be 1 byte – 15 MB');
  const safe = file.name.replace(/[^\w.\- ()]+/g, '_').slice(0, 120) || 'proof';
  const storagePath = `${inst.engagementId}/compliance-proofs/${inst.id}/client-${Date.now()}-${safe}`;
  await putObject(bucketKey('engagement-documents', storagePath), file.bytes, file.type || undefined);
  const [row] = await db
    .insert(complianceInstanceProofs)
    .values({
      instanceId: inst.id,
      engagementId: inst.engagementId,
      storagePath,
      fileName: safe,
      mime: file.type || null,
      sizeBytes: file.bytes.byteLength,
      kind: CLIENT_PROOF_KINDS.has(kind) ? kind : 'other',
      isPrimary: false,
      uploadedBy: ctx.userId,
    })
    .returning();
  if (!row) throw new Error('Could not save the file');

  const [about] = await db
    .select({
      companyName: engagements.companyName,
      internId: engagements.internId,
      particular: complianceObligations.particular,
      periodLabel: complianceInstances.periodLabel,
    })
    .from(complianceInstances)
    .innerJoin(engagements, eq(engagements.id, complianceInstances.engagementId))
    .innerJoin(complianceObligations, eq(complianceObligations.id, complianceInstances.obligationId))
    .where(eq(complianceInstances.id, inst.id))
    .limit(1);
  const filingName = about
    ? titleWithPeriod(displayName(about.particular), about.periodLabel)
    : 'a filing';

  await recordAuditEvent(ctx, {
    engagementId: inst.engagementId,
    action: 'client.compliance_proof_uploaded',
    summary: `Proof uploaded for ${filingName}`,
    metadata: { instanceId: inst.id, proofId: row.id, kind: row.kind },
  });
  void recordFilingEvent(ctx, { instanceId: inst.id, side: 'client', label: 'Proof sent' });

  const leadKey = about?.internId?.trim();
  if (leadKey) {
    try {
      const [lead] = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.internId, leadKey)).limit(1);
      if (lead) {
        await createNotificationsForUsers([
          {
            userId: lead.id,
            kind: 'request.uploaded',
            title: `${about!.companyName}: proof uploaded`,
            body: `${ctx.name || 'The client'} added ${safe} to ${filingName}. Check it before marking the filing.`,
            engagementId: inst.engagementId,
            companyName: about!.companyName,
            href: '/app/lead/compliances/filings',
          },
        ]);
      }
    } catch (error) {
      // The proof row is the record; a missed bell must not lose the upload.
      console.warn('[client-compliances] proof notification failed', error);
    }
  }

  return {
    id: row.id,
    fileName: row.fileName,
    mime: row.mime,
    sizeBytes: row.sizeBytes,
    kind: row.kind,
    isPrimary: false,
    uploadedAt: row.uploadedAt.toISOString(),
    uploadedBy: ctx.name,
    byClient: true,
  };
}

export async function removeFilingProof(ctx: AuthContext, instanceId: string, proofId: string): Promise<void> {
  if (!STAFF.has(ctx.role)) throw new ComplianceForbiddenError();
  const inst = await scopedInstance(ctx, instanceId);
  const [p] = await db
    .delete(complianceInstanceProofs)
    .where(and(eq(complianceInstanceProofs.id, proofId), eq(complianceInstanceProofs.instanceId, inst.id)))
    .returning({ storagePath: complianceInstanceProofs.storagePath });
  if (!p) throw new ComplianceNotFoundError();
  await deleteObject(bucketKey('engagement-documents', p.storagePath)).catch(() => undefined);
}

/* ----------------------------------------------------------------- details */

export interface FilingDetailsPatch {
  acknowledgementNo?: string | null;
  amountPaid?: string | null;
  filedBy?: string | null;
  dataReceivedOn?: string | null;
  preparingSince?: string | null;
  draftDueOn?: string | null;
  approvalDueOn?: string | null;
  approvedOn?: string | null;
}

/** Staff write of the side-table facts (ARN, tax paid, filed by, focus-track dates). */
export async function upsertFilingDetails(ctx: AuthContext, instanceId: string, patch: FilingDetailsPatch): Promise<void> {
  if (!STAFF.has(ctx.role)) throw new ComplianceForbiddenError();
  const inst = await scopedInstance(ctx, instanceId);
  const values = { ...patch, updatedBy: ctx.userId, updatedAt: new Date() };
  await db
    .insert(complianceInstanceDetails)
    .values({ instanceId: inst.id, ...values })
    .onConflictDoUpdate({ target: complianceInstanceDetails.instanceId, set: values });
}

/* --------------------------------------------------------------- reminders */

export type ReminderChannel = 'email' | 'whatsapp';

/**
 * The caller's own reminder: their own reminder days when they chose some (Settings), else
 * the earliest of the firm's default reminder days (Firm settings, G-02) that is still ahead,
 * else due − 3 days; today when the due date is closer.
 */
export async function setFilingReminder(
  ctx: AuthContext,
  instanceId: string,
  channels: ReminderChannel[] = ['email'],
): Promise<{ remindOn: string }> {
  const inst = await scopedInstance(ctx, instanceId);
  if (inst.filedOn) throw new Error('Already filed');
  const today = todayIso();
  // The caller's own reminder days (Settings, 7, 3 or 1) win over the firm default.
  const own = (await systemGetRemindDays([ctx.userId])).get(ctx.userId);
  const firmDays = own ? [own] : await systemGetReminderDays();
  const ahead = (firmDays ?? [3])
    .map((d) => addDays(inst.dueDate, -d))
    .filter((on) => daysBetween(today, on) > 0)
    .sort();
  const remindOn = ahead[0] ?? today;
  const ch = channels.filter((c) => c === 'email' || c === 'whatsapp');
  await db
    .insert(complianceReminders)
    .values({ instanceId: inst.id, userId: ctx.userId, remindOn, channels: ch.length ? ch : ['email'] })
    .onConflictDoUpdate({
      target: [complianceReminders.instanceId, complianceReminders.userId],
      set: { remindOn, channels: ch.length ? ch : ['email'], sentAt: null },
    });
  return { remindOn };
}

export async function clearFilingReminder(ctx: AuthContext, instanceId: string): Promise<void> {
  const inst = await scopedInstance(ctx, instanceId);
  await db
    .delete(complianceReminders)
    .where(and(eq(complianceReminders.instanceId, inst.id), eq(complianceReminders.userId, ctx.userId)));
}

/**
 * SYSTEM (Inngest only — no AuthContext): reminders whose day has come and
 * that were not sent yet, with what the email needs. Re-checks the filing is
 * still unfiled at send time.
 *
 * The day: a person who chose their own reminder days (notification_prefs.remind_days,
 * 7, 3 or 1) is reminded that many days before the due date; everyone else on the
 * stored remind_on, which came from the firm default (`reminderIsDue`).
 */
export async function systemListDueComplianceReminders(today: string) {
  const rows = await db
    .select({
      id: complianceReminders.id,
      remindOn: complianceReminders.remindOn,
      remindDays: notificationPrefs.remindDays,
      channels: complianceReminders.channels,
      email: profiles.email,
      name: profiles.name,
      dueDate: complianceInstances.dueDate,
      periodLabel: complianceInstances.periodLabel,
      particular: complianceObligations.particular,
      companyName: engagements.companyName,
    })
    .from(complianceReminders)
    .innerJoin(profiles, eq(profiles.id, complianceReminders.userId))
    .leftJoin(notificationPrefs, eq(notificationPrefs.profileId, complianceReminders.userId))
    .innerJoin(complianceInstances, eq(complianceInstances.id, complianceReminders.instanceId))
    .innerJoin(complianceObligations, eq(complianceObligations.id, complianceInstances.obligationId))
    .innerJoin(engagements, eq(engagements.id, complianceInstances.engagementId))
    .where(
      and(
        // The stored day has come, or the filing is close enough for a personal choice
        // (at most 7 days) to apply; `reminderIsDue` below decides which day counts.
        or(lte(complianceReminders.remindOn, today), lte(complianceInstances.dueDate, addDays(today, 7))),
        isNull(complianceReminders.sentAt),
        // removed people get no more reminders (security review L6)
        eq(profiles.status, 'active'),
        isNull(complianceInstances.filedOn),
        gte(complianceInstances.dueDate, addDays(today, -1)),
      ),
    );
  return rows.filter((r) =>
    reminderIsDue({ remindOn: String(r.remindOn ?? ''), dueDate: String(r.dueDate ?? ''), remindDays: r.remindDays }, today),
  );
}

export async function systemMarkComplianceReminderSent(id: string): Promise<void> {
  await db.update(complianceReminders).set({ sentAt: new Date() }).where(eq(complianceReminders.id, id));
}

/** "GSTR-3B · Sep 2026 is due Tue 20 Oct" — used by the reminder email. */
export function reminderLine(r: { particular: string; periodLabel: string | null; dueDate: string }): string {
  const period = r.periodLabel ? displayPeriod(null, null, r.periodLabel, null, r.particular, r.dueDate) : '';
  return `${displayName(r.particular)}${period && period !== '—' ? ` · ${period}` : ''} is due ${fmtDM(r.dueDate)}`;
}

/** HTTP status for an error thrown above (routes map it; unknown errors rethrow). */
export function complianceErrorStatus(e: unknown): number | null {
  if (e instanceof ComplianceNotFoundError) return 404;
  if (e instanceof ComplianceForbiddenError) return 403;
  if (e instanceof Error && /Already filed|File must be/.test(e.message)) return 400;
  return null;
}
