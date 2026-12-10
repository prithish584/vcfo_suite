import 'server-only';

import { createHash, randomUUID } from 'node:crypto';
import type { AuthContext } from '@/auth/guards';
import { createAskAttachment, listAskRunAttachments } from '@/db/repositories/ask-attachments';
import type { AskRunRow } from '@/db/repositories/ask-runs';
import { listSeenSharepointFiles, recordSharepointFileCopied } from '@/db/repositories/sharepoint-files-seen';
import { openClientsRoot, projectFolderLink, SharepointRefused } from '@/lib/sharepoint/client-folder';
import { DEFAULT_WALK_LIMITS, walkFolder, WHOLE_FOLDER_LIMITS } from '@/lib/sharepoint/folder';
import { graphDownload, graphListChildren } from '@/lib/sharepoint/graph';
import { byFetchPriority } from '@/lib/sharepoint/priority';
import { DROP_MAX_BYTES } from '@/lib/upload-limits';
import { putObject } from '@/storage/s3';
import { dropContentType, isZipName, safeFileName } from './extensions';
import type { DropFile, DropSharepointSource } from './types';
import { ZIP_ENTRY_MAX_BYTES } from './unzip';

/**
 * Copies one client's SharePoint folder into a drop. Each file becomes an `ask_attachments` row of
 * the run with its SharePoint path as `relative_path` (the client folder first), exactly as a
 * dropped folder does, so the drop's reader and sorter treat both the same. It reads as the person
 * who asked, with their own token, and only the folder linked to a project they can reach.
 *
 * A file that cannot be downloaded is left out with a reason rather than failing the drop; a refusal
 * for the whole folder (no token, no access) becomes a note for the closing message.
 *
 * A file an earlier fetch read and that did not change is not downloaded again, but it is not
 * forgotten either (PLAN M5): it joins the drop as a row with no bytes, marked `origin: 'stored'`,
 * and the read step takes its stored read, so the new card still carries its values.
 */

export const DOWNLOAD_FAILED = 'Left out: this file could not be downloaded from SharePoint.';
export const COPY_LABEL = 'Copying files from SharePoint';

/** Called before the first download and after each file, so the chat can show "12 of 50". */
export type PullProgress = (done: number, total: number) => Promise<void> | void;

/**
 * File names of documents a checklist upload field takes (KYC, the certificate, the resolution, the
 * NOC, a photograph). Such a file is copied again even when an earlier fetch read it, so the card can
 * attach it; its stored read is still reused by its bytes, so it costs no model call.
 */
export const ATTACHABLE_NAME =
  /(?:^|[^a-z])(?:pan|aadhaa?r|passport|driving|licen[cs]e|dl|utility|electricity|bill|photo|photograph|coi|certificate|incorporation|noc|no[ _-]*objection|resolution|br|kyc)(?:[^a-z]|$)/i;

export interface PullResult {
  copied: number;
  /** Attachments of files an earlier fetch read, copied again only so they can be attached (`ATTACHABLE_NAME`). */
  recopied?: string[];
  skipped: DropFile[];
  /** Files read in an earlier fetch, unchanged: their stored reads are used again. */
  stored?: DropFile[];
  note?: string;
}

export async function pullSharepointFiles(
  ctx: AuthContext,
  run: Pick<AskRunRow, 'id' | 'conversationId'>,
  source: DropSharepointSource,
  onProgress?: PullProgress,
  /** At most this many new files are copied, the most useful first (a read inside the web server). */
  opts: { maxFiles?: number } = {},
): Promise<PullResult> {
  let link;
  let root;
  try {
    link = await projectFolderLink(ctx, source.engagementId);
    if (!link) return { copied: 0, skipped: [], note: 'This project is no longer linked to a SharePoint folder, so I fetched nothing.' };
    root = await openClientsRoot(ctx);
  } catch (error) {
    if (error instanceof SharepointRefused) return { copied: 0, skipped: [], note: error.message };
    throw error;
  }
  if (root.driveId !== link.driveId) return { copied: 0, skipped: [], note: 'The SharePoint site changed since this project was linked. Please link its folder again.' };

  const { access, driveId } = root;
  const folderName = link.folderName || source.folderName;
  // A file an earlier fetch read, unchanged, is left out, so asking again moves on to the next files.
  const seen = await listSeenSharepointFiles(ctx, source.engagementId);
  // A file's tag is its content tag, or its entity tag when Graph gives no content tag.
  const readBefore = (item: { id: string; cTag?: string | null; eTag?: string | null }) => {
    const before = seen.get(item.id);
    const tag = item.cTag ?? item.eTag;
    return Boolean(before?.readKey && tag && before.cTag === tag);
  };
  // A document an upload field takes is copied again, so it can be attached (`ATTACHABLE_NAME`).
  const isSeen = (item: { id: string; name: string; cTag?: string }) => readBefore(item) && !ATTACHABLE_NAME.test(item.name.replace(/\.[a-z0-9]{1,5}$/i, ''));
  // A fill reads the whole folder at once; a plain fetch keeps the drop's 50 files.
  const limits = source.wholeFolder ? WHOLE_FOLDER_LIMITS : DEFAULT_WALK_LIMITS;
  const walked = await walkFolder((itemId) => graphListChildren(access, driveId, itemId), link.folderId, limits, isSeen);
  const seenNote = walked.alreadySeen > 0
    ? `${walked.alreadySeen} file${walked.alreadySeen === 1 ? ' was' : 's were'} read in an earlier fetch and did not change, so I used what I read then.`
    : undefined;
  const skipped: DropFile[] = walked.skipped.map((s) => ({
    attachmentId: `sharepoint:${s.itemId}`,
    path: `${folderName}/${s.path}`,
    size: s.size,
    status: 'skipped',
    reason: s.reason,
  }));
  const done = new Set((await listAskRunAttachments(ctx, run.id)).map((r) => r.relativePath));
  // The files read before: a row each, with no bytes, whose read step reuses the stored read.
  const stored: DropFile[] = [];
  for (const file of walked.seen) {
    const relativePath = `${folderName}/${file.path}`;
    const before = seen.get(file.itemId);
    if (done.has(relativePath) || !before) continue;
    const fileName = safeFileName(file.name);
    const attachment = await createAskAttachment(ctx, {
      kind: 'file',
      fileName,
      contentType: dropContentType(fileName),
      sizeBytes: file.size,
      s3Key: null,
      conversationId: run.conversationId,
      runId: run.id,
      relativePath,
    });
    if (!attachment?.id) continue;
    // The same bytes keep their stored read on the row (`recordSharepointFileCopied`).
    await recordSharepointFileCopied(ctx, source.engagementId, { itemId: file.itemId, cTag: file.cTag, sha256: before.sha256, path: relativePath, attachmentId: attachment.id });
    stored.push({ attachmentId: attachment.id, path: relativePath, size: file.size, status: 'queued', origin: 'stored' });
  }
  if (walked.files.length === 0 && walked.skipped.length === 0) {
    return { copied: 0, skipped, stored, note: seenNote ? `Nothing new in the SharePoint folder ${folderName}: ${seenNote}` : `The SharePoint folder ${folderName} has no files in it.` };
  }

  let copied = 0;
  const recopied: string[] = [];
  // A fill copies the most useful files first (KYC, Basic Data, Incorporation, Foreign Entity Docs).
  const ordered = source.wholeFolder ? byFetchPriority(walked.files) : walked.files;
  const capped = opts.maxFiles !== undefined && ordered.length > opts.maxFiles;
  const inOrder = capped ? ordered.slice(0, opts.maxFiles) : ordered;
  const capNote = capped
    ? `The folder has ${ordered.length} new files; I read the ${opts.maxFiles} most useful ones (KYC, basic data, incorporation papers first). Ask me to read the folder again for more.`
    : undefined;
  const total = inOrder.length;
  // A retry starts at the files an earlier try already copied.
  let handled = inOrder.filter((f) => done.has(`${folderName}/${f.path}`)).length;
  await onProgress?.(handled, total);
  for (const file of inOrder) {
    const relativePath = `${folderName}/${file.path}`;
    if (done.has(relativePath)) continue;
    let bytes: Buffer;
    try {
      bytes = await graphDownload(access, driveId, file.itemId, isZipName(file.name) ? DROP_MAX_BYTES : ZIP_ENTRY_MAX_BYTES);
    } catch (error) {
      console.error('[sharepoint] download failed', error instanceof Error ? error.message.slice(0, 200) : error);
      skipped.push({ attachmentId: `sharepoint:${file.itemId}`, path: relativePath, size: file.size, status: 'failed', reason: DOWNLOAD_FAILED });
      handled += 1;
      await onProgress?.(handled, total);
      continue;
    }
    const fileName = safeFileName(file.name);
    const contentType = dropContentType(fileName);
    const s3Key = `ask/attachments/${ctx.userId}/${randomUUID()}/${fileName}`;
    await putObject(s3Key, bytes, contentType);
    const attachment = await createAskAttachment(ctx, {
      kind: 'file',
      fileName,
      contentType,
      sizeBytes: bytes.length,
      s3Key,
      conversationId: run.conversationId,
      runId: run.id,
      relativePath,
    });
    if (attachment?.id) {
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      await recordSharepointFileCopied(ctx, source.engagementId, { itemId: file.itemId, cTag: file.cTag, sha256, path: relativePath, attachmentId: attachment.id });
      if (readBefore({ id: file.itemId, cTag: file.cTag })) recopied.push(attachment.id);
    }
    copied += 1;
    handled += 1;
    await onProgress?.(handled, total);
  }
  const note = [capNote, seenNote].filter(Boolean).join(' ');
  return { copied, skipped, stored, ...(recopied.length > 0 ? { recopied } : {}), ...(note ? { note } : {}) };
}
