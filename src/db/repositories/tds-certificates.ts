import 'server-only';

import { after } from 'next/server';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { AuthContext } from '@/auth/guards';
import { db } from '@/db/client';
import {
  complianceInstanceProofs,
  complianceInstances,
  complianceObligations,
  engagements,
  profiles,
  tdsCertificateRecipients,
  tdsCertificateShares,
  type TdsRecipientKind,
  type TdsShareMode,
  type TdsShareStatus,
} from '@/db/schema';
import { listScopedEngagementIds } from '@/db/repositories/engagements';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { createNotificationsForUsers } from '@/db/repositories/notifications';
import { systemEngagementApproverIds } from '@/db/repositories/approval-flow';
import { systemSendMailAsResult } from '@/db/repositories/outlook-connections';
import { statutoryHref } from '@/db/repositories/compliance-tasks/shared';
import { isAdminOrManager, isStaffRole } from '@/lib/auth';
import { appEngagementId } from '@/lib/projects/legacy-engagement-ids';
import {
  HOLD_COPY,
  MAX_CERTIFICATE_BYTES,
  certificateEmail,
  certificateFormName,
  isTdsCertificateObligation,
  matchCertificate,
  normalizeEmail,
  normalizePan,
  type HoldReason,
  type MatchRecipient,
} from '@/lib/tds-certificates/match';
import { bucketKey, getObjectBuffer } from '@/storage/s3';

/**
 * TDS CERTIFICATES — sharing Form 16 and Form 16A certificates by email (owner, 14 Dec 2026).
 *
 * The certificates are the proof files of kind `certificate` on a Form 16 (`it-form-16`) or
 * Form 16A (`it-tds-cert-16a`) filing. Each is matched to a saved recipient by the PAN in its file
 * name (`src/lib/tds-certificates/match.ts`); a file that does not match is held with its reason.
 *
 * Two ways a certificate goes out, like the receivables emails (approve first, then send from the
 * approver's Outlook, every email logged):
 *   auto    A manager or admin opens the preview (every matched certificate of a recipient with
 *           Auto share on that has not gone yet) and presses Send all. The emails go from their
 *           Outlook.
 *   manual  Any staff member who reaches the project presses Share on one certificate. It waits
 *           (`awaiting`) and the project's managers get a bell. A manager or admin presses Approve
 *           (it goes from their Outlook) or Reject.
 * Sending runs after the response, one email at a time, with the certificate attached. The client
 * messages gate (`src/lib/notify/outbound-gate.ts`) still applies: while client emails are off, an
 * email to a client address fails with `client_messages_off` and nothing reaches the client.
 *
 * >>> ACCESS CONTROL <<<
 * The filing is reached only through `listScopedEngagementIds`, so admins reach every project,
 * managers their own and project leads the ones they lead. Clients, developers and partners are
 * refused.
 *   read the board, save or remove a recipient, ask for a manual share   staff (`isStaffRole`).
 *   preview and Send all, approve or reject a share                       admins and managers.
 */

export class TdsCertificateError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
  }
}

const notFound = () => new TdsCertificateError('not_found', 404);
const forbidden = () => new TdsCertificateError('forbidden', 403);

interface ScopedFiling {
  id: string;
  engagementId: string;
  obligationId: string;
  periodLabel: string | null;
  companyName: string;
  particular: string;
}

async function scopedFiling(ctx: AuthContext, instanceId: string): Promise<ScopedFiling> {
  if (!isStaffRole(ctx.role)) throw forbidden();
  if (!/^[0-9a-f-]{36}$/i.test(instanceId)) throw notFound();
  const scope = await listScopedEngagementIds(ctx);
  if (!scope.length) throw notFound();
  const [row] = await db
    .select({
      id: complianceInstances.id,
      engagementId: complianceInstances.engagementId,
      obligationId: complianceInstances.obligationId,
      periodLabel: complianceInstances.periodLabel,
      companyName: engagements.companyName,
      particular: complianceObligations.particular,
    })
    .from(complianceInstances)
    .innerJoin(engagements, eq(engagements.id, complianceInstances.engagementId))
    .innerJoin(complianceObligations, eq(complianceObligations.id, complianceInstances.obligationId))
    .where(and(eq(complianceInstances.id, instanceId), inArray(complianceInstances.engagementId, scope)))
    .limit(1);
  if (!row) throw notFound();
  if (!isTdsCertificateObligation(row.obligationId)) throw new TdsCertificateError('not_a_certificate_filing', 400);
  return { ...row, companyName: row.companyName ?? 'the company' };
}

function assertApprover(ctx: AuthContext) {
  if (!isAdminOrManager(ctx.role)) throw new TdsCertificateError('managers_only', 403);
}

/* ---- the board --------------------------------------------------------------------------------- */

export interface TdsRecipientDto {
  id: string;
  pan: string;
  name: string;
  email: string;
  kind: TdsRecipientKind;
  autoShare: boolean;
}

export interface TdsShareDto {
  id: string;
  proofId: string;
  recipientName: string;
  toEmail: string;
  mode: TdsShareMode;
  status: TdsShareStatus;
  requestedByName: string | null;
  requestedAt: string;
  decidedByName: string | null;
  decidedAt: string | null;
  sentAt: string | null;
  error: string | null;
}

export interface TdsCertificateDto {
  proofId: string;
  fileName: string;
  uploadedAt: string;
  pan: string | null;
  status: 'matched' | 'held';
  holdReason: HoldReason | null;
  holdText: string | null;
  recipient: TdsRecipientDto | null;
  /** True when a matched certificate is in the Send all list: Auto share on and not gone yet. */
  inSendAll: boolean;
  /** Every email of this certificate, newest first. */
  shares: TdsShareDto[];
}

export interface TdsCertificateBoard {
  instanceId: string;
  formName: string;
  companyName: string;
  periodLabel: string | null;
  mayApprove: boolean;
  recipients: TdsRecipientDto[];
  certificates: TdsCertificateDto[];
  counts: { matched: number; held: number; sendAll: number; awaiting: number; sent: number };
}

const toRecipientDto = (r: typeof tdsCertificateRecipients.$inferSelect): TdsRecipientDto => ({
  id: r.id,
  pan: r.pan,
  name: r.name,
  email: r.email,
  kind: r.kind,
  autoShare: r.autoShare,
});

async function recipientsOf(engagementId: string) {
  return db.select().from(tdsCertificateRecipients).where(eq(tdsCertificateRecipients.engagementId, engagementId)).orderBy(asc(tdsCertificateRecipients.name));
}

async function certificateProofs(instanceId: string) {
  return db
    .select({ id: complianceInstanceProofs.id, fileName: complianceInstanceProofs.fileName, uploadedAt: complianceInstanceProofs.uploadedAt })
    .from(complianceInstanceProofs)
    .where(and(eq(complianceInstanceProofs.instanceId, instanceId), eq(complianceInstanceProofs.kind, 'certificate')))
    .orderBy(asc(complianceInstanceProofs.fileName));
}

async function sharesOf(instanceId: string): Promise<TdsShareDto[]> {
  const rows = await db.select().from(tdsCertificateShares).where(eq(tdsCertificateShares.instanceId, instanceId)).orderBy(desc(tdsCertificateShares.requestedAt));
  const ids = [...new Set(rows.flatMap((r) => [r.requestedBy, r.decidedBy]).filter((v): v is string => Boolean(v)))];
  const people = ids.length ? await db.select({ id: profiles.id, name: profiles.name }).from(profiles).where(inArray(profiles.id, ids)) : [];
  const nameOf = (id: string | null) => (id ? (people.find((p) => p.id === id)?.name ?? null) : null);
  return rows.map((r) => ({
    id: r.id,
    proofId: r.proofId,
    recipientName: r.recipientName,
    toEmail: r.toEmail,
    mode: r.mode,
    status: r.status,
    requestedByName: nameOf(r.requestedBy),
    requestedAt: r.requestedAt.toISOString(),
    decidedByName: nameOf(r.decidedBy),
    decidedAt: r.decidedAt?.toISOString() ?? null,
    sentAt: r.sentAt?.toISOString() ?? null,
    error: r.error,
  }));
}

const LIVE: readonly TdsShareStatus[] = ['awaiting', 'sending', 'sent'];

/** A certificate already waiting, going or gone to this address. */
function hasLiveShare(shares: TdsShareDto[], proofId: string, email: string): boolean {
  return shares.some((s) => s.proofId === proofId && s.toEmail === email && LIVE.includes(s.status));
}

function buildBoard(filing: ScopedFiling, recipients: (typeof tdsCertificateRecipients.$inferSelect)[], proofs: Awaited<ReturnType<typeof certificateProofs>>, shares: TdsShareDto[], mayApprove: boolean): TdsCertificateBoard {
  const match: MatchRecipient[] = recipients.map((r) => ({ id: r.id, pan: r.pan, name: r.name, email: r.email, autoShare: r.autoShare }));
  const certificates: TdsCertificateDto[] = proofs.map((p) => {
    const m = matchCertificate(p.fileName, match);
    const rec = m.status === 'matched' ? recipients.find((r) => r.id === m.recipient.id)! : null;
    const mine = shares.filter((s) => s.proofId === p.id);
    const email = rec ? normalizeEmail(rec.email) : null;
    return {
      proofId: p.id,
      fileName: p.fileName,
      uploadedAt: p.uploadedAt.toISOString(),
      pan: m.pan,
      status: m.status,
      holdReason: m.status === 'held' ? m.reason : null,
      holdText: m.status === 'held' ? HOLD_COPY[m.reason] : null,
      recipient: rec ? toRecipientDto(rec) : null,
      inSendAll: Boolean(rec && rec.autoShare && email && !hasLiveShare(mine, p.id, email)),
      shares: mine,
    };
  });
  return {
    instanceId: filing.id,
    formName: certificateFormName(filing.obligationId),
    companyName: filing.companyName,
    periodLabel: filing.periodLabel,
    mayApprove,
    recipients: recipients.map(toRecipientDto),
    certificates,
    counts: {
      matched: certificates.filter((c) => c.status === 'matched').length,
      held: certificates.filter((c) => c.status === 'held').length,
      sendAll: certificates.filter((c) => c.inSendAll).length,
      awaiting: shares.filter((s) => s.status === 'awaiting').length,
      sent: shares.filter((s) => s.status === 'sent').length,
    },
  };
}

/** The certificates of one filing, each matched or held, with every email of each. */
export async function getTdsCertificateBoard(ctx: AuthContext, instanceId: string): Promise<TdsCertificateBoard> {
  const filing = await scopedFiling(ctx, instanceId);
  const [recipients, proofs, shares] = await Promise.all([recipientsOf(filing.engagementId), certificateProofs(filing.id), sharesOf(filing.id)]);
  return buildBoard(filing, recipients, proofs, shares, isAdminOrManager(ctx.role));
}

/* ---- recipients -------------------------------------------------------------------------------- */

export interface TdsRecipientInput {
  id?: string;
  pan: string;
  name: string;
  email: string;
  kind: TdsRecipientKind;
  autoShare: boolean;
}

/** Saves one recipient of the filing's project (a new PAN, or an edit of an existing row). */
export async function saveTdsRecipient(ctx: AuthContext, instanceId: string, input: TdsRecipientInput): Promise<TdsRecipientDto> {
  const filing = await scopedFiling(ctx, instanceId);
  const pan = normalizePan(input.pan);
  if (!pan) throw new TdsCertificateError('invalid_pan', 400);
  const email = normalizeEmail(input.email);
  if (!email) throw new TdsCertificateError('invalid_email', 400);
  const name = input.name.trim().slice(0, 200);
  if (!name) throw new TdsCertificateError('name_required', 400);
  const values = { pan, name, email, kind: input.kind, autoShare: input.autoShare, updatedBy: ctx.userId, updatedAt: new Date() };
  const clash = await db
    .select({ id: tdsCertificateRecipients.id })
    .from(tdsCertificateRecipients)
    .where(and(eq(tdsCertificateRecipients.engagementId, filing.engagementId), eq(tdsCertificateRecipients.pan, pan)))
    .limit(1);
  if (clash[0] && clash[0].id !== input.id) throw new TdsCertificateError('pan_exists', 409);
  let row: typeof tdsCertificateRecipients.$inferSelect | undefined;
  if (input.id) {
    [row] = await db
      .update(tdsCertificateRecipients)
      .set(values)
      .where(and(eq(tdsCertificateRecipients.id, input.id), eq(tdsCertificateRecipients.engagementId, filing.engagementId)))
      .returning();
    if (!row) throw notFound();
  } else {
    [row] = await db
      .insert(tdsCertificateRecipients)
      .values({ ...values, engagementId: filing.engagementId, createdBy: ctx.userId })
      .returning();
  }
  await recordAuditEvent(ctx, {
    engagementId: appEngagementId(filing.engagementId),
    action: 'tds_certificate.recipient_saved',
    summary: `TDS certificate recipient ${name} (${pan}) saved with ${email}`,
    metadata: { recipientId: row!.id, pan, email, autoShare: input.autoShare, kind: input.kind },
  });
  return toRecipientDto(row!);
}

export async function removeTdsRecipient(ctx: AuthContext, instanceId: string, recipientId: string): Promise<void> {
  const filing = await scopedFiling(ctx, instanceId);
  const [row] = await db
    .delete(tdsCertificateRecipients)
    .where(and(eq(tdsCertificateRecipients.id, recipientId), eq(tdsCertificateRecipients.engagementId, filing.engagementId)))
    .returning();
  if (!row) throw notFound();
  await recordAuditEvent(ctx, {
    engagementId: appEngagementId(filing.engagementId),
    action: 'tds_certificate.recipient_removed',
    summary: `TDS certificate recipient ${row.name} (${row.pan}) removed`,
    metadata: { recipientId: row.id, pan: row.pan },
  });
}

/* ---- manual share: ask, then a manager decides --------------------------------------------- */

/**
 * Staff ask to share one certificate. The recipient is the one its PAN matches; a held certificate
 * may name a saved recipient instead (`recipientId`), never a typed address. It waits for a manager.
 */
export async function requestTdsShare(ctx: AuthContext, instanceId: string, input: { proofId: string; recipientId?: string | null; note?: string | null }): Promise<TdsShareDto> {
  const filing = await scopedFiling(ctx, instanceId);
  const [recipients, proofs] = await Promise.all([recipientsOf(filing.engagementId), certificateProofs(filing.id)]);
  const proof = proofs.find((p) => p.id === input.proofId);
  if (!proof) throw notFound();
  let rec: (typeof recipients)[number] | undefined;
  if (input.recipientId) rec = recipients.find((r) => r.id === input.recipientId);
  else {
    const m = matchCertificate(proof.fileName, recipients);
    if (m.status === 'held') throw new TdsCertificateError(`held_${m.reason}`, 400);
    rec = recipients.find((r) => r.id === m.recipient.id);
  }
  if (!rec) throw new TdsCertificateError('no_recipient', 400);
  const email = normalizeEmail(rec.email);
  if (!email) throw new TdsCertificateError('held_bad_email', 400);
  const [row] = await db
    .insert(tdsCertificateShares)
    .values({
      engagementId: filing.engagementId,
      instanceId: filing.id,
      proofId: proof.id,
      recipientId: rec.id,
      recipientName: rec.name,
      toEmail: email,
      pan: rec.pan,
      mode: 'manual',
      status: 'awaiting',
      requestedBy: ctx.userId,
      note: input.note?.trim().slice(0, 500) || null,
    })
    .onConflictDoNothing()
    .returning();
  if (!row) throw new TdsCertificateError('already_shared', 409);
  await recordAuditEvent(ctx, {
    engagementId: appEngagementId(filing.engagementId),
    action: 'tds_certificate.share_requested',
    summary: `Asked to share ${proof.fileName} with ${rec.name} (${email})`,
    metadata: { shareId: row.id, proofId: proof.id, toEmail: email },
  });
  await bellApprovers(ctx, filing, `${filing.companyName}: ${certificateFormName(filing.obligationId)} waits for your approval`, `${ctx.name ?? 'A team member'} asked to email ${proof.fileName} to ${rec.name} (${email}). Approve or reject it on the filing.`);
  return (await sharesOf(filing.id)).find((s) => s.id === row.id)!;
}

async function bellApprovers(ctx: AuthContext, filing: ScopedFiling, title: string, body: string): Promise<void> {
  try {
    const ids = (await systemEngagementApproverIds(filing.engagementId)).filter((id) => id !== ctx.userId);
    if (!ids.length) return;
    const roles = await db.select({ id: profiles.id, role: profiles.role }).from(profiles).where(inArray(profiles.id, ids));
    await createNotificationsForUsers(
      roles.map((p) => ({
        userId: p.id,
        kind: 'compliance.task' as const,
        title,
        body,
        engagementId: appEngagementId(filing.engagementId),
        companyName: filing.companyName,
        href: statutoryHref(p.role, filing.obligationId, filing.id),
        actorId: ctx.userId,
        actorName: ctx.name ?? undefined,
      })),
    );
  } catch (e) {
    console.warn('[tds-certificates] approver bell failed', e instanceof Error ? e.message : e);
  }
}

/** A manager or admin approves (the email goes from their Outlook) or rejects a waiting share. */
export async function decideTdsShare(ctx: AuthContext, instanceId: string, shareId: string, decision: 'approve' | 'reject'): Promise<TdsShareDto> {
  const filing = await scopedFiling(ctx, instanceId);
  assertApprover(ctx);
  const [row] = await db
    .update(tdsCertificateShares)
    .set({ status: decision === 'approve' ? 'sending' : 'rejected', decidedBy: ctx.userId, decidedAt: new Date() })
    .where(and(eq(tdsCertificateShares.id, shareId), eq(tdsCertificateShares.instanceId, filing.id), eq(tdsCertificateShares.status, 'awaiting')))
    .returning();
  if (!row) throw new TdsCertificateError('not_waiting', 409);
  await recordAuditEvent(ctx, {
    engagementId: appEngagementId(filing.engagementId),
    action: decision === 'approve' ? 'tds_certificate.share_approved' : 'tds_certificate.share_rejected',
    summary: `${decision === 'approve' ? 'Approved' : 'Rejected'} the ${certificateFormName(filing.obligationId)} email to ${row.recipientName} (${row.toEmail})`,
    metadata: { shareId: row.id, proofId: row.proofId, toEmail: row.toEmail },
  });
  if (decision === 'approve') queueDelivery(ctx, [row.id]);
  return (await sharesOf(filing.id)).find((s) => s.id === row.id)!;
}

/* ---- auto: preview and Send all ----------------------------------------------------------------- */

export interface TdsSendAllResult {
  /** The certificates that go (preview) or were queued (send). */
  items: Array<{ proofId: string; fileName: string; recipientName: string; toEmail: string }>;
  held: number;
  dryRun: boolean;
}

/**
 * The Send all list: every matched certificate whose recipient has Auto share on and that has not
 * gone, is not going and is not waiting for that address. With `dryRun` it only lists them, so
 * the manager sees exactly who gets what before the first email goes.
 */
export async function sendAllTdsCertificates(ctx: AuthContext, instanceId: string, opts: { dryRun: boolean }): Promise<TdsSendAllResult> {
  const filing = await scopedFiling(ctx, instanceId);
  assertApprover(ctx);
  const [recipients, proofs, shares] = await Promise.all([recipientsOf(filing.engagementId), certificateProofs(filing.id), sharesOf(filing.id)]);
  const board = buildBoard(filing, recipients, proofs, shares, true);
  const list = board.certificates.filter((c) => c.inSendAll && c.recipient);
  const items = list.map((c) => ({ proofId: c.proofId, fileName: c.fileName, recipientName: c.recipient!.name, toEmail: normalizeEmail(c.recipient!.email)! }));
  if (opts.dryRun || !items.length) return { items, held: board.counts.held, dryRun: opts.dryRun };
  const queued: string[] = [];
  const now = new Date();
  for (const c of list) {
    const rec = c.recipient!;
    const [row] = await db
      .insert(tdsCertificateShares)
      .values({
        engagementId: filing.engagementId,
        instanceId: filing.id,
        proofId: c.proofId,
        recipientId: rec.id,
        recipientName: rec.name,
        toEmail: normalizeEmail(rec.email)!,
        pan: rec.pan,
        mode: 'auto',
        status: 'sending',
        requestedBy: ctx.userId,
        decidedBy: ctx.userId,
        decidedAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: tdsCertificateShares.id });
    if (row) queued.push(row.id);
  }
  await recordAuditEvent(ctx, {
    engagementId: appEngagementId(filing.engagementId),
    action: 'tds_certificate.send_all',
    summary: `Send all: ${queued.length} ${certificateFormName(filing.obligationId)} email(s) queued`,
    metadata: { instanceId: filing.id, shareIds: queued },
  });
  queueDelivery(ctx, queued);
  return { items: items.filter((_, i) => i < queued.length || queued.length === items.length), held: board.counts.held, dryRun: false };
}

/* ---- delivery ----------------------------------------------------------------------------------- */

/** Sends the queued emails after the response, one at a time. Outside a request it sends now. */
function queueDelivery(_ctx: AuthContext, shareIds: string[]): void {
  if (!shareIds.length) return;
  const run = async () => {
    for (const id of shareIds) await deliverTdsShare(id);
  };
  try {
    after(() => run());
  } catch {
    void run();
  }
}

/**
 * SYSTEM: sends one share that is `sending`, from the Outlook of the person who approved it, with
 * the certificate attached, and records `sent` or `failed` with the reason. Never throws.
 */
export async function deliverTdsShare(shareId: string): Promise<'sent' | 'failed'> {
  let code: string | null = null;
  try {
    const [s] = await db
      .select({
        share: tdsCertificateShares,
        storagePath: complianceInstanceProofs.storagePath,
        fileName: complianceInstanceProofs.fileName,
        mime: complianceInstanceProofs.mime,
        periodLabel: complianceInstances.periodLabel,
        obligationId: complianceInstances.obligationId,
        companyName: engagements.companyName,
      })
      .from(tdsCertificateShares)
      .innerJoin(complianceInstanceProofs, eq(complianceInstanceProofs.id, tdsCertificateShares.proofId))
      .innerJoin(complianceInstances, eq(complianceInstances.id, tdsCertificateShares.instanceId))
      .innerJoin(engagements, eq(engagements.id, tdsCertificateShares.engagementId))
      .where(eq(tdsCertificateShares.id, shareId))
      .limit(1);
    if (!s || s.share.status !== 'sending') return 'failed';
    const senderId = s.share.decidedBy;
    if (!senderId) code = 'outlook_not_connected';
    const bytes = code ? null : await getObjectBuffer(bucketKey('engagement-documents', s.storagePath));
    if (!code && !bytes) code = 'file_missing';
    if (!code && bytes && bytes.length > MAX_CERTIFICATE_BYTES) code = 'file_too_large';
    if (!code && bytes && senderId) {
      const [sender] = await db.select({ name: profiles.name }).from(profiles).where(eq(profiles.id, senderId)).limit(1);
      const mail = certificateEmail({
        formName: certificateFormName(s.obligationId),
        recipientName: s.share.recipientName,
        companyName: s.companyName ?? 'our company',
        periodLabel: s.periodLabel,
        senderName: sender?.name ?? 'The team',
      });
      const res = await systemSendMailAsResult(senderId, {
        to: [s.share.toEmail],
        ...mail,
        purpose: 'tds.certificate',
        attachments: [{ name: s.fileName, contentType: s.mime || 'application/pdf', contentBase64: bytes.toString('base64') }],
      });
      if (res.ok === false) code = res.code;
    }
    await db
      .update(tdsCertificateShares)
      .set(code ? { status: 'failed', error: code } : { status: 'sent', sentAt: new Date(), error: null })
      .where(and(eq(tdsCertificateShares.id, shareId), eq(tdsCertificateShares.status, 'sending')));
    return code ? 'failed' : 'sent';
  } catch (e) {
    console.error('[tds-certificates] send failed', e instanceof Error ? e.message.slice(0, 200) : e);
    await db
      .update(tdsCertificateShares)
      .set({ status: 'failed', error: 'send_failed' })
      .where(and(eq(tdsCertificateShares.id, shareId), eq(tdsCertificateShares.status, 'sending')))
      .catch(() => undefined);
    return 'failed';
  }
}
