import 'server-only';

import { randomUUID } from 'node:crypto';
import type { AuthContext } from '@/auth/guards';
import type { AnswerEnvelope } from '@/data/ask/schema';
import {
  createAskAttachment,
  getOwnAskAttachments,
  listAskRunAttachments,
  updateOwnAskAttachment,
  type AskAttachmentRow,
} from '@/db/repositories/ask-attachments';
import { listAskRunChangesets } from '@/db/repositories/ask-changesets';
import { appendAskMessage } from '@/db/repositories/ask-messages';
import { appendAskRunStep, askRunActor, claimStaleAskRun, touchInlineAskRun, updateAskRun, type AskRunRow } from '@/db/repositories/ask-runs';
import type { JsonValue } from '@/lib/ask/changeset/types';
import { inPool, readFile, readPaste, ReadRefused } from '@/lib/ask/data-router/read';
import { docTypeWords } from '@/lib/ask/data-router/targeted';
import type { ReadResult } from '@/lib/ask/data-router/types';
import { createRunContext, RUN_OVER_BUDGET_COPY, RunOverBudget } from '@/lib/ask/do/run-context';
import { maskIdentityNumbers, namesFromLabelledText, type KnownPerson } from '@/lib/ask/mask';
import { runInlineInTurn, startHeartbeat } from '@/lib/ask/inline-queue';
import { DROP_MAX_BYTES, DROP_MAX_FILES, FETCH_MAX_BYTES, FETCH_MAX_FILES, INLINE_FETCH_MAX_FILES } from '@/lib/upload-limits';
import { getObjectBuffer, putObject } from '@/storage/s3';
import { assembleDrop, type DropRead } from './assemble';
import { dropSummaryLine, NOT_READ_BUDGET, NOT_READ_STOPPED, STOPPED_WHILE_READING, stoppedFailLine } from './summary';
import { dropContentType, dropFileRefusal, isZipName, safeFileName } from './extensions';
import { ASK_DROP_EVENT, DROP_WORKFLOW, emptyDropState, type DropFile, type DropGroup, type DropState } from './types';
import { DEFAULT_UNZIP_LIMITS, unzipDrop, UnzipRefused } from './unzip';
import { COPY_LABEL, pullSharepointFiles } from './sharepoint-pull';
import { APP_COPY_LABEL, pullAppDocuments } from './app-docs-pull';
import { findCachedSharepointRead, markSharepointFileRead } from '@/db/repositories/sharepoint-files-seen';
import { checklistStateFromRow, getEngagementById } from '@/db/repositories/engagements';
import { byFetchPriority } from '@/lib/sharepoint/priority';
import { coerceOwnershipType } from '@/data/engagements';
import { coveredBy, everyTargetCovered, fillTargets } from './fill-targets';

/**
 * The drop job's work, one function per step: unpack the ZIPs, read each file, sort them into cards,
 * and write the closing message. `src/jobs/ask-drop.ts` runs each as an Inngest step, so a retry
 * repeats only the step that failed; `runAskDrop` runs them one after another when no Inngest is
 * reachable.
 *
 * Every step rebuilds the owner's AuthContext from the run (`askRunActor`) and reads and writes only
 * through repositories with it, so the job reaches exactly what the person could. Each step reads the
 * run's state fresh and writes it back, and a step that finds its work already done does nothing.
 *
 * What a file read is kept in storage beside the file (`reads/<attachment>.json`), never in the run
 * row or in Inngest's step results: the run row is masked, so it cannot carry an identity number to
 * the card, and step results leave our infrastructure. The stored read holds nothing the file itself
 * does not.
 */

export { ASK_DROP_EVENT, dropSummaryLine };


/** A drop run's state, with every field present. */
export function dropStateOf(run: Pick<AskRunRow, 'state'>): DropState {
  const raw = (run.state ?? null) as unknown as Partial<DropState> | null;
  return { ...emptyDropState(), ...(raw ?? {}) };
}

const asJson = (state: DropState) => state as unknown as JsonValue;

function readKey(ctx: AuthContext, runId: string, attachmentId: string): string {
  return `ask/attachments/${ctx.userId}/drops/${runId}/reads/${attachmentId}.json`;
}

/** The owner's context and the run, only for a drop the job may still work on. */
async function openDrop(runId: string): Promise<{ ctx: AuthContext; run: AskRunRow; state: DropState } | null> {
  const found = await askRunActor(runId);
  if (!found || found.run.workflow !== DROP_WORKFLOW) return null;
  if (found.run.status !== 'queued' && found.run.status !== 'running') return null;
  return { ...found, state: dropStateOf(found.run) };
}

function pathOf(row: AskAttachmentRow): string {
  if (row.kind === 'paste') return 'Pasted text';
  return row.relativePath?.trim() || row.fileName;
}

/** The folder a ZIP's entries are filed under: its own path without `.zip`. */
function zipFolder(zip: AskAttachmentRow): string {
  return pathOf(zip).replace(/\.zip$/i, '');
}

/**
 * Step 0, for a fetch only (PLAN M4). Copies the client folder's SharePoint files into the drop as
 * attachment rows, the same rows an upload makes, so every later step is the upload path unchanged,
 * and then adds the project's documents already in the app (`pullAppDocuments`). A file that is
 * already in the drop (same path) is not added again on a retry. Files left out are listed with a
 * reason, and kept by the unpack step. Files whose stored read is reused are listed here, marked
 * with their origin, so the sorting step takes only their values.
 */
/** How a drop runs: inside the web server (no Inngest) it reads a smaller part of a whole folder. */
export interface DropRunMode {
  inline?: boolean;
}

export async function dropPullStep(runId: string, mode: DropRunMode = {}): Promise<{ copied: number; skipped: number; app?: number } | null> {
  const open = await openDrop(runId);
  if (!open) return null;
  const { ctx, run } = open;
  let state = open.state;
  const source = state.source;
  if (!source || source.kind !== 'sharepoint') return { copied: 0, skipped: 0 };
  const readsSharepoint = source.sharepoint !== false && !source.pulled;
  const readsApp = Boolean(source.appDocs) && !source.appPulled;
  if (!readsSharepoint && !readsApp) return { copied: 0, skipped: 0 };
  if (run.status === 'queued') await updateAskRun(ctx, runId, { status: 'running' });
  const keyOf = (f: { attachmentId: string; path: string }) => `${f.attachmentId}|${f.path}`;
  const addFiles = (more: DropFile[]) => {
    const known = new Set(state.files.map(keyOf));
    return [...state.files, ...more.filter((f) => !known.has(keyOf(f)))];
  };
  let copied = 0;
  let skipped = 0;
  // A whole-folder fill notes what the checklist still lacks, so the read can stop once it has it all.
  if (source.wholeFolder && !state.fillTargets) {
    const project = await getEngagementById(ctx, source.engagementId).catch(() => null);
    if (project) state = { ...state, fillTargets: fillTargets(checklistStateFromRow(project), { subsidiary: coerceOwnershipType(project.ownershipType) === 'subsidiary' }) };
  }
  if (readsSharepoint) {
    const result = await pullSharepointFiles(
      ctx,
      run,
      source,
      async (done, total) => {
        await updateAskRun(ctx, runId, { state: asJson({ ...state, progress: { done, total, label: COPY_LABEL } }) });
      },
      mode.inline && source.wholeFolder ? { maxFiles: INLINE_FETCH_MAX_FILES } : {},
    );
    const notes = result.note ? [...(state.notes ?? []), maskIdentityNumbers(result.note)] : state.notes;
    state = {
      ...state,
      files: addFiles([...(result.stored ?? []), ...result.skipped]),
      ...(notes ? { notes } : {}),
      ...(result.recopied?.length ? { attachIfEmpty: result.recopied } : {}),
      source: { ...source, pulled: true },
    };
    copied = result.copied;
    skipped = result.skipped.length;
    await appendAskRunStep(ctx, runId, { kind: 'tool', name: 'sharepoint', label: 'Fetching from SharePoint', output: { copied: result.copied, reused: result.stored?.length ?? 0, skipped: result.skipped.length } });
  }
  let app: number | undefined;
  if (readsApp) {
    await updateAskRun(ctx, runId, { state: asJson({ ...state, progress: { done: 0, total: 0, label: APP_COPY_LABEL } }) });
    const room = Math.max(0, (source.wholeFolder ? (mode.inline ? INLINE_FETCH_MAX_FILES : FETCH_MAX_FILES) : DROP_MAX_FILES) - copied);
    const result = await pullAppDocuments(ctx, run, source, { room });
    const notes = result.note ? [...(state.notes ?? []), maskIdentityNumbers(result.note)] : state.notes;
    state = { ...state, files: addFiles(result.files), ...(notes ? { notes } : {}), source: { ...(state.source ?? source), appPulled: true } };
    app = result.files.length;
    await appendAskRunStep(ctx, runId, { kind: 'tool', name: 'app_documents', label: 'Reading the documents in the app', output: { files: result.files.length, reused: result.reused } });
  }
  const next: DropState = { ...state, progress: { done: 0, total: 0, label: 'Reading…' } };
  await updateAskRun(ctx, runId, { state: asJson(next) });
  return { copied, skipped, ...(app !== undefined ? { app } : {}) };
}

/**
 * Step 1. Unpacks every ZIP of the drop into rows of its own (with `parent_id` and the path inside
 * the ZIP) within what is left of the drop's 50 files and 200 MB, then lists every file to read.
 * Returns the attachment ids still to read, in order, or null when the drop is not to be worked on.
 */
export async function dropUnpackStep(runId: string, mode: DropRunMode = {}): Promise<string[] | null> {
  const open = await openDrop(runId);
  if (!open) return null;
  const { ctx, run, state } = open;
  if (run.status === 'queued') await updateAskRun(ctx, runId, { status: 'running' });

  const rows = await listAskRunAttachments(ctx, runId);
  const zips = rows.filter((r) => !r.parentId && r.kind === 'file' && isZipName(r.fileName));
  const plain = rows.filter((r) => !r.parentId && !zips.includes(r));
  const used = { files: plain.length, bytes: plain.reduce((sum, r) => sum + r.sizeBytes, 0) };
  const skipped: DropFile[] = [];
  // A whole-folder fetch for a fill has room for the whole folder; every other drop keeps 50 files.
  const whole = state.source?.kind === 'sharepoint' && state.source.wholeFolder === true;
  // Inside the web server a ZIP is unpacked in memory, so it keeps the drop's 200 MB whatever the fetch.
  const maxFiles = whole ? (mode.inline ? INLINE_FETCH_MAX_FILES : FETCH_MAX_FILES) : DROP_MAX_FILES;
  const maxBytes = whole && !mode.inline ? FETCH_MAX_BYTES : DROP_MAX_BYTES;

  for (const zip of zips) {
    const children = rows.filter((r) => r.parentId === zip.id);
    used.files += children.length;
    used.bytes += children.reduce((sum, r) => sum + r.sizeBytes, 0);
    if (zip.status !== 'uploaded') continue; // unpacked, or refused, on an earlier try
    const bytes = zip.s3Key ? await getObjectBuffer(zip.s3Key) : null;
    try {
      if (!bytes) throw new UnzipRefused('That ZIP file is no longer available. Please drop it again.');
      const { entries, skipped: zipSkipped } = unzipDrop(bytes, {
        ...DEFAULT_UNZIP_LIMITS,
        maxEntries: Math.max(0, maxFiles - used.files),
        maxTotalBytes: Math.max(0, maxBytes - used.bytes),
      });
      const done = new Set(children.map((c) => c.relativePath));
      const folder = zipFolder(zip);
      for (const entry of entries) {
        const relativePath = `${folder}/${entry.path}`;
        if (done.has(relativePath)) continue;
        const refusal = dropFileRefusal(entry.fileName);
        if (refusal) {
          skipped.push({ attachmentId: zip.id, path: relativePath, size: entry.data.length, status: 'skipped', reason: refusal });
          continue;
        }
        const fileName = safeFileName(entry.fileName);
        const contentType = dropContentType(fileName);
        const s3Key = `ask/attachments/${ctx.userId}/${randomUUID()}/${fileName}`;
        await putObject(s3Key, entry.data, contentType);
        await createAskAttachment(ctx, {
          kind: 'file',
          fileName,
          contentType,
          sizeBytes: entry.data.length,
          s3Key,
          conversationId: run.conversationId,
          runId,
          relativePath,
          parentId: zip.id,
        });
        used.files += 1;
        used.bytes += entry.data.length;
      }
      for (const skip of zipSkipped) skipped.push({ attachmentId: zip.id, path: `${folder}/${skip.path}`, size: 0, status: 'skipped', reason: skip.reason });
      await updateOwnAskAttachment(ctx, zip.id, { status: 'read', docType: 'zip' });
      await appendAskRunStep(ctx, runId, { kind: 'tool', name: 'unpack', label: 'Unpacking', output: { entries: entries.length, skipped: zipSkipped.length } });
    } catch (error) {
      const reason = error instanceof UnzipRefused ? error.message : 'This ZIP file could not be unpacked.';
      if (!(error instanceof UnzipRefused)) console.error('[ask-vcfo] unzip failed', maskIdentityNumbers(String(error)));
      await updateOwnAskAttachment(ctx, zip.id, { status: 'failed', error: reason });
      skipped.push({ attachmentId: zip.id, path: pathOf(zip), size: zip.sizeBytes, status: 'failed', reason });
    }
  }

  // The file list: every file but the unpacked ZIPs themselves, keeping what an earlier try learnt.
  // Keyed on the masked path, because the stored state is masked.
  const keyOf = (f: { attachmentId: string; path: string }) => `${f.attachmentId}|${maskIdentityNumbers(f.path)}`;
  const known = new Map(state.files.map((f) => [keyOf(f), f]));
  const fresh = await listAskRunAttachments(ctx, runId);
  const files: DropFile[] = [];
  for (const row of fresh) {
    if (row.kind === 'file' && isZipName(row.fileName) && !row.parentId) continue;
    const path = pathOf(row);
    const before = known.get(keyOf({ attachmentId: row.id, path }));
    if (before) {
      files.push(before);
      continue;
    }
    const refusal = row.kind === 'file' ? dropFileRefusal(row.fileName) : null;
    files.push({ attachmentId: row.id, path, size: row.sizeBytes, status: refusal ? 'skipped' : 'queued', ...(refusal ? { reason: refusal } : {}) });
  }
  for (const skip of skipped) if (!known.has(keyOf(skip))) files.push(skip);
  const listed = new Set(files.map(keyOf));
  for (const before of state.files) if (!listed.has(keyOf(before))) files.push(before);

  // A whole-folder fill reads the free files first (reads stored from an earlier fetch), then the
  // most useful by name and folder (KYC, Basic Data, Incorporation, Foreign Entity Docs).
  const queued = files.filter((f) => f.status === 'queued');
  const ordered = whole ? [...queued.filter((f) => f.origin), ...byFetchPriority(queued.filter((f) => !f.origin))] : queued;
  const toRead = ordered.map((f) => f.attachmentId);
  const total = files.filter((f) => f.status !== 'skipped' && f.status !== 'failed').length;
  const next: DropState = { ...state, files, progress: { done: total - toRead.length, total, label: toRead.length > 0 ? 'Reading…' : 'Sorting…' } };
  await updateAskRun(ctx, runId, { state: asJson(next) });
  return toRead;
}

/** The stored read of the same bytes on this project, marked as not made by the model this time. */
async function cachedSharepointRead(ctx: AuthContext, engagementId: string, attachmentId: string): Promise<ReadResult | null> {
  try {
    const key = await findCachedSharepointRead(ctx, engagementId, attachmentId);
    const stored = key ? await getObjectBuffer(key) : null;
    if (!stored) return null;
    const read = JSON.parse(stored.toString('utf8')) as ReadResult;
    // An empty read (a scan the reader could not see, a refused page) is read again, never reused.
    if (!read.values?.length) return null;
    return { ...read, usedModel: false };
  } catch (error) {
    // A missing or broken stored read only means the file is read again.
    console.error('[ask-vcfo] cached read unavailable', error instanceof Error ? error.message.slice(0, 200) : error);
    return null;
  }
}

/** Why a whole-folder fill left a file unread. */
export const ALL_FOUND = 'Left out: the files read first already gave every empty field a value.';

/** At most this many files of a drop are read at once (PLAN M10). */
export const DROP_READ_PARALLEL = 3;

/** "Read 12 of 50 · 3 values from the board resolution". */
export function readProgressLabel(done: number, total: number, last?: { values: number; docType?: string } | null): string {
  const head = `Read ${done} of ${total}`;
  if (!last || last.values === 0) return head;
  const what = last.docType && last.docType !== 'other' && last.docType !== 'form' ? ` from the ${docTypeWords(last.docType)}` : '';
  return `${head} · ${last.values} value${last.values === 1 ? '' : 's'}${what}`;
}

/**
 * Step 2: reads these files, up to three at a time, with one budget and one metered provider for
 * the batch, and keeps each read beside its file. Each file's status, time and number of values are
 * written to the run as it finishes, one write at a time, so the chat's progress moves file by
 * file. A file of a fetch whose bytes this project already read reuses that read (no model call,
 * and no download: a SharePoint file read before has no bytes in the drop at all).
 */
export async function dropReadBatch(runId: string, attachmentIds: readonly string[]): Promise<Array<DropFile['status'] | null>> {
  const open = await openDrop(runId);
  if (!open) return attachmentIds.map(() => null);
  const { ctx, run, state } = open;
  const queued = attachmentIds.map((id) => state.files.find((f) => f.attachmentId === id && f.status === 'queued') ?? null);
  if (queued.every((f) => !f)) return attachmentIds.map((id) => state.files.find((f) => f.attachmentId === id)?.status ?? null);

  // A pasted text's labelled names are masked too; they are learnt before the first call, because
  // the masker is built once for the batch. Patterns (emails, phones, identity numbers) are masked
  // in every call whatever the source.
  const rows = await getOwnAskAttachments(ctx, attachmentIds.filter((_, i) => queued[i]));
  const pastes = new Map<string, Buffer>();
  const pastedNames: KnownPerson[] = [];
  for (const row of rows) {
    if (row.kind !== 'paste' || !row.s3Key) continue;
    const bytes = await getObjectBuffer(row.s3Key);
    if (!bytes) continue;
    pastes.set(row.id, bytes);
    pastedNames.push(...namesFromLabelledText(bytes.toString('utf8')));
  }
  const runCtx = createRunContext({ ctx, run, now: new Date(), people: () => pastedNames });
  const project = state.source?.kind === 'sharepoint' ? state.source.engagementId : null;

  // Writes go one after another, each with the state as it is now.
  let writes: Promise<void> = Promise.resolve();
  const write = () => {
    const snapshot = asJson({ ...state, files: state.files.map((f) => ({ ...f })) });
    writes = writes.then(() => updateAskRun(ctx, runId, { state: snapshot }).then(() => undefined));
    return writes;
  };
  // A drop picked up again after a restart says so beside its progress.
  const resumed = state.interrupted && !state.interrupted.finishing ? ' (carried on after a restart)' : '';
  const record = (file: DropFile, patch: Partial<DropFile>, flags: Partial<DropState> = {}, last?: { values: number; docType?: string }) => {
    delete file.reading;
    Object.assign(file, patch);
    Object.assign(state, flags);
    const total = state.progress.total;
    const done = Math.min(state.progress.done + 1, total);
    state.progress = { ...state.progress, done, label: `${readProgressLabel(done, total, last)}${resumed}` };
    return write();
  };

  const readOne = async (index: number): Promise<DropFile['status'] | null> => {
    const attachmentId = attachmentIds[index]!;
    const file = queued[index];
    if (!file) return state.files.find((f) => f.attachmentId === attachmentId)?.status ?? null;
    const started = Date.now();
    if (runCtx.spentTokens() >= run.budgetTokens) {
      await record(file, { status: 'skipped', reason: NOT_READ_BUDGET }, { overBudget: true });
      return 'skipped';
    }
    // A whole-folder fill stops reading once every fact it lacked has a value from the files read first.
    if (everyTargetCovered(state.fillTargets, state.covered)) {
      await record(file, { status: 'skipped', reason: ALL_FOUND });
      return 'skipped';
    }
    const attachment = rows.find((r) => r.id === attachmentId);
    // The checkpoint before the read: if the server stops now, the recovery knows which file it was on.
    file.reading = true;
    await write();
    try {
      if (!attachment) throw new ReadRefused('That file is no longer available. Please drop it again.');
      const cached = project && attachment.kind === 'file' ? await cachedSharepointRead(ctx, project, attachmentId) : null;
      let result: ReadResult;
      if (cached) result = cached;
      else {
        const bytes = attachment.kind === 'paste' ? (pastes.get(attachmentId) ?? null) : attachment.s3Key ? await getObjectBuffer(attachment.s3Key) : null;
        if (!bytes) throw new ReadRefused('That file is no longer available. Please drop it again.');
        result = attachment.kind === 'paste' ? await readPaste(bytes.toString('utf8'), runCtx.deps) : await readFile({ fileName: attachment.fileName, data: bytes }, runCtx.deps);
      }
      const key = readKey(ctx, runId, attachmentId);
      await putObject(key, JSON.stringify(result), 'application/json');
      // Only a read that found values is kept for next time (owner taste pass): an empty one is retried.
      if (project && attachment.kind === 'file' && result.values.length > 0) await markSharepointFileRead(ctx, project, attachmentId, key);
      await updateOwnAskAttachment(ctx, attachmentId, { status: 'read', docType: result.docType, sensitive: result.sensitive });
      await appendAskRunStep(ctx, runId, { kind: result.usedModel ? 'model' : 'tool', name: 'read', label: cached ? 'Reading (stored)' : 'Reading', output: { path: file.path, docType: result.docType, values: result.values.length, ms: Date.now() - started } });
      const found = state.fillTargets ? { covered: coveredBy(state.covered, result.values) } : {};
      await record(file, { status: 'read', docType: result.docType, ms: Date.now() - started, values: result.values.length }, found, { values: result.values.length, docType: result.docType });
      return 'read';
    } catch (error) {
      if (error instanceof RunOverBudget) {
        await record(file, { status: 'skipped', reason: NOT_READ_BUDGET }, { overBudget: true });
        return 'skipped';
      }
      const known = error instanceof ReadRefused;
      if (!known) console.error('[ask-vcfo] drop read failed', maskIdentityNumbers(error instanceof Error ? (error.stack ?? error.message) : String(error)));
      const reason = maskIdentityNumbers(known ? error.message : 'This file could not be read.');
      if (attachment) await updateOwnAskAttachment(ctx, attachmentId, { status: 'failed', error: reason });
      await record(file, { status: 'failed', reason, ms: Date.now() - started });
      return 'failed';
    }
  };

  const settled = await inPool(attachmentIds.map((_, i) => i), DROP_READ_PARALLEL, readOne);
  await writes;
  await runCtx.recordUsage();
  await runCtx.close('running', { state: asJson(state) });
  return settled.map((r) => (r.status === 'fulfilled' ? r.value : 'failed'));
}

/** Step 2 for one file: a batch of one. */
export async function dropReadStep(runId: string, attachmentId: string): Promise<DropFile['status'] | null> {
  return (await dropReadBatch(runId, [attachmentId]))[0] ?? null;
}

/**
 * What was read from each of these files, from storage. A file whose stored read is gone is marked
 * failed in place, so the caller's state says so.
 */
export async function loadDropReads(ctx: AuthContext, runId: string, files: DropFile[]): Promise<DropRead[]> {
  const readFiles = files.filter((f) => f.status === 'read');
  const rows = await getOwnAskAttachments(ctx, readFiles.map((f) => f.attachmentId));
  const reads: DropRead[] = [];
  for (const file of readFiles) {
    const attachment = rows.find((r) => r.id === file.attachmentId);
    const stored = attachment ? await getObjectBuffer(readKey(ctx, runId, file.attachmentId)) : null;
    if (!attachment || !stored) {
      Object.assign(file, { status: 'failed', reason: 'What was read from this file is no longer available. Please drop it again.' });
      continue;
    }
    reads.push({ attachment: { id: attachment.id, kind: attachment.kind, fileName: attachment.fileName }, path: file.path, result: JSON.parse(stored.toString('utf8')) as ReadResult });
  }
  return reads;
}

/** Step 3. Sorts what was read into review cards, through `assembleDrop`. */
export async function dropAssembleStep(runId: string): Promise<{ groups: number; unplaced: number } | null> {
  const open = await openDrop(runId);
  if (!open) return null;
  const { ctx, run, state } = open;
  if (state.groups.length > 0 || state.unplaced.length > 0) return { groups: state.groups.length, unplaced: state.unplaced.length };
  const runCtx = createRunContext({ ctx, run, now: new Date() });

  // A retry after a part-way failure keeps the cards the earlier try made: their files count as
  // placed, and only the other files are sorted, onto those cards where the client already has one.
  const earlier = await listAskRunChangesets(ctx, runId);
  const onCard = new Map(earlier.flatMap((card) => card.attachmentIds.map((id) => [id, card.engagementId] as const)));
  const files = state.files.map((f) => (onCard.has(f.attachmentId) && f.status === 'read' ? { ...f, status: 'placed' as const, engagementId: onCard.get(f.attachmentId)! } : f));
  const seeded: DropGroup[] = earlier.map((card) => ({ engagementId: card.engagementId, companyName: card.companyName, changesetId: card.id }));
  const reads = (await loadDropReads(ctx, runId, files)).filter((read) => !onCard.has(read.attachment.id));

  let next: DropState = { ...state, files, ...(seeded.length > 0 ? { groups: seeded } : {}), progress: { ...state.progress, label: 'Sorting…' } };
  // A document already in the app, or a SharePoint file read before, gives its values only, and is
  // for the fetched project whatever its names say.
  const project = state.source?.kind === 'sharepoint' ? state.source.engagementId : null;
  const valuesOnly = new Set(files.filter((f) => f.origin).map((f) => f.attachmentId));
  const overrides = new Map(project ? [...valuesOnly].map((id) => [id, { engagementId: project }] as const) : []);
  try {
    const result = await assembleDrop({
      runCtx,
      conversationId: run.conversationId,
      instruction: state.instruction,
      page: state.page,
      reads,
      files,
      now: new Date(),
      ...(seeded.length > 0 ? { groups: seeded } : {}),
      ...(valuesOnly.size > 0 ? { valuesOnly } : {}),
      ...(state.attachIfEmpty?.length ? { attachIfEmpty: new Set(state.attachIfEmpty) } : {}),
      ...(overrides.size > 0 ? { overrides } : {}),
    });
    next = {
      ...next,
      files: result.files,
      groups: result.groups,
      unplaced: result.unplaced,
      // Keep the notes written before the read (why SharePoint was left out), so the person sees the real reason.
      notes: [...new Set([...(state.notes ?? []), ...result.notes.map(maskIdentityNumbers)])],
      ...(result.overBudget ? { overBudget: true } : {}),
    };
  } catch (error) {
    if (!(error instanceof RunOverBudget)) throw error;
    next = { ...next, overBudget: true, notes: [...(state.notes ?? []), RUN_OVER_BUDGET_COPY] };
  }
  await runCtx.recordUsage();
  await runCtx.close('running', { state: asJson(next) });
  return { groups: next.groups.length, unplaced: next.unplaced.length };
}

/**
 * The status a drop settles in. A drop with files still waiting for "Where should these go?" waits
 * for the reply even when it already made cards or ran over budget, because the reply is how those
 * files are placed (as `finalStatus` in run-context does for the chat); `state.overBudget` still
 * makes the summary list what was not read. The cards are open either way.
 */
export function dropStatus(state: DropState): string {
  if (state.unplaced.length > 0) return 'waiting_reply';
  if (state.overBudget) return 'over_budget';
  if (state.groups.length > 0) return 'waiting_approval';
  return state.files.some((f) => f.status === 'placed' || f.status === 'read' || f.status === 'skipped') ? 'done' : 'failed';
}

/** Step 4. Writes the closing message into the conversation and settles the run's status. */
export async function dropFinishStep(runId: string): Promise<{ status: string } | null> {
  const open = await openDrop(runId);
  if (!open) return null;
  const { ctx, run, state } = open;
  const status = dropStatus(state);
  const next: DropState = { ...state, progress: { ...state.progress, done: state.progress.total, label: 'Done' } };
  if (!next.answerMessageId && run.conversationId) {
    const text = dropSummaryLine(state, { role: ctx.role });
    const answer: AnswerEnvelope = {
      line: text,
      citations: [],
      actions: [],
      origin: 'work',
      depth: 'normal',
      runId,
      ...(state.groups[0] ? { changesetId: state.groups[0].changesetId } : {}),
    };
    const message = await appendAskMessage(ctx, run.conversationId, { sender: 'assistant', text, answer, origin: 'work', path: 'fixed_workflow' });
    if (message) next.answerMessageId = message.id;
  }
  // "Fetch ... and put it in the app": the fill the request asked for starts on the card now, before
  // the drop settles, so the chat reads the card and the fill line together when it reloads. It is
  // marked tried in the same write that settles the drop, so a retry does not start it twice.
  if (next.fillAfter && !next.fillAfter.started) {
    let fillRunId: string | null = null;
    try {
      const { fillAfterDrop } = await import('@/lib/ask/fill/after-fetch');
      fillRunId = (await fillAfterDrop(ctx, { conversationId: run.conversationId, state: next }))?.runId ?? null;
    } catch (error) {
      console.error('[ask-vcfo] fill after drop failed', runId, error instanceof Error ? error.message : String(error));
    }
    next.fillAfter = { ...next.fillAfter, started: true, ...(fillRunId ? { runId: fillRunId } : {}) };
  }
  const open_ = status === 'waiting_approval' || status === 'waiting_reply';
  await updateAskRun(ctx, runId, { status, state: asJson(next), ...(open_ ? {} : { finishedAt: new Date() }) });
  return { status };
}

/** The job steps of a drop, by the names the Inngest job gives them. */
export type DropStepName = 'sharepoint' | 'unpack' | 'read' | 'assemble' | 'finish';

/**
 * An error as one short masked line, "TypeError: x is not a function", for the run's `error` field
 * and the log. Identity numbers are masked, because an error message can quote a value.
 */
export function dropErrorLine(error: unknown): string {
  const name = error instanceof Error ? error.name || 'Error' : typeof error;
  const message = error instanceof Error ? error.message : String(error);
  return maskIdentityNumbers(`${name}: ${message}`).replace(/\s+/g, ' ').trim().slice(0, 500);
}

/**
 * Runs one step of the drop job; when it throws, the step's name is written into the run's state
 * before the error goes on, so `failAskDrop` (called later by the job's onFailure) can say where it
 * failed. A failure to write the name never hides the step's own error.
 */
export async function atDropStep<T>(runId: string, step: DropStepName, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    try {
      const found = await askRunActor(runId);
      if (found && found.run.workflow === DROP_WORKFLOW && (found.run.status === 'queued' || found.run.status === 'running')) {
        await updateAskRun(found.ctx, runId, { state: asJson({ ...dropStateOf(found.run), failedStep: step }) });
      }
    } catch (inner) {
      console.error('[ask-vcfo] drop step name not recorded', runId, step, dropErrorLine(inner));
    }
    throw error;
  }
}

const DROP_FAILED_LINE = 'Something went wrong while I was working through these files, so I stopped. Nothing was saved. Please try the drop again.';
const DROP_FAILED_WITH_CARD =
  'Something went wrong while I was working through these files, so I stopped. The card below holds what I had sorted before that. Nothing is saved until you accept it. Please try the drop again for the rest.';

/**
 * After the job gave up: the run is failed, and the person is told in the chat. The log line, the
 * run's `error` and its state carry the step that failed and the error's name and message (masked),
 * so the next failure can be diagnosed without the server's memory. A card the drop already made is
 * shown with the message, so the values it holds are not hidden.
 */
export async function failAskDrop(runId: string, error: unknown, chatLine?: string, step?: DropStepName): Promise<void> {
  const found = await askRunActor(runId);
  if (!found || found.run.workflow !== DROP_WORKFLOW) return;
  const { ctx, run } = found;
  if (run.status !== 'queued' && run.status !== 'running') return;
  const state = dropStateOf(run);
  const where = step ?? state.failedStep ?? 'unknown';
  const what = dropErrorLine(error);
  console.error('[ask-vcfo] drop failed', runId, `step=${where}`, what, maskIdentityNumbers(error instanceof Error ? (error.stack ?? '') : ''));
  state.failedStep = where;
  // Only the default failure shows a card; a stale run's own line stands alone.
  const card = chatLine ? null : ((await listAskRunChangesets(ctx, runId).catch(() => []))[0] ?? null);
  const text = chatLine ?? (card ? DROP_FAILED_WITH_CARD : DROP_FAILED_LINE);
  if (!state.answerMessageId && run.conversationId) {
    const message = await appendAskMessage(ctx, run.conversationId, {
      sender: 'assistant',
      text,
      answer: { line: text, citations: [], actions: [], origin: 'work', depth: 'normal', runId, ...(card ? { changesetId: card.id } : {}) },
      origin: 'work',
      path: 'fixed_workflow',
    });
    if (message) state.answerMessageId = message.id;
  }
  await updateAskRun(ctx, runId, { status: 'failed', error: `drop job failed in ${where}: ${what}`, state: asJson(state), finishedAt: new Date() });
}

/**
 * Inside the web server a drop reads one file at a time. Three at once held three files' bytes,
 * text and page pictures together in a 2 GB server that also answers every request, and a large
 * folder read restarted it in production (Dec 2026). One file at a time also checks the token
 * budget before every file.
 */
export const INLINE_READ_PARALLEL = 1;

/** The files to read, in batches of `size` (`DROP_READ_PARALLEL` for the job); each batch is one job step. */
export function readBatches(ids: readonly string[], size = DROP_READ_PARALLEL): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

/** The whole drop in this process, step after step, for when no Inngest is reachable. */
export async function runAskDrop(runId: string): Promise<{ status: string } | null> {
  const mode: DropRunMode = { inline: true };
  let step: DropStepName = 'sharepoint';
  try {
    await dropPullStep(runId, mode);
    step = 'unpack';
    const toRead = await dropUnpackStep(runId, mode);
    if (toRead === null) return null;
    step = 'read';
    for (const batch of readBatches(toRead, INLINE_READ_PARALLEL)) await dropReadBatch(runId, batch);
    step = 'assemble';
    await dropAssembleStep(runId);
    step = 'finish';
    return await dropFinishStep(runId);
  } catch (error) {
    await failAskDrop(runId, error, undefined, step).catch((inner) => console.error('[ask-vcfo] drop failure not recorded', inner));
    return { status: 'failed' };
  }
}

/**
 * Queues a drop on Inngest; when no Inngest is reachable (local dev, or cloud keys not yet set) it
 * runs in this process, so a drop never sits in "queued" for ever. The profile id is in the event
 * only for the job's one-drop-at-a-time-per-person concurrency key.
 */
export async function queueAskDrop(runId: string, opts: { profileId?: string } = {}): Promise<'queued' | 'inline'> {
  try {
    const { inngest } = await import('@/jobs/client');
    await inngest.send({ name: ASK_DROP_EVENT, data: { runId, ...(opts.profileId ? { profileId: opts.profileId } : {}) } });
    return 'queued';
  } catch (error) {
    console.warn('[ask-vcfo] inngest unavailable; running the drop inline', error);
    // One folder read per person at a time, as the Inngest job's concurrency key does.
    runInline(runId, opts.profileId, () => runAskDrop(runId));
    return 'inline';
  }
}

/**
 * Runs drop work in this process with a heartbeat, from the moment it is queued until it settles.
 * The first beat marks the run as inline before any step reads the state, so no step writes the
 * state back without the flag.
 */
function runInline(runId: string, profileId: string | undefined, work: () => Promise<unknown>): void {
  const heart = dropHeartbeat(runId);
  void runInlineInTurn(`drop:${profileId ?? runId}`, async () => {
    await heart.ready;
    return work();
  })
    .finally(heart.stop)
    // The work records its own failures; an unhandled rejection here would stop the whole server.
    .catch((error) => console.error('[ask-vcfo] inline drop work failed', error instanceof Error ? error.message.slice(0, 200) : error));
}

function dropHeartbeat(runId: string) {
  let ctx: AuthContext | null = null;
  return startHeartbeat(async () => {
    if (!ctx) {
      const found = await askRunActor(runId);
      if (!found) return false;
      ctx = found.ctx;
    }
    return touchInlineAskRun(ctx, runId);
  });
}

/** How often a drop inside the web server is picked up again after a restart before it is wrapped up. */
export const MAX_INLINE_RESUMES = 2;

/**
 * A drop that stopped part-way: the web server restarted under an inline read, or the run went
 * silent. Every file read so far is already checkpointed (its read in storage, its status in the
 * run's state), so nothing found is lost:
 *
 * - An inline drop is picked up again from the next unread file, at most `MAX_INLINE_RESUMES` times.
 *   Every step skips the work it finds done, so this is the same drop carrying on, not a new one.
 * - Otherwise (an Inngest run, or resumed too often), the files not reached are marked not read and
 *   what was read is put on a review card: "I read 17 of 63 files before the work stopped".
 *
 * The file being read when the server stopped is left out either way, because it may be what
 * stopped it. Only the request that claims the run (`claimStaleAskRun`) does this, so two polls
 * never recover it twice. Returns true when this call took the run.
 */
export async function recoverStaleDrop(runId: string, staleBefore: Date): Promise<boolean> {
  const found = await askRunActor(runId);
  if (!found || found.run.workflow !== DROP_WORKFLOW) return false;
  const { ctx, run } = found;
  if (run.status !== 'queued' && run.status !== 'running') return false;
  if (!(await claimStaleAskRun(ctx, runId, staleBefore))) return false;
  const state = dropStateOf(run);
  const { done, total } = state.progress;
  const before = state.interrupted;
  console.warn('[ask-vcfo] stopped drop recovered', runId, { done, total, inline: Boolean(state.inline), resumes: before?.resumes ?? 0 });
  // The wrap-up itself stopped: say so plainly rather than trying again.
  if (before?.finishing) {
    await failAskDrop(runId, new Error('stopped while wrapping up'), stoppedFailLine(before.done, before.total));
    return true;
  }
  const files = state.files.map((f): DropFile => {
    if (f.status !== 'queued' || !f.reading) return f;
    const { reading: _reading, ...rest } = f;
    return { ...rest, status: 'skipped', reason: STOPPED_WHILE_READING };
  });
  const resumes = before?.resumes ?? 0;
  const at = total > 0 ? `file ${done} of ${total}` : 'the start';
  if (state.inline && resumes < MAX_INLINE_RESUMES) {
    // The next beat marks it inline again; without the flag a run Inngest picks up is not judged by the inline clock.
    const next: DropState = {
      ...state,
      files,
      inline: false,
      interrupted: { done, total, resumes: resumes + 1 },
      progress: { ...state.progress, label: `This stopped at ${at} (the server restarted). Carrying on from the next file…` },
    };
    await updateAskRun(ctx, runId, { state: asJson(next) });
    await queueAskDrop(runId, { profileId: ctx.userId });
    return true;
  }
  const next: DropState = {
    ...state,
    files: files.map((f) => (f.status === 'queued' ? { ...f, status: 'skipped', reason: NOT_READ_STOPPED } : f)),
    interrupted: { done, total, resumes, finishing: true },
    progress: { ...state.progress, label: `This stopped at ${at}. Putting what I found on a card…` },
  };
  await updateAskRun(ctx, runId, { state: asJson(next) });
  // Sorting may ask the model, so it runs in the background like any drop step, not in the poll.
  runInline(runId, ctx.userId, () => wrapUpStoppedDrop(runId, done, total));
  return true;
}

/** Sorts what a stopped drop read into its cards and writes the closing message. */
async function wrapUpStoppedDrop(runId: string, done: number, total: number): Promise<void> {
  try {
    await dropAssembleStep(runId);
    await dropFinishStep(runId);
  } catch (error) {
    await failAskDrop(runId, error, stoppedFailLine(done, total)).catch((inner) => console.error('[ask-vcfo] drop failure not recorded', inner));
  }
}
