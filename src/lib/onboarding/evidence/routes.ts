import 'server-only';

import { createHash } from 'node:crypto';
import type { AuthContext } from '@/auth/guards';
import { stateByCode } from '@/data/labour-registers/states';
import { createDocument } from '@/db/repositories/documents';
import { checklistStateFromRow, getEngagementById } from '@/db/repositories/engagements/read';
import { listBatches, listUploads, openBatch } from '@/db/repositories/labour-registers';
import { stateCodeOfName, stateFromNames } from '@/lib/ask/drop/classify';
import { ENGAGEMENT_DOCUMENTS_BUCKET } from '@/lib/board-resolution/board-resolution-storage';
import { REGISTERED_OFFICE_STATE_FIELD_ID, resolveRegisteredOfficeResponses } from '@/lib/checklist/registered-office-responses';
import { RegisterUploadRefused, ingestRegisterUpload } from '@/lib/labour-registers/ingest-upload';
import { LabourBatchRefused } from '@/lib/labour-registers/stage-gate';
import { bucketKey, putObject } from '@/storage/s3';
import { EVIDENCE_COPY_LIMIT_BYTES, mimeOfName, monthLabel } from './apply';
import { lastDayOf } from './folder-periods';
import type { EvidenceRoute } from './types';

/**
 * EVIDENCE ROUTES — the payroll files of a SharePoint evidence run that go somewhere other than
 * the filing calendar (owner answer, 14 Dec 2026):
 *   - the documents vault: NPS proofs (beside the filing proof), PF and PT workings, paysheet
 *     PDFs and insurance. Always for staff only (`sharedWithClient: false`). The storage key holds
 *     the file's hash, so the same file is not filed twice and a changed file is a new document.
 *   - the labour registers: an Excel or CSV paysheet becomes the paysheet of its month. The state
 *     comes from the folder and file names, then the client's latest register batch, then the
 *     registered office. The file is held, never forced, when:
 *       the state is unknown, or the names point to a state the client has no registers for
 *       while it has registers for others (a folder called "HR" reads as Haryana);
 *       the period is closed, or the company was not incorporated then;
 *       the month already has another paysheet (an upload never replaces one here);
 *       the sheet cannot be read.
 * Files hold staff PAN, birth dates and wages, so no message or log line here holds their content.
 */

export interface EvidenceRouteFile {
  name: string;
  /** The path below the evidence root, for the state in the folder names. */
  path: string;
  itemId: string;
  size: number;
  routes: readonly EvidenceRoute[];
}

export interface EvidenceRouteIo {
  /** The run's project, by its database id. */
  engagementDbId: string;
  download: (itemId: string, maxBytes: number) => Promise<Uint8Array>;
}

export interface EvidenceRouteResult {
  outcome: 'to_vault' | 'to_registers' | 'held' | 'too_large' | 'error';
  message: string;
}

/** A Graph error's HTTP status, when it has one. */
function statusOf(error: unknown): number | null {
  const e = error as { status?: unknown; statusCode?: unknown } | null;
  const s = Number(e?.status ?? e?.statusCode);
  return Number.isFinite(s) ? s : null;
}

const sha256Of = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** Files a copy in the client's documents vault, for staff only. */
async function toVault(ctx: AuthContext, io: EvidenceRouteIo, file: EvidenceRouteFile, bytes: Uint8Array, category: string): Promise<EvidenceRouteResult> {
  const safe = file.name.replace(/[^\w.\- ()]+/g, '_').slice(0, 120) || 'file';
  const objectKey = bucketKey(ENGAGEMENT_DOCUMENTS_BUCKET, `${io.engagementDbId}/vault/sharepoint-${sha256Of(bytes).slice(0, 16)}-${safe}`);
  const contentType = mimeOfName(file.name);
  await putObject(objectKey, bytes, contentType);
  await createDocument(ctx, {
    engagementId: io.engagementDbId,
    fileName: file.name,
    objectKey,
    category,
    contentType,
    sizeBytes: bytes.byteLength,
    sharedWithClient: false,
  });
  return { outcome: 'to_vault', message: `Filed in the documents vault under ${category}, for staff only.` };
}

/** The state of a paysheet, and where it came from; or why it is held. */
async function stateFor(ctx: AuthContext, io: EvidenceRouteIo, file: EvidenceRouteFile): Promise<{ code: string; from: string } | { held: string }> {
  const parts = file.path.split('/').filter(Boolean);
  const name = parts.pop() ?? file.name;
  const named = stateFromNames([name, ...parts.reverse()]);
  const batches = await listBatches(ctx, { engagementId: io.engagementDbId });
  const states = [...new Set(batches.map((b) => b.stateCode))];
  if (named) {
    if (states.length && !states.includes(named)) {
      const theirs = states.map((s) => stateByCode(s)?.name ?? s).join(', ');
      return {
        held: `Held: the folder or file name points to ${stateByCode(named)?.name ?? named}, but this client's labour registers are for ${theirs}. Check the state and file it by hand.`,
      };
    }
    return { code: named, from: 'the folder name' };
  }
  if (states.length) return { code: batches[0]!.stateCode, from: "the client's latest registers" };
  const row = await getEngagementById(ctx, io.engagementDbId);
  if (row) {
    const state = checklistStateFromRow(row);
    const office = resolveRegisteredOfficeResponses(state['pre-6']?.responses ?? {}, state['pre-8']?.responses ?? {}, state['pre-14']?.responses ?? {});
    const value = office[REGISTERED_OFFICE_STATE_FIELD_ID];
    const code = stateCodeOfName(typeof value === 'string' ? value : null);
    if (code) return { code, from: 'the registered office' };
  }
  return { held: 'Held: no state was found in the folder names, the client has no labour registers yet, and the registered office has no state. File it by hand.' };
}

/** Files an Excel or CSV paysheet as its month's paysheet in the labour registers. */
async function toRegisters(ctx: AuthContext, io: EvidenceRouteIo, file: EvidenceRouteFile, bytes: Uint8Array, month: string | null): Promise<EvidenceRouteResult> {
  if (!month) return { outcome: 'held', message: 'Held: no month was found in the folder or file name. File it by hand.' };
  const state = await stateFor(ctx, io, file);
  if ('held' in state) return { outcome: 'held', message: state.held };
  const stateName = stateByCode(state.code)?.name ?? state.code;
  const period = { periodFrom: `${month}-01`, periodTo: lastDayOf(month) };
  let batch: Awaited<ReturnType<typeof openBatch>>;
  try {
    batch = await openBatch(ctx, { engagementId: io.engagementDbId, stateCode: state.code, ...period });
  } catch (error) {
    if (error instanceof LabourBatchRefused) return { outcome: 'held', message: `Held: ${error.message}` };
    throw error;
  }
  if (!batch) return { outcome: 'error', message: 'This project is not available.' };
  if (batch.markedReadyAt) return { outcome: 'held', message: `Held: the ${monthLabel(month)} registers for ${stateName} are closed. Reopen the inputs to add it.` };
  const sha256 = sha256Of(bytes);
  const current = (await listUploads(ctx, batch.id)).find((u) => u.slot === 'paysheet');
  if (current) {
    if (current.sha256 === sha256) return { outcome: 'to_registers', message: `Already the paysheet of ${monthLabel(month)} for ${stateName}.` };
    return { outcome: 'held', message: `Held: ${monthLabel(month)} for ${stateName} already has a paysheet (${current.fileName}), so this file was not filed over it.` };
  }
  try {
    await ingestRegisterUpload(ctx, { batch, slot: 'paysheet', bytes, fileName: file.name, fromSharepoint: true });
  } catch (error) {
    if (error instanceof RegisterUploadRefused) return { outcome: 'held', message: `Held: ${error.message}` };
    throw error;
  }
  return { outcome: 'to_registers', message: `Filed as the paysheet of ${monthLabel(month)} for ${stateName} in the labour registers (state from ${state.from}).` };
}

/**
 * Applies a file's routes as `ctx`. A file gone from SharePoint is an `error`; a file over 15 MB
 * is `too_large`; any other Graph failure is thrown, so the run stops and can be resumed.
 */
export async function applyEvidenceRoutes(ctx: AuthContext, file: EvidenceRouteFile, io: EvidenceRouteIo): Promise<EvidenceRouteResult> {
  if (!file.routes.length) return { outcome: 'error', message: 'The file has nowhere to go.' };
  if (file.size > EVIDENCE_COPY_LIMIT_BYTES) return { outcome: 'too_large', message: 'The file is over the 15 MB limit, so it is not copied.' };
  let bytes: Uint8Array;
  try {
    bytes = await io.download(file.itemId, EVIDENCE_COPY_LIMIT_BYTES);
  } catch (error) {
    const status = statusOf(error);
    if (status === 413) return { outcome: 'too_large', message: 'The file is over the 15 MB limit now, so it is not copied.' };
    if (status === 404) return { outcome: 'error', message: 'The file is no longer in SharePoint. Crawl again.' };
    throw error;
  }
  const results: EvidenceRouteResult[] = [];
  for (const route of file.routes) {
    try {
      results.push(route.to === 'vault' ? await toVault(ctx, io, file, bytes, route.category) : await toRegisters(ctx, io, file, bytes, route.month));
    } catch (error) {
      console.warn('[evidence-routes] copy failed', route.to, error instanceof Error ? error.name : 'error');
      results.push({ outcome: 'error', message: `Not filed: ${error instanceof Error ? error.message.slice(0, 200) : 'the copy failed'}.` });
    }
  }
  const rank: Record<EvidenceRouteResult['outcome'], number> = { error: 0, held: 1, too_large: 2, to_registers: 3, to_vault: 4 };
  const worst = [...results].sort((a, b) => rank[a.outcome] - rank[b.outcome])[0]!;
  return { outcome: worst.outcome, message: results.map((r) => r.message).join(' ') };
}
