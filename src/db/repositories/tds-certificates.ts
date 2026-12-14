import 'server-only';

import { after } from 'next/server';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { AuthContext } from '@/auth/guards';
import { db } from '@/db/client';
import {
  engagements,
  profiles,
  tdsCertificateFiles,
  tdsCertificateRecipients,
  tdsCertificateShares,
  tdsCertificateUploads,
  type TdsForm,
  type TdsRecipientKind,
  type TdsUploadSource,
} from '@/db/schema';
import { listScopedEngagementIds } from '@/db/repositories/engagements/read';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { createNotificationsForUsers } from '@/db/repositories/notifications';
import { systemEngagementApproverIds } from '@/db/repositories/approval-flow';
import { getGraphFileWriteAccess, systemSendMailAsResult } from '@/db/repositories/outlook-connections';
import { isAdminOrManager, isStaffRole } from '@/lib/auth';
import { sharepointWriteRequested } from '@/lib/outlook/oauth';
import { appEngagementId, engagementDbId } from '@/lib/projects/legacy-engagement-ids';
import { resolveProjectFolder, SharepointRefused, SHAREPOINT_COPY } from '@/lib/sharepoint/client-folder';
import { GraphError, graphDownload, graphListChildren, graphUploadFile, type DriveItem } from '@/lib/sharepoint/graph';
import {
  HOLD_COPY,
  MAX_CERTIFICATE_BYTES,
  certificateEmail,
  certificateFormName,
  matchCertificate,
  normalizeEmail,
  normalizeFy,
  normalizePan,
  normalizeQuarter,
  periodLabel,
  quarterInFileName,
  type CertificateForm,
  type MatchRecipient,
} from '@/lib/tds-certificates/match';
import { looksLikeZip, pdfsInZip, TdsZipError, type TdsZipPdf } from '@/lib/tds-certificates/zip';
import type {
  TdsBoardDto,
  TdsCertificateDto,
  TdsPeriod,
  TdsReadCardDto,
  TdsRecipientDto,
  TdsSharepointZipDto,
  TdsShareDto,
  TdsUploadDto,
} from '@/lib/tds-certificates/wire';
import { bucketKey, getObjectBuffer, putObject } from '@/storage/s3';

/**
 * TDS CERTIFICATES — sharing Form 16 and Form 16A certificates by email (owner, 14 Dec 2026;
 * docs/specs/tds-certificates/PLAN.md). A copy of the MIS upload pattern and the receivables email
 * approvals:
 *
 *   1. A person uploads the TRACES zip (with its password, used once and never kept) or pulls it
 *      from the client's SharePoint folder. Its PDFs are kept in S3 and the zip is "staged": a read
 *      card says how many match a recipient and what is held. Apply makes them the period's
 *      certificates; Discard drops them. An uploaded zip is also saved to the client's SharePoint
 *      folder when saving is switched on (SHAREPOINT_WRITE_ENABLED) and the person's Microsoft
 *      connection holds Files.ReadWrite.All.
 *   2. Each PDF is matched to a recipient ONLY by the PAN in its file name (or a PAN staff set by
 *      hand). A file that does not match is held with its reason and never sent.
 *   3. Nothing goes on its own (owner, 14 Dec 2026: "human approval like other emails in app").
 *      Share on one certificate, or "Ask approval for all ready", puts emails in Approvals
 *      (`awaiting`) and bells the project's managers. A manager or admin approves (sent from their
 *      own Outlook, the certificate attached) or rejects. Every email is in the Sent log.
 *   The client messages gate (`src/lib/notify/outbound-gate.ts`) still applies: while client emails
 *   are off, an email to an outside address fails with `client_messages_off`.
 *
 * >>> ACCESS CONTROL <<<
 * A project is reached only through `listScopedEngagementIds`: admins reach every project, managers
 * their own and project leads the ones they lead. Clients, developers and partners are refused.
 *   read, upload, pull, apply, discard, recipients, set a PAN, ask for approval   staff.
 *   approve, reject, retry                                                        admins and managers.
 */

export class TdsCertificateError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly detail?: string,
  ) {
    super(code);
  }
}

const notFound = () => new TdsCertificateError('not_found', 404);
const forbidden = () => new TdsCertificateError('forbidden', 403);

/** The largest zip taken, from an upload or from SharePoint. */
export const MAX_TDS_ZIP_BYTES = 50 * 1024 * 1024;
/** Where an uploaded zip is saved, under the client's SharePoint folder. */
export const SHAREPOINT_TDS_FOLDER = 'TDS certificates';

interface ScopedProject {
  id: string;
  companyName: string;
}

async function scopedProject(ctx: AuthContext, engagementId: string): Promise<ScopedProject> {
  if (!isStaffRole(ctx.role)) throw forbidden();
  const id = engagementDbId(engagementId);
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound();
  const scope = await listScopedEngagementIds(ctx);
  if (!scope.includes(id)) throw notFound();
  const [row] = await db.select({ id: engagements.id, companyName: engagements.companyName }).from(engagements).where(eq(engagements.id, id)).limit(1);
  if (!row) throw notFound();
  return { id: row.id, companyName: row.companyName ?? 'the company' };
}

function assertApprover(ctx: AuthContext) {
  if (!isAdminOrManager(ctx.role)) throw new TdsCertificateError('managers_only', 403);
}

export function parsePeriod(input: { form?: string | null; fy?: string | null; quarter?: string | null }): TdsPeriod {
  const form = input.form === '16' || input.form === '16A' ? input.form : null;
  if (!form) throw new TdsCertificateError('bad_form', 400);
  const fy = normalizeFy(input.fy);
  if (!fy) throw new TdsCertificateError('bad_fy', 400);
  const quarter = normalizeQuarter(form, input.quarter);
  if (quarter === null) throw new TdsCertificateError('bad_quarter', 400);
  return { form, fy, quarter };
}

/* ---- names and rows ---------------------------------------------------------------------------- */

async function namesOf(ids: Array<string | null | undefined>): Promise<Map<string, string>> {
  const list = [...new Set(ids.filter((v): v is string => Boolean(v)))];
  if (!list.length) return new Map();
  const rows = await db.select({ id: profiles.id, name: profiles.name }).from(profiles).where(inArray(profiles.id, list));
  return new Map(rows.map((r) => [r.id, r.name ?? '']));
}

const toRecipientDto = (r: typeof tdsCertificateRecipients.$inferSelect): TdsRecipientDto => ({
  id: r.id,
  pan: r.pan,
  name: r.name,
  email: r.email,
  kind: r.kind,
  autoShare: r.autoShare,
});

const toUploadDto = (u: typeof tdsCertificateUploads.$inferSelect, names: Map<string, string>): TdsUploadDto => ({
  id: u.id,
  fileName: u.fileName,
  source: u.source,
  status: u.status,
  pdfCount: u.pdfCount,
  skipped: u.skipped ?? [],
  uploadedByName: u.uploadedBy ? (names.get(u.uploadedBy) ?? null) : null,
  uploadedAt: u.uploadedAt.toISOString(),
  sharepointUrl: u.sharepointUrl,
  sharepointNote: u.sharepointNote,
});

async function recipientsOf(engagementId: string) {
  return db.select().from(tdsCertificateRecipients).where(eq(tdsCertificateRecipients.engagementId, engagementId)).orderBy(tdsCertificateRecipients.name);
}

const asMatch = (rows: Array<typeof tdsCertificateRecipients.$inferSelect>): MatchRecipient[] =>
  rows.map((r) => ({ id: r.id, pan: r.pan, name: r.name, email: r.email, autoShare: r.autoShare }));

const periodWhere = (engagementId: string, p: TdsPeriod) =>
  and(eq(tdsCertificateUploads.engagementId, engagementId), eq(tdsCertificateUploads.form, p.form), eq(tdsCertificateUploads.fy, p.fy), eq(tdsCertificateUploads.quarter, p.quarter));

/** The period's certificates: every PDF of an applied zip; a later zip's file of the same name replaces an earlier one. */
async function periodFiles(engagementId: string, p: TdsPeriod) {
  const rows = await db
    .select({ file: tdsCertificateFiles, uploadedAt: tdsCertificateUploads.uploadedAt })
    .from(tdsCertificateFiles)
    .innerJoin(tdsCertificateUploads, eq(tdsCertificateUploads.id, tdsCertificateFiles.uploadId))
    .where(and(periodWhere(engagementId, p), eq(tdsCertificateUploads.status, 'applied')))
    .orderBy(desc(tdsCertificateUploads.uploadedAt));
  const seen = new Set<string>();
  const out: Array<typeof tdsCertificateFiles.$inferSelect> = [];
  for (const r of rows) {
    const key = r.file.fileName.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r.file);
  }
  return out.sort((a, b) => a.fileName.localeCompare(b.fileName));
}

/** Every email of the project (or of some certificates), newest first, with the file and its period. */
async function sharesOf(engagementId: string, opts: { fileIds?: string[]; limit?: number } = {}): Promise<TdsShareDto[]> {
  if (opts.fileIds && !opts.fileIds.length) return [];
  const rows = await db
    .select({ share: tdsCertificateShares, fileName: tdsCertificateFiles.fileName, fy: tdsCertificateUploads.fy, quarter: tdsCertificateUploads.quarter, form: tdsCertificateUploads.form })
    .from(tdsCertificateShares)
    .innerJoin(tdsCertificateFiles, eq(tdsCertificateFiles.id, tdsCertificateShares.fileId))
    .innerJoin(tdsCertificateUploads, eq(tdsCertificateUploads.id, tdsCertificateFiles.uploadId))
    .where(and(eq(tdsCertificateShares.engagementId, engagementId), opts.fileIds ? inArray(tdsCertificateShares.fileId, opts.fileIds) : undefined))
    .orderBy(desc(tdsCertificateShares.requestedAt))
    .limit(opts.limit ?? 1000);
  const names = await namesOf(rows.flatMap((r) => [r.share.requestedBy, r.share.decidedBy]));
  return rows.map(({ share: s, fileName, fy, quarter, form }) => ({
    id: s.id,
    fileId: s.fileId,
    fileName,
    period: `${certificateFormName(form)} · ${periodLabel(fy, quarter)}`,
    recipientName: s.recipientName,
    toEmail: s.toEmail,
    pan: s.pan,
    mode: s.mode,
    status: s.status,
    requestedByName: s.requestedBy ? (names.get(s.requestedBy) ?? null) : null,
    requestedAt: s.requestedAt.toISOString(),
    decidedByName: s.decidedBy ? (names.get(s.decidedBy) ?? null) : null,
    decidedAt: s.decidedAt?.toISOString() ?? null,
    sentFrom: s.sentFrom,
    sentAt: s.sentAt?.toISOString() ?? null,
    error: s.error,
  }));
}

const LIVE = new Set(['awaiting', 'sending', 'sent']);

function certificateOf(
  f: typeof tdsCertificateFiles.$inferSelect,
  recipients: Array<typeof tdsCertificateRecipients.$inferSelect>,
  shares: TdsShareDto[],
): TdsCertificateDto {
  const m = matchCertificate(f.fileName, asMatch(recipients), f.panOverride);
  const rec = m.status === 'matched' ? (recipients.find((r) => r.id === m.recipient.id) ?? null) : null;
  const mine = shares.filter((s) => s.fileId === f.id);
  const email = rec ? normalizeEmail(rec.email) : null;
  const live = Boolean(email && mine.some((s) => s.toEmail === email && LIVE.has(s.status)));
  return {
    fileId: f.id,
    fileName: f.fileName,
    sizeBytes: f.sizeBytes,
    pan: m.pan,
    panSetByHand: Boolean(f.panOverride),
    status: m.status,
    holdReason: m.status === 'held' ? m.reason : null,
    holdText: m.status === 'held' ? HOLD_COPY[m.reason] : null,
    recipient: rec ? toRecipientDto(rec) : null,
    lastShare: mine[0] ?? null,
    ready: m.status === 'matched' && !live && f.sizeBytes <= MAX_CERTIFICATE_BYTES,
  };
}

async function readCard(upload: typeof tdsCertificateUploads.$inferSelect, recipients: Array<typeof tdsCertificateRecipients.$inferSelect>, names: Map<string, string>): Promise<TdsReadCardDto> {
  const files = await db.select().from(tdsCertificateFiles).where(eq(tdsCertificateFiles.uploadId, upload.id));
  const match = asMatch(recipients);
  let matched = 0;
  let noRecipient = 0;
  let noPan = 0;
  let otherQuarter = 0;
  let tooLarge = 0;
  for (const f of files) {
    const m = matchCertificate(f.fileName, match, f.panOverride);
    if (m.status === 'matched') matched++;
    else if (m.reason === 'no_recipient' || m.reason === 'bad_email') noRecipient++;
    else noPan++;
    const q = quarterInFileName(f.fileName);
    if (upload.quarter && q && q !== upload.quarter) otherQuarter++;
    if (f.sizeBytes > MAX_CERTIFICATE_BYTES) tooLarge++;
  }
  return { upload: toUploadDto(upload, names), matched, noRecipient, noPan, otherQuarter, tooLarge };
}

/* ---- the board --------------------------------------------------------------------------------- */

/** The clients a person may pick on the page. */
export async function listTdsClients(ctx: AuthContext): Promise<Array<{ id: string; name: string }>> {
  if (!isStaffRole(ctx.role)) throw forbidden();
  const scope = await listScopedEngagementIds(ctx);
  if (!scope.length) return [];
  const rows = await db.select({ id: engagements.id, name: engagements.companyName }).from(engagements).where(inArray(engagements.id, scope));
  return rows.map((r) => ({ id: r.id, name: r.name ?? 'Client' })).sort((a, b) => a.name.localeCompare(b.name));
}

/** One client's certificates for one form and period, with its recipients, staged zips and counts. */
export async function getTdsBoard(ctx: AuthContext, engagementId: string, period: TdsPeriod): Promise<TdsBoardDto> {
  const project = await scopedProject(ctx, engagementId);
  const [recipients, files, uploads] = await Promise.all([
    recipientsOf(project.id),
    periodFiles(project.id, period),
    db.select().from(tdsCertificateUploads).where(periodWhere(project.id, period)).orderBy(desc(tdsCertificateUploads.uploadedAt)).limit(50),
  ]);
  const shares = await sharesOf(project.id, { fileIds: files.map((f) => f.id) });
  const names = await namesOf(uploads.map((u) => u.uploadedBy));
  const certificates = files.map((f) => certificateOf(f, recipients, shares));
  const staged = await Promise.all(uploads.filter((u) => u.status === 'staged').map((u) => readCard(u, recipients, names)));
  return {
    engagementId: project.id,
    companyName: project.companyName,
    period,
    periodLabel: periodLabel(period.fy, period.quarter),
    formName: certificateFormName(period.form),
    mayApprove: isAdminOrManager(ctx.role),
    sharepointWriteOn: sharepointWriteRequested(),
    recipients: recipients.map(toRecipientDto),
    certificates,
    staged,
    uploads: uploads.filter((u) => u.status !== 'staged').map((u) => toUploadDto(u, names)),
    counts: {
      inZip: certificates.length,
      matched: certificates.filter((c) => c.status === 'matched').length,
      held: certificates.filter((c) => c.status === 'held').length,
      ready: certificates.filter((c) => c.ready).length,
      awaiting: shares.filter((s) => s.status === 'awaiting').length,
      sent: shares.filter((s) => s.status === 'sent').length,
      failed: shares.filter((s) => s.status === 'failed').length,
    },
  };
}

/** The client's emails across every period, newest first: the Approvals tab and the Sent log. */
export async function listTdsShares(ctx: AuthContext, engagementId: string): Promise<{ shares: TdsShareDto[]; mayApprove: boolean }> {
  const project = await scopedProject(ctx, engagementId);
  return { shares: await sharesOf(project.id, { limit: 1000 }), mayApprove: isAdminOrManager(ctx.role) };
}

/* ---- uploads ----------------------------------------------------------------------------------- */

function readPdfs(fileName: string, bytes: Uint8Array, password: string | null): { pdfs: TdsZipPdf[]; skipped: string[] } {
  if (/\.pdf$/i.test(fileName) && !looksLikeZip(bytes)) return { pdfs: [{ fileName, bytes }], skipped: [] };
  try {
    return pdfsInZip(bytes, password);
  } catch (e) {
    if (e instanceof TdsZipError) throw new TdsCertificateError(e.code, 400);
    throw e;
  }
}

/** Saves an uploaded zip into the client's SharePoint folder, when that is switched on. Never throws. */
async function saveToSharepoint(ctx: AuthContext, engagementId: string, fy: string, fileName: string, bytes: Uint8Array): Promise<{ url: string | null; itemId: string | null; note: string | null }> {
  if (!sharepointWriteRequested()) return { url: null, itemId: null, note: 'off' };
  try {
    const write = await getGraphFileWriteAccess(ctx);
    if (write.ok === false) return { url: null, itemId: null, note: write.code };
    const folder = await resolveProjectFolder(ctx, appEngagementId(engagementId));
    if (folder.kind !== 'linked') return { url: null, itemId: null, note: 'no_folder' };
    const item = await graphUploadFile(write.access, folder.link.driveId, folder.link.folderId, `${SHAREPOINT_TDS_FOLDER}/${fy}/${fileName}`, bytes, 'application/zip');
    return { url: item.webUrl ?? null, itemId: item.id, note: null };
  } catch (e) {
    if (e instanceof SharepointRefused) return { url: null, itemId: null, note: e.code };
    if (e instanceof GraphError && (e.status === 401 || e.status === 403)) return { url: null, itemId: null, note: 'no_access' };
    console.warn('[tds-certificates] SharePoint save failed', e instanceof Error ? e.message.slice(0, 200) : e);
    return { url: null, itemId: null, note: 'failed' };
  }
}

/**
 * Reads a TRACES zip (or one PDF) for a client and period, keeps its PDFs and stages it. The
 * password opens the zip here and is not kept anywhere.
 */
export async function stageTdsUpload(
  ctx: AuthContext,
  input: {
    engagementId: string;
    period: TdsPeriod;
    fileName: string;
    bytes: Uint8Array;
    password?: string | null;
    source: TdsUploadSource;
    sharepointItemId?: string | null;
    saveToSharepoint?: boolean;
  },
): Promise<TdsReadCardDto> {
  const project = await scopedProject(ctx, input.engagementId);
  if (input.bytes.byteLength > MAX_TDS_ZIP_BYTES) throw new TdsCertificateError('too_large', 400);
  const fileName = (input.fileName.split(/[\\/]/).pop() ?? 'certificates.zip').slice(0, 200) || 'certificates.zip';
  const { pdfs, skipped } = readPdfs(fileName, input.bytes, input.password?.length ? input.password : null);

  const [upload] = await db
    .insert(tdsCertificateUploads)
    .values({
      engagementId: project.id,
      form: input.period.form as TdsForm,
      fy: input.period.fy,
      quarter: input.period.quarter,
      fileName,
      source: input.source,
      sharepointItemId: input.sharepointItemId ?? null,
      status: 'staged',
      pdfCount: pdfs.length,
      skipped: skipped.slice(0, 200),
      uploadedBy: ctx.userId,
    })
    .returning();
  const base = `tds-certificates/${project.id}/${upload!.id}`;
  const rows: Array<typeof tdsCertificateFiles.$inferInsert> = [];
  const used = new Set<string>();
  for (const [i, pdf] of pdfs.entries()) {
    // Two PDFs of the same name in different folders of the zip keep both, the second numbered.
    let name = pdf.fileName.slice(0, 200);
    if (used.has(name.toLowerCase())) name = name.replace(/(\.pdf)?$/i, ` (${i + 1}).pdf`);
    used.add(name.toLowerCase());
    const storagePath = `${base}/${i}-${name.replace(/[^A-Za-z0-9._ -]/g, '_')}`;
    await putObject(bucketKey('engagement-documents', storagePath), pdf.bytes, 'application/pdf');
    rows.push({ uploadId: upload!.id, engagementId: project.id, fileName: name, storagePath, sizeBytes: pdf.bytes.byteLength });
  }
  for (let i = 0; i < rows.length; i += 500) await db.insert(tdsCertificateFiles).values(rows.slice(i, i + 500));

  let row = upload!;
  if (input.source === 'upload' && input.saveToSharepoint) {
    const sp = await saveToSharepoint(ctx, project.id, input.period.fy, fileName, input.bytes);
    [row] = await db
      .update(tdsCertificateUploads)
      .set({ sharepointUrl: sp.url, sharepointItemId: sp.itemId, sharepointNote: sp.note })
      .where(eq(tdsCertificateUploads.id, upload!.id))
      .returning();
  }
  await recordAuditEvent(ctx, {
    engagementId: appEngagementId(project.id),
    action: 'tds_certificate.zip_read',
    summary: `TDS certificates zip ${fileName} read: ${pdfs.length} PDF${pdfs.length === 1 ? '' : 's'} for ${certificateFormName(input.period.form)} ${periodLabel(input.period.fy, input.period.quarter)}`,
    metadata: { uploadId: upload!.id, source: input.source, pdfCount: pdfs.length, skipped: skipped.length, sharepointNote: row!.sharepointNote },
  });
  const names = await namesOf([ctx.userId]);
  return readCard(row!, await recipientsOf(project.id), names);
}

async function scopedUpload(ctx: AuthContext, uploadId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(uploadId)) throw notFound();
  const [row] = await db.select().from(tdsCertificateUploads).where(eq(tdsCertificateUploads.id, uploadId)).limit(1);
  if (!row) throw notFound();
  await scopedProject(ctx, row.engagementId);
  return row;
}

/** Apply makes a staged zip's PDFs the period's certificates; Discard drops them. */
export async function decideTdsUpload(ctx: AuthContext, uploadId: string, decision: 'apply' | 'discard'): Promise<void> {
  const upload = await scopedUpload(ctx, uploadId);
  if (upload.status !== 'staged') throw new TdsCertificateError('not_staged', 409);
  await db
    .update(tdsCertificateUploads)
    .set({ status: decision === 'apply' ? 'applied' : 'discarded', decidedBy: ctx.userId, decidedAt: new Date() })
    .where(and(eq(tdsCertificateUploads.id, upload.id), eq(tdsCertificateUploads.status, 'staged')));
  await recordAuditEvent(ctx, {
    engagementId: appEngagementId(upload.engagementId),
    action: decision === 'apply' ? 'tds_certificate.zip_applied' : 'tds_certificate.zip_discarded',
    summary: `TDS certificates zip ${upload.fileName} ${decision === 'apply' ? 'applied' : 'discarded'}`,
    metadata: { uploadId: upload.id },
  });
}

/** Staff set the PAN of a certificate whose file name holds none, or several (null clears it). */
export async function setTdsFilePan(ctx: AuthContext, fileId: string, rawPan: string | null): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(fileId)) throw notFound();
  const [file] = await db.select().from(tdsCertificateFiles).where(eq(tdsCertificateFiles.id, fileId)).limit(1);
  if (!file) throw notFound();
  await scopedProject(ctx, file.engagementId);
  const pan = rawPan === null || rawPan.trim() === '' ? null : normalizePan(rawPan);
  if (rawPan && rawPan.trim() && !pan) throw new TdsCertificateError('invalid_pan', 400);
  await db.update(tdsCertificateFiles).set({ panOverride: pan }).where(eq(tdsCertificateFiles.id, file.id));
  await recordAuditEvent(ctx, {
    engagementId: appEngagementId(file.engagementId),
    action: 'tds_certificate.pan_set',
    summary: pan ? `PAN ${pan} set on ${file.fileName}` : `PAN cleared on ${file.fileName}`,
    metadata: { fileId: file.id, pan },
  });
}

/* ---- SharePoint pull ------------------------------------------------------------------------- */

const SP_MAX_DEPTH = 3;
const SP_MAX_FOLDERS = 60;

async function zipsUnder(access: string, driveId: string, folderId: string): Promise<Array<DriveItem & { path: string }>> {
  const out: Array<DriveItem & { path: string }> = [];
  const queue: Array<{ id: string; path: string; depth: number }> = [{ id: folderId, path: '', depth: 0 }];
  let visited = 0;
  while (queue.length && visited < SP_MAX_FOLDERS) {
    const next = queue.shift()!;
    visited++;
    for (const item of await graphListChildren(access, driveId, next.id)) {
      const path = next.path ? `${next.path}/${item.name}` : item.name;
      if (item.folder && next.depth + 1 < SP_MAX_DEPTH) queue.push({ id: item.id, path, depth: next.depth + 1 });
      else if (item.file && /\.zip$/i.test(item.name)) out.push({ ...item, path });
    }
  }
  return out;
}

function sharepointError(e: unknown): TdsCertificateError {
  if (e instanceof SharepointRefused) return new TdsCertificateError(`sharepoint_${e.code}`, 400, SHAREPOINT_COPY[e.code]);
  if (e instanceof GraphError && (e.status === 401 || e.status === 403)) return new TdsCertificateError('sharepoint_no_access', 400, SHAREPOINT_COPY.no_access);
  if (e instanceof GraphError && e.status === 413) return new TdsCertificateError('too_large', 400);
  console.error('[tds-certificates] SharePoint read failed', e instanceof Error ? e.message.slice(0, 200) : e);
  return new TdsCertificateError('sharepoint_graph_failed', 502, SHAREPOINT_COPY.graph_failed);
}

async function projectFolder(ctx: AuthContext, engagementId: string) {
  const folder = await resolveProjectFolder(ctx, appEngagementId(engagementId));
  if (folder.kind !== 'linked') throw new TdsCertificateError('sharepoint_not_linked', 400, 'This client has no SharePoint folder linked. Link it on the client’s page first.');
  return folder;
}

/** The zips in the client's SharePoint folder (three folders deep), newest first. */
export async function listTdsSharepointZips(ctx: AuthContext, engagementId: string): Promise<{ folderName: string; zips: TdsSharepointZipDto[] }> {
  const project = await scopedProject(ctx, engagementId);
  try {
    const folder = await projectFolder(ctx, project.id);
    const zips = await zipsUnder(folder.root.access, folder.link.driveId, folder.link.folderId);
    return {
      folderName: folder.link.folderName,
      zips: zips
        .map((z) => ({ itemId: z.id, name: z.name, path: z.path, sizeBytes: z.size ?? 0, modifiedAt: (z as DriveItem & { lastModifiedDateTime?: string }).lastModifiedDateTime ?? null }))
        .sort((a, b) => (b.modifiedAt ?? '').localeCompare(a.modifiedAt ?? '')),
    };
  } catch (e) {
    if (e instanceof TdsCertificateError) throw e;
    throw sharepointError(e);
  }
}

/** Pulls one zip from the client's SharePoint folder and stages it, like an upload. */
export async function pullTdsFromSharepoint(ctx: AuthContext, input: { engagementId: string; period: TdsPeriod; itemId: string; password?: string | null }): Promise<TdsReadCardDto> {
  const project = await scopedProject(ctx, input.engagementId);
  let bytes: Buffer;
  let name: string;
  try {
    const folder = await projectFolder(ctx, project.id);
    // Only a zip found by walking the client's own folder may be pulled, never any item id.
    const zip = (await zipsUnder(folder.root.access, folder.link.driveId, folder.link.folderId)).find((z) => z.id === input.itemId);
    if (!zip) throw notFound();
    if ((zip.size ?? 0) > MAX_TDS_ZIP_BYTES) throw new TdsCertificateError('too_large', 400);
    bytes = await graphDownload(folder.root.access, folder.link.driveId, zip.id, MAX_TDS_ZIP_BYTES);
    name = zip.name;
  } catch (e) {
    if (e instanceof TdsCertificateError) throw e;
    throw sharepointError(e);
  }
  return stageTdsUpload(ctx, { engagementId: project.id, period: input.period, fileName: name, bytes: new Uint8Array(bytes), password: input.password, source: 'sharepoint', sharepointItemId: input.itemId });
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

function cleanRecipient(input: TdsRecipientInput) {
  const pan = normalizePan(input.pan);
  if (!pan) throw new TdsCertificateError('invalid_pan', 400);
  const email = normalizeEmail(input.email);
  if (!email) throw new TdsCertificateError('invalid_email', 400);
  const name = input.name.trim().slice(0, 200);
  if (!name) throw new TdsCertificateError('name_required', 400);
  const kind: TdsRecipientKind = input.kind === 'employee' || input.kind === 'client' ? input.kind : 'vendor';
  return { pan, email, name, kind, autoShare: input.autoShare !== false };
}

/** Saves one recipient (a new PAN, or an edit of an existing row). */
export async function saveTdsRecipient(ctx: AuthContext, engagementId: string, input: TdsRecipientInput): Promise<TdsRecipientDto> {
  const project = await scopedProject(ctx, engagementId);
  const v = cleanRecipient(input);
  const [clash] = await db
    .select({ id: tdsCertificateRecipients.id })
    .from(tdsCertificateRecipients)
    .where(and(eq(tdsCertificateRecipients.engagementId, project.id), eq(tdsCertificateRecipients.pan, v.pan)))
    .limit(1);
  if (clash && clash.id !== input.id) throw new TdsCertificateError('pan_exists', 409);
  const values = { ...v, updatedBy: ctx.userId, updatedAt: new Date() };
  const [row] = input.id
    ? await db
        .update(tdsCertificateRecipients)
        .set(values)
        .where(and(eq(tdsCertificateRecipients.id, input.id), eq(tdsCertificateRecipients.engagementId, project.id)))
        .returning()
    : await db
        .insert(tdsCertificateRecipients)
        .values({ ...values, engagementId: project.id, createdBy: ctx.userId })
        .returning();
  if (!row) throw notFound();
  await recordAuditEvent(ctx, {
    engagementId: appEngagementId(project.id),
    action: 'tds_certificate.recipient_saved',
    summary: `TDS certificate recipient ${v.name} (${v.pan}) saved with ${v.email}`,
    metadata: { recipientId: row.id, pan: v.pan, email: v.email, kind: v.kind },
  });
  return toRecipientDto(row);
}

/**
 * Pasted rows, one recipient a line: PAN, name, email and optionally the kind, split by tabs or
 * commas (a copy from Excel works). A PAN already saved is updated. Rows that do not read are
 * answered by line number and are not saved.
 */
export async function importTdsRecipients(ctx: AuthContext, engagementId: string, text: string): Promise<{ saved: number; errors: Array<{ line: number; error: string }> }> {
  const project = await scopedProject(ctx, engagementId);
  const lines = text.split(/\r?\n/).slice(0, 2000);
  const errors: Array<{ line: number; error: string }> = [];
  const good: ReturnType<typeof cleanRecipient>[] = [];
  lines.forEach((raw, i) => {
    if (!raw.trim()) return;
    const cells = raw.split(raw.includes('\t') ? '\t' : ',').map((c) => c.trim());
    // A header row from Excel is skipped.
    if (i === 0 && /pan/i.test(cells[0] ?? '') && !normalizePan(cells[0])) return;
    const kindCell = (cells[3] ?? '').toLowerCase();
    try {
      good.push(cleanRecipient({ pan: cells[0] ?? '', name: cells[1] ?? '', email: cells[2] ?? '', kind: (kindCell as TdsRecipientKind) || 'vendor', autoShare: true }));
    } catch (e) {
      errors.push({ line: i + 1, error: e instanceof TdsCertificateError ? e.code : 'bad_row' });
    }
  });
  const byPan = new Map(good.map((g) => [g.pan, g]));
  for (const v of byPan.values()) {
    await db
      .insert(tdsCertificateRecipients)
      .values({ ...v, engagementId: project.id, createdBy: ctx.userId, updatedBy: ctx.userId })
      .onConflictDoUpdate({
        target: [tdsCertificateRecipients.engagementId, tdsCertificateRecipients.pan],
        set: { name: v.name, email: v.email, kind: v.kind, updatedBy: ctx.userId, updatedAt: new Date() },
      });
  }
  if (byPan.size) {
    await recordAuditEvent(ctx, {
      engagementId: appEngagementId(project.id),
      action: 'tds_certificate.recipients_imported',
      summary: `${byPan.size} TDS certificate recipient${byPan.size === 1 ? '' : 's'} saved from a pasted list`,
      metadata: { count: byPan.size, errors: errors.length },
    });
  }
  return { saved: byPan.size, errors };
}

export async function removeTdsRecipient(ctx: AuthContext, engagementId: string, recipientId: string): Promise<void> {
  const project = await scopedProject(ctx, engagementId);
  if (!/^[0-9a-f-]{36}$/i.test(recipientId)) throw notFound();
  const [row] = await db
    .delete(tdsCertificateRecipients)
    .where(and(eq(tdsCertificateRecipients.id, recipientId), eq(tdsCertificateRecipients.engagementId, project.id)))
    .returning();
  if (!row) throw notFound();
  await recordAuditEvent(ctx, {
    engagementId: appEngagementId(project.id),
    action: 'tds_certificate.recipient_removed',
    summary: `TDS certificate recipient ${row.name} (${row.pan}) removed`,
    metadata: { recipientId: row.id, pan: row.pan },
  });
}

/* ---- asking for approval --------------------------------------------------------------------- */

/**
 * Puts certificates in Approvals: the ones named (`fileIds`, the Share button), or every ready one
 * of a period whose recipient is in the bulk list (`allReady`). Only a matched certificate with a
 * valid email goes in, never to a typed address, and never twice to the same address.
 */
export async function requestTdsShares(
  ctx: AuthContext,
  engagementId: string,
  input: { fileIds?: string[]; allReady?: TdsPeriod },
): Promise<{ queued: number; skipped: number }> {
  const project = await scopedProject(ctx, engagementId);
  const recipients = await recipientsOf(project.id);
  let files: Array<typeof tdsCertificateFiles.$inferSelect>;
  if (input.allReady) files = await periodFiles(project.id, input.allReady);
  else {
    const ids = (input.fileIds ?? []).filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 2000);
    if (!ids.length) throw new TdsCertificateError('nothing_to_share', 400);
    files = await db.select().from(tdsCertificateFiles).where(and(eq(tdsCertificateFiles.engagementId, project.id), inArray(tdsCertificateFiles.id, ids)));
    if (files.length !== ids.length) throw notFound();
  }
  const shares = await sharesOf(project.id, { fileIds: files.map((f) => f.id) });
  const rows: Array<typeof tdsCertificateShares.$inferInsert> = [];
  let skipped = 0;
  for (const f of files) {
    const c = certificateOf(f, recipients, shares);
    if (!c.ready || !c.recipient || (input.allReady && !c.recipient.autoShare)) {
      skipped++;
      continue;
    }
    rows.push({
      engagementId: project.id,
      fileId: f.id,
      recipientId: c.recipient.id,
      recipientName: c.recipient.name,
      toEmail: normalizeEmail(c.recipient.email)!,
      pan: c.recipient.pan,
      mode: input.allReady ? 'bulk' : 'manual',
      status: 'awaiting',
      requestedBy: ctx.userId,
    });
  }
  if (!input.allReady && !rows.length) throw new TdsCertificateError('not_ready', 400);
  const inserted = rows.length ? await db.insert(tdsCertificateShares).values(rows).onConflictDoNothing().returning({ id: tdsCertificateShares.id }) : [];
  skipped += rows.length - inserted.length;
  if (inserted.length) {
    await recordAuditEvent(ctx, {
      engagementId: appEngagementId(project.id),
      action: 'tds_certificate.share_requested',
      summary: `${inserted.length} TDS certificate email${inserted.length === 1 ? '' : 's'} sent for approval`,
      metadata: { count: inserted.length, shareIds: inserted.map((r) => r.id).slice(0, 200) },
    });
    await bellApprovers(ctx, project, inserted.length);
  }
  return { queued: inserted.length, skipped };
}

async function bellApprovers(ctx: AuthContext, project: ScopedProject, count: number): Promise<void> {
  try {
    const ids = (await systemEngagementApproverIds(project.id)).filter((id) => id !== ctx.userId);
    if (!ids.length) return;
    const href = `/app/compliances/tds-certificates?client=${encodeURIComponent(project.id)}&tab=approvals`;
    await createNotificationsForUsers(
      ids.map((userId) => ({
        userId,
        kind: 'compliance.task' as const,
        title: `${project.companyName}: ${count} TDS certificate email${count === 1 ? '' : 's'} wait for your approval`,
        body: `${ctx.name || 'A team member'} asked to email ${count === 1 ? 'a certificate' : `${count} certificates`}. Approve or reject in TDS certificates > Approvals.`,
        engagementId: appEngagementId(project.id),
        companyName: project.companyName,
        href,
        actorId: ctx.userId,
        actorName: ctx.name || undefined,
      })),
    );
  } catch (e) {
    console.warn('[tds-certificates] approver bell failed', e instanceof Error ? e.message : e);
  }
}

/* ---- approve, reject, retry, send ------------------------------------------------------------ */

/**
 * A manager or admin approves waiting emails (each goes from their own Outlook, one at a time,
 * after the answer) or rejects them. Answers how many moved.
 */
export async function decideTdsShares(ctx: AuthContext, engagementId: string, ids: string[], decision: 'approve' | 'reject'): Promise<{ count: number }> {
  assertApprover(ctx);
  const project = await scopedProject(ctx, engagementId);
  const list = ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 2000);
  if (!list.length) return { count: 0 };
  const moved = await db
    .update(tdsCertificateShares)
    .set({ status: decision === 'approve' ? 'sending' : 'rejected', decidedBy: ctx.userId, decidedAt: new Date(), error: decision === 'reject' ? 'rejected' : null })
    .where(and(eq(tdsCertificateShares.engagementId, project.id), inArray(tdsCertificateShares.id, list), eq(tdsCertificateShares.status, 'awaiting')))
    .returning({ id: tdsCertificateShares.id });
  if (moved.length) {
    await recordAuditEvent(ctx, {
      engagementId: appEngagementId(project.id),
      action: decision === 'approve' ? 'tds_certificate.share_approved' : 'tds_certificate.share_rejected',
      summary: `${moved.length} TDS certificate email${moved.length === 1 ? '' : 's'} ${decision === 'approve' ? 'approved' : 'rejected'}`,
      metadata: { shareIds: moved.map((m) => m.id).slice(0, 200) },
    });
    if (decision === 'approve') queueDelivery(ctx, project, moved.map((m) => m.id));
  }
  return { count: moved.length };
}

/** A manager or admin sends a failed email again, from their own Outlook. */
export async function retryTdsShare(ctx: AuthContext, engagementId: string, shareId: string): Promise<void> {
  assertApprover(ctx);
  const project = await scopedProject(ctx, engagementId);
  if (!/^[0-9a-f-]{36}$/i.test(shareId)) throw notFound();
  let moved: Array<{ id: string }>;
  try {
    moved = await db
      .update(tdsCertificateShares)
      .set({ status: 'sending', decidedBy: ctx.userId, decidedAt: new Date(), error: null })
      .where(and(eq(tdsCertificateShares.id, shareId), eq(tdsCertificateShares.engagementId, project.id), eq(tdsCertificateShares.status, 'failed')))
      .returning({ id: tdsCertificateShares.id });
  } catch {
    // Another email of the same certificate to the same address is already waiting, going or gone.
    throw new TdsCertificateError('already_shared', 409);
  }
  if (!moved.length) throw new TdsCertificateError('not_failed', 409);
  queueDelivery(ctx, project, [shareId]);
}

function queueDelivery(ctx: AuthContext, project: ScopedProject, shareIds: string[]) {
  after(async () => {
    for (const id of shareIds) {
      try {
        await deliverTdsShare(ctx, project, id);
      } catch (e) {
        console.error('[tds-certificates] delivery failed', e instanceof Error ? e.message.slice(0, 200) : e);
        await db.update(tdsCertificateShares).set({ status: 'failed', error: 'send_failed' }).where(and(eq(tdsCertificateShares.id, id), eq(tdsCertificateShares.status, 'sending')));
      }
    }
  });
}

async function deliverTdsShare(ctx: AuthContext, project: ScopedProject, shareId: string): Promise<void> {
  const [row] = await db
    .select({ share: tdsCertificateShares, file: tdsCertificateFiles, upload: tdsCertificateUploads })
    .from(tdsCertificateShares)
    .innerJoin(tdsCertificateFiles, eq(tdsCertificateFiles.id, tdsCertificateShares.fileId))
    .innerJoin(tdsCertificateUploads, eq(tdsCertificateUploads.id, tdsCertificateFiles.uploadId))
    .where(and(eq(tdsCertificateShares.id, shareId), eq(tdsCertificateShares.status, 'sending')))
    .limit(1);
  if (!row) return;
  const fail = (error: string) => db.update(tdsCertificateShares).set({ status: 'failed', error }).where(eq(tdsCertificateShares.id, shareId));
  if (row.file.sizeBytes > MAX_CERTIFICATE_BYTES) return void (await fail('file_too_large'));
  const bytes = await getObjectBuffer(bucketKey('engagement-documents', row.file.storagePath));
  if (!bytes) return void (await fail('file_missing'));
  const mail = certificateEmail({
    formName: certificateFormName(row.upload.form as CertificateForm),
    recipientName: row.share.recipientName,
    companyName: project.companyName,
    periodLabel: periodLabel(row.upload.fy, row.upload.quarter),
    senderName: ctx.name || 'The team',
  });
  const res = await systemSendMailAsResult(ctx.userId, {
    to: [row.share.toEmail],
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
    purpose: 'tds.certificate',
    attachments: [{ name: row.file.fileName, contentType: 'application/pdf', contentBase64: bytes.toString('base64') }],
  });
  if (res.ok === false) return void (await fail(res.code));
  await db.update(tdsCertificateShares).set({ status: 'sent', sentAt: new Date(), sentFrom: res.msEmail, error: null }).where(eq(tdsCertificateShares.id, shareId));
  await recordAuditEvent(ctx, {
    engagementId: appEngagementId(project.id),
    action: 'tds_certificate.sent',
    summary: `${row.file.fileName} emailed to ${row.share.recipientName} (${row.share.toEmail}) from ${res.msEmail}`,
    metadata: { shareId, fileId: row.file.id, toEmail: row.share.toEmail, from: res.msEmail },
  });
}
