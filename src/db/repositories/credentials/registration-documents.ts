import 'server-only';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '@/db/client';
import { documentRequestDetails, documentRequestFiles, documentRequests, documents, profiles } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { checklistStateForViewer } from '@/db/repositories/engagements';
import { documentStorageKey } from '@/db/repositories/documents';
import { normalizeEngagementChecklistState } from '@/lib/checklist/checklist-state-key';
import { checklistViewerForRole, isStepReleasedTo } from '@/lib/checklist/checklist-visibility';
import { appEngagementId } from '@/lib/projects/legacy-engagement-ids';
import {
  MILESTONE_DOCUMENTS_BUCKET,
  fileNameFromStoragePath,
  isMilestoneStoragePath,
  uploadTimestampFromStoragePath,
} from '@/lib/documents/milestone-document-storage';
import { buildRegistrationFacts, isRegistrationStep } from '@/lib/registrations/registration-facts';
import { bucketKey } from '@/storage/s3';
import { CredentialsError, resolveAccess } from './access';

/**
 * REGISTRATION DOCUMENTS — every file of one registration step for one engagement: the
 * certificate, each file filed against the step with its earlier versions, the files the step's
 * answers hold, and the files the client sent against a document request for the step.
 *
 * >>> ACCESS CONTROL (same as `registrations.ts`) <<<
 *   client — its own engagement only (`resolveAccess`); nothing until the step is released to
 *            it; of the indexed files only those shared with the client or uploaded by a client.
 *   intern / manager — `assertEngagementAccess` through `resolveAccess` (an engagement id is required).
 *   admin / super_admin — firm-wide, with an engagement id.
 *   any other role — refused before the first query.
 *
 * The browser gets each file's same-origin download and open routes (`/api/documents/...`),
 * which check the caller's access again on every call. The storage key stays on the server: the
 * ZIP route reads it, the JSON route drops it.
 */

const READERS = new Set(['super_admin', 'admin', 'manager', 'intern', 'client']);

/** Files the browser shows inline in a new tab; anything else only downloads. */
const OPENABLE = /\.(pdf|png|jpe?g|gif|webp)$/i;

export interface RegistrationDocumentFile {
  /** Stable id for the list (`doc:`, `path:` or `req:` plus the row id or path). */
  id: string;
  fileName: string;
  /** ISO time the file was added, when known. */
  uploadedAt: string | null;
  /** Who provided it: SBC staff or the client. */
  source: 'sbc' | 'client';
  /** The registration certificate (the step's certificate upload, else the newest filed document). */
  certificate: boolean;
  /** False for an earlier version a newer upload replaced. */
  current: boolean;
  /** Same-origin route that sends the file as an attachment. */
  downloadUrl: string;
  /** Same-origin route that shows the file inline (PDF and images only). */
  openUrl: string | null;
  sizeBytes: number | null;
  /** Full storage key, for the ZIP. Server only: never send it to the browser. */
  storageKey: string;
}

export interface RegistrationDocuments {
  /** App engagement id. */
  engagementId: string;
  companyName: string | null;
  stepId: string;
  files: RegistrationDocumentFile[];
}

function previewRoute(ref: { documentId: string } | { path: string } | { requestFileId: string }): string {
  if ('documentId' in ref) return `/api/documents/${encodeURIComponent(ref.documentId)}/preview`;
  if ('path' in ref) return `/api/documents/preview?path=${encodeURIComponent(ref.path)}`;
  return `/api/documents/preview?requestFileId=${encodeURIComponent(ref.requestFileId)}`;
}

function routesFor(ref: Parameters<typeof previewRoute>[0], fileName: string): { downloadUrl: string; openUrl: string | null } {
  const base = previewRoute(ref);
  return { downloadUrl: `${base}${base.includes('?') ? '&' : '?'}download=1`, openUrl: OPENABLE.test(fileName) ? base : null };
}

/** A bare milestone path (`{engagement}/{field}/{ts}-{name}`) of this engagement, else null. */
function ownMilestonePath(value: string, dbId: string): string | null {
  const clean = value.trim().replace(/^\/+/, '').replace(new RegExp(`^${MILESTONE_DOCUMENTS_BUCKET}/`), '');
  if (!isMilestoneStoragePath(clean)) return null;
  const segments = clean.split('/');
  if (segments.some((s) => s === '' || s === '.' || s === '..')) return null;
  const owner = segments[0] ?? '';
  return owner === dbId || owner === appEngagementId(dbId) ? clean : null;
}

/** Every string an answer holds (a value, or a list of values). */
function answerStrings(responses: unknown): string[] {
  if (!responses || typeof responses !== 'object') return [];
  const out: string[] = [];
  for (const value of Object.values(responses as Record<string, unknown>)) {
    if (typeof value === 'string') out.push(value);
    else if (Array.isArray(value)) out.push(...value.filter((v): v is string => typeof v === 'string'));
  }
  return out;
}

/**
 * All documents of one registration step, newest first. Throws `CredentialsError` (400 for a
 * step that is not a registration, 403 or 404 for an engagement the caller cannot reach).
 */
export async function listRegistrationDocuments(
  ctx: AuthContext,
  input: { engagementId?: string | null; stepId: string },
): Promise<RegistrationDocuments> {
  if (!READERS.has(ctx.role)) throw new CredentialsError('forbidden', 403);
  if (!isRegistrationStep(input.stepId)) throw new CredentialsError('invalid_step', 400);
  const acc = await resolveAccess(ctx, input.engagementId);
  const { stepId } = input;
  const result: RegistrationDocuments = {
    engagementId: appEngagementId(acc.dbId),
    companyName: acc.row.companyName ?? null,
    stepId,
    files: [],
  };

  const viewer = checklistViewerForRole(ctx.role);
  const raw = acc.row.checklistState && typeof acc.row.checklistState === 'object' ? (acc.row.checklistState as Record<string, unknown>) : {};
  const state = checklistStateForViewer(ctx, normalizeEngagementChecklistState(raw));
  const slice = state[stepId];
  // A client sees nothing of a step that is not released to it yet.
  if (viewer === 'client' && !isStepReleasedTo(viewer, slice, stepId)) return result;

  const isClient = ctx.role === 'client';
  const docRows = await db
    .select({
      id: documents.id,
      fileName: documents.fileName,
      objectKey: documents.objectKey,
      sizeBytes: documents.sizeBytes,
      sharedWithClient: documents.sharedWithClient,
      replacedAt: documents.replacedAt,
      createdAt: documents.createdAt,
      uploaderRole: profiles.role,
    })
    .from(documents)
    .leftJoin(profiles, eq(profiles.id, documents.uploadedBy))
    .where(and(eq(documents.engagementId, acc.dbId), eq(documents.stepId, stepId), isNull(documents.deletedAt)))
    .orderBy(desc(documents.createdAt));

  const certificate = buildRegistrationFacts({
    state: { [stepId]: slice },
    stored: {},
    documents: docRows.map((d) => ({ stepId, fileName: d.fileName, objectKey: d.objectKey, createdAt: d.createdAt })),
  }).certificates[stepId];
  const certKey =
    certificate?.kind === 'step' ? ownMilestonePath(certificate.path, acc.dbId) : certificate?.kind === 'document' ? certificate.objectKey.replace(/^\/+/, '') : null;

  const seen = new Set<string>();
  const files: RegistrationDocumentFile[] = [];

  for (const d of docRows) {
    const path = ownMilestonePath(d.objectKey, acc.dbId);
    const byClient = d.uploaderRole === 'client';
    // Clients read shared rows, and their own side's checklist uploads (through the path route).
    if (isClient && !d.sharedWithClient && !(byClient && path)) continue;
    const key = path ?? d.objectKey.replace(/^\/+/, '');
    if (seen.has(key)) continue;
    seen.add(key);
    // Staff read by row id; a client reads a checklist upload by its path (the step release check).
    const ref = isClient && path ? { path } : { documentId: d.id };
    files.push({
      id: `doc:${d.id}`,
      fileName: d.fileName,
      uploadedAt: d.createdAt.toISOString(),
      source: byClient ? 'client' : 'sbc',
      certificate: key === certKey,
      current: d.replacedAt == null,
      sizeBytes: d.sizeBytes ?? null,
      storageKey: documentStorageKey(d.objectKey),
      ...routesFor(ref, d.fileName),
    });
  }

  // Files the step's answers hold that were never indexed (older uploads).
  for (const value of answerStrings(slice?.responses)) {
    const path = ownMilestonePath(value, acc.dbId);
    if (!path || seen.has(path)) continue;
    seen.add(path);
    const fileName = fileNameFromStoragePath(path);
    const ts = uploadTimestampFromStoragePath(path);
    files.push({
      id: `path:${path}`,
      fileName,
      uploadedAt: ts ? new Date(ts).toISOString() : null,
      source: 'sbc',
      certificate: path === certKey,
      current: true,
      sizeBytes: null,
      storageKey: bucketKey(MILESTONE_DOCUMENTS_BUCKET, path),
      ...routesFor({ path }, fileName),
    });
  }

  // What the client sent against a document request for this step, every version.
  const requests = await db
    .select({ id: documentRequests.id })
    .from(documentRequests)
    .innerJoin(documentRequestDetails, eq(documentRequestDetails.requestId, documentRequests.id))
    .where(and(eq(documentRequests.engagementId, acc.dbId), eq(documentRequestDetails.stepId, stepId)));
  if (requests.length) {
    const sent = await db
      .select({
        id: documentRequestFiles.id,
        fileName: documentRequestFiles.fileName,
        objectKey: documentRequestFiles.objectKey,
        sizeBytes: documentRequestFiles.sizeBytes,
        uploadedAt: documentRequestFiles.uploadedAt,
        replacedAt: documentRequestFiles.replacedAt,
      })
      .from(documentRequestFiles)
      .where(and(eq(documentRequestFiles.engagementId, acc.dbId), inArray(documentRequestFiles.requestId, requests.map((r) => r.id))))
      .orderBy(desc(documentRequestFiles.uploadedAt));
    for (const f of sent) {
      const key = f.objectKey.replace(/^\/+/, '');
      if (seen.has(key)) continue;
      seen.add(key);
      files.push({
        id: `req:${f.id}`,
        fileName: f.fileName,
        uploadedAt: f.uploadedAt.toISOString(),
        source: 'client',
        certificate: false,
        current: f.replacedAt == null,
        sizeBytes: f.sizeBytes ?? null,
        storageKey: documentStorageKey(f.objectKey),
        ...routesFor({ requestFileId: f.id }, f.fileName),
      });
    }
  }

  files.sort((a, b) => Number(b.certificate) - Number(a.certificate) || (b.uploadedAt ?? '').localeCompare(a.uploadedAt ?? ''));
  return { ...result, files };
}
