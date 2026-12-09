import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { getOnboarding } from '@/db/repositories/engagement-onboarding';
import { findEvidenceRoot, graphFolderLister } from '@/lib/onboarding/evidence/crawl';
import { openClientsRoot, resolveProjectFolder, SharepointRefused } from '@/lib/sharepoint/client-folder';
import type { EvidenceListItem } from '@/lib/onboarding/evidence/types';
import { GraphError, graphDownload, graphItem, graphListChildren } from '@/lib/sharepoint/graph';
import { MAX_TRACKER_BYTES, isTrackerFileName } from './constants';

/**
 * The client's tracker workbook in SharePoint, for the onboarding import (client onboarding M3).
 * Reads only: it lists a folder and downloads one file with the person's own Microsoft 365 token,
 * so they see only what SharePoint lets them open. It never writes to SharePoint, and the bytes go
 * straight to the parser; nothing is saved to disk.
 *
 * Every call starts from `getOnboarding`, a scoped repository read, so a person reaches only the
 * projects they could open on screen.
 */

export interface TrackerCandidate {
  driveId: string;
  itemId: string;
  name: string;
  size: number | null;
  lastModified: string | null;
  webUrl: string | null;
}

export interface TrackerCandidates {
  /** The folder that was listed, for the page to name it. */
  folder: { name: string; path: string | null } | null;
  files: TrackerCandidate[];
  /** Why no folder could be listed, in words the page shows. */
  note: string | null;
}

/** A refusal the route shows as it is. */
export class TrackerSourceError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 | 502 = 400,
  ) {
    super(message);
    this.name = 'TrackerSourceError';
  }
}

/** Trackers first ("Compliance_WebPT_….xlsx"), then the newest. */
function byLikelyTracker(a: TrackerCandidate, b: TrackerCandidate): number {
  const score = (c: TrackerCandidate) => (/complian|tracker/i.test(c.name) ? 0 : 1);
  return score(a) - score(b) || (b.lastModified ?? '').localeCompare(a.lastModified ?? '') || a.name.localeCompare(b.name);
}

function candidatesOf(driveId: string, items: readonly EvidenceListItem[]): TrackerCandidate[] {
  return items
    .filter((item) => item.file && !item.folder && isTrackerFileName(item.name))
    .map((item) => ({
      driveId,
      itemId: item.id,
      name: item.name,
      size: item.size ?? null,
      lastModified: item.lastModifiedDateTime ?? null,
      webUrl: item.webUrl ?? null,
    }))
    .sort(byLikelyTracker);
}

function sourceError(error: unknown): TrackerSourceError {
  if (error instanceof TrackerSourceError) return error;
  if (error instanceof SharepointRefused) return new TrackerSourceError(error.message, 409);
  if (error instanceof GraphError) {
    if (error.status === 404) return new TrackerSourceError('That file is no longer in SharePoint.', 404);
    if (error.status === 413) return new TrackerSourceError('The file is larger than 10 MB, so it is not a compliance tracker.');
    if (error.status === 401 || error.status === 403) return new TrackerSourceError('Your Microsoft 365 account cannot open that file.', 409);
  }
  console.error('[onboarding-import] sharepoint read failed', error instanceof Error ? error.message.slice(0, 200) : error);
  return new TrackerSourceError('SharePoint did not answer just now. Please try again in a minute.', 502);
}

/**
 * The Excel files in the project's "Statutory Payments & Filings" folder: the evidence root set on
 * the onboarding page, else the one found under the project's linked client folder, else the
 * client folder itself.
 */
export async function listTrackerCandidates(ctx: AuthContext, engagementId: string): Promise<TrackerCandidates> {
  const state = await getOnboarding(ctx, engagementId);
  if (!state) throw new TrackerSourceError('This project is not available.', 404);
  try {
    const root = await openClientsRoot(ctx);
    const evidence = state.onboarding?.evidenceRoot;
    if (evidence?.itemId && evidence.driveId === root.driveId) {
      const items = await graphListChildren(root.access, root.driveId, evidence.itemId);
      return { folder: { name: evidence.path?.split('/').pop() || 'Evidence folder', path: evidence.path ?? null }, files: candidatesOf(root.driveId, items), note: null };
    }
    const project = await resolveProjectFolder(ctx, engagementId);
    if (project.kind !== 'linked') {
      return { folder: null, files: [], note: 'The project has no SharePoint folder linked yet. Link it on the project page, or upload the tracker from your computer.' };
    }
    const lister = graphFolderLister(project.root.access, project.root.driveId);
    const found = await findEvidenceRoot(lister, project.root.driveId, { id: project.link.folderId, name: project.link.folderName });
    if (found.ok) {
      const items = await lister(found.itemId);
      return { folder: { name: found.name, path: found.path }, files: candidatesOf(found.driveId, items), note: null };
    }
    const items = await lister(project.link.folderId);
    return {
      folder: { name: project.link.folderName, path: project.link.folderName },
      files: candidatesOf(project.root.driveId, items),
      note: 'No "Statutory Payments & Filings" folder was found, so the client folder was listed.',
    };
  } catch (error) {
    throw sourceError(error);
  }
}

/**
 * Downloads one tracker workbook the person picked. The file must sit in the firm's client
 * library (the drive `openClientsRoot` opens) and be an .xlsx of at most 10 MB.
 */
export async function downloadTrackerFile(
  ctx: AuthContext,
  engagementId: string,
  pick: { driveId: string; itemId: string },
): Promise<{ fileName: string; bytes: Uint8Array; source: { driveId: string; itemId: string } }> {
  const state = await getOnboarding(ctx, engagementId);
  if (!state) throw new TrackerSourceError('This project is not available.', 404);
  try {
    const root = await openClientsRoot(ctx);
    if (pick.driveId !== root.driveId) throw new TrackerSourceError('Pick the tracker from the client folders in SharePoint.');
    const item = await graphItem(root.access, root.driveId, pick.itemId);
    if (!item.file || item.folder) throw new TrackerSourceError('That is a folder, not a file.');
    if (!isTrackerFileName(item.name)) throw new TrackerSourceError('Pick the tracker saved as an .xlsx file.');
    if ((item.size ?? 0) > MAX_TRACKER_BYTES) throw new TrackerSourceError('The file is larger than 10 MB, so it is not a compliance tracker.');
    const bytes = await graphDownload(root.access, root.driveId, item.id, MAX_TRACKER_BYTES);
    return { fileName: item.name, bytes: new Uint8Array(bytes), source: { driveId: root.driveId, itemId: item.id } };
  } catch (error) {
    throw sourceError(error);
  }
}
