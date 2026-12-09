import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { getOnboarding } from '@/db/repositories/engagement-onboarding';
import { connectionsPath } from '@/lib/connections/paths';
import { openClientsRoot, resolveProjectFolder, SharepointRefused } from '@/lib/sharepoint/client-folder';
import { GraphError, graphDownload, graphItem, graphListChildren } from '@/lib/sharepoint/graph';
import { findEvidenceRoot, graphFolderLister, type EvidenceRootRefusal } from './crawl';
import type { EvidenceRoot, FolderLister } from './types';

/**
 * The SharePoint side of the evidence step (plan M4). Reads only: it lists folders and downloads
 * files with the person's own Microsoft 365 token, so they reach only what SharePoint lets them
 * open. It never writes to SharePoint, and downloaded bytes stay in memory.
 *
 *   findProjectEvidenceRoot  the "Statutory Payments & Filings" folder under the project's linked
 *                            client folder (`resolveProjectFolder` links it when one folder matches).
 *   listEvidenceFolders      the folders inside one folder, for a person to pick the root by hand.
 *   checkEvidenceRoot        a picked folder, checked to be a folder in the firm's client library.
 *   openEvidenceSource       the folder lister and file reader a crawl or an apply uses, as the
 *                            person who started it. A token that cannot refresh is a refusal that
 *                            says "reconnect Microsoft 365".
 *
 * Every person-facing call starts from `getOnboarding`, a scoped repository read, so a person
 * reaches only the projects they could open on screen.
 */

/** A refusal the route and the job show as it is. `reconnect` asks the person to reconnect Microsoft 365. */
export class EvidenceSourceError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 | 502 = 400,
    readonly reconnect = false,
  ) {
    super(message);
    this.name = 'EvidenceSourceError';
  }
}

export const RECONNECT_MESSAGE = 'Reconnect Microsoft 365 in Settings > Connections, then try again. The app reads SharePoint as you.';

/** Maps a SharePoint or Graph failure to a refusal with a sentence the page can show. */
export function evidenceSourceError(error: unknown): EvidenceSourceError {
  if (error instanceof EvidenceSourceError) return error;
  if (error instanceof SharepointRefused) {
    if (error.code === 'reconnect' || error.code === 'not_connected') return new EvidenceSourceError(RECONNECT_MESSAGE, 409, true);
    return new EvidenceSourceError(error.message, error.code === 'graph_failed' ? 502 : 409);
  }
  if (error instanceof GraphError) {
    if (error.status === 401) return new EvidenceSourceError(RECONNECT_MESSAGE, 409, true);
    if (error.status === 403) return new EvidenceSourceError('Your Microsoft 365 account cannot open that folder.', 409);
    if (error.status === 404) return new EvidenceSourceError('That folder is no longer in SharePoint. Find the evidence folder again.', 404);
  }
  console.error('[onboarding-evidence] sharepoint read failed', error instanceof Error ? error.message.slice(0, 200) : error);
  return new EvidenceSourceError('SharePoint did not answer just now. Please try again in a minute.', 502);
}

export interface EvidenceFolderEntry {
  id: string;
  name: string;
}

export type EvidenceRootFinding =
  | {
      kind: 'found';
      root: EvidenceRoot;
      clientFolder: EvidenceFolderEntry;
    }
  | {
      kind: 'not_found';
      /** Why the standard folder was not found, in words the page shows. */
      note: string;
      /** The client folder, where a person starts to pick the root by hand. */
      clientFolder: EvidenceFolderEntry;
      /** Folder paths that were looked at. */
      candidates: string[];
    }
  | {
      kind: 'no_client_folder';
      note: string;
    };

/** Settings > Connections for this person, where they reconnect Microsoft 365. */
export function reconnectHref(ctx: AuthContext): string {
  return connectionsPath(ctx.role);
}

async function reachableOnboarding(ctx: AuthContext, engagementId: string) {
  const state = await getOnboarding(ctx, engagementId);
  if (!state) throw new EvidenceSourceError('This project is not available.', 404);
  return state;
}

/**
 * The project's evidence root, found under its linked client folder: `<client>/*- VCFO/Statutory
 * Payments & Filings`. Nothing is stored; the route stores the root when the person keeps it.
 */
export async function findProjectEvidenceRoot(ctx: AuthContext, engagementId: string): Promise<EvidenceRootFinding> {
  await reachableOnboarding(ctx, engagementId);
  try {
    const project = await resolveProjectFolder(ctx, engagementId);
    if (project.kind !== 'linked') {
      return {
        kind: 'no_client_folder',
        note:
          project.match.kind === 'many'
            ? 'More than one SharePoint client folder matches this project. Link the right one on the project page first.'
            : 'No SharePoint client folder matches this project. Link it on the project page first.',
      };
    }
    const clientFolder = { id: project.link.folderId, name: project.link.folderName };
    const lister = graphFolderLister(project.root.access, project.root.driveId);
    const found = await findEvidenceRoot(lister, project.root.driveId, clientFolder);
    if (found.ok === true) {
      const { ok: _ok, ...root } = found as { ok: true } & EvidenceRoot;
      return { kind: 'found', root, clientFolder };
    }
    const refusal = found as EvidenceRootRefusal;
    return {
      kind: 'not_found',
      note:
        refusal.reason === 'no_vcfo_folder'
          ? `No "- VCFO" folder was found in ${clientFolder.name}. Pick the evidence folder by hand.`
          : `No "Statutory Payments & Filings" folder was found in ${clientFolder.name}. Pick the evidence folder by hand.`,
      clientFolder,
      candidates: refusal.candidates.slice(0, 50),
    };
  } catch (error) {
    throw evidenceSourceError(error);
  }
}

/** The folders inside one folder of the firm's client library, in name order, for a hand pick. */
export async function listEvidenceFolders(ctx: AuthContext, engagementId: string, folderId: string): Promise<EvidenceFolderEntry[]> {
  await reachableOnboarding(ctx, engagementId);
  try {
    const root = await openClientsRoot(ctx);
    const children = await graphListChildren(root.access, root.driveId, folderId);
    return children
      .filter((c) => c.folder)
      .map((c) => ({ id: c.id, name: c.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    throw evidenceSourceError(error);
  }
}

/**
 * A folder a person picked as the evidence root: it must be a folder in the firm's client library
 * (the drive `openClientsRoot` opens), so a root can never point at another drive.
 */
export async function checkEvidenceRoot(
  ctx: AuthContext,
  engagementId: string,
  pick: { itemId: string; path?: string | null },
): Promise<{ driveId: string; itemId: string; path: string }> {
  await reachableOnboarding(ctx, engagementId);
  try {
    const root = await openClientsRoot(ctx);
    const item = await graphItem(root.access, root.driveId, pick.itemId);
    if (!item.folder) throw new EvidenceSourceError('Pick a folder, not a file.');
    return { driveId: root.driveId, itemId: item.id, path: pick.path?.trim() || item.name };
  } catch (error) {
    throw evidenceSourceError(error);
  }
}

/** What a crawl or an apply reads SharePoint with. Tests pass a fake. */
export interface EvidenceSource {
  driveId: string;
  list: FolderLister;
  /** A file's bytes; a file over `maxBytes` is refused with a Graph 413. */
  download: (itemId: string, maxBytes: number) => Promise<Uint8Array>;
}

/**
 * The person's SharePoint reader for one evidence root. The root must sit in the firm's client
 * library. Throws an `EvidenceSourceError` with `reconnect` set when the person's Microsoft 365
 * token cannot be refreshed.
 */
export async function openEvidenceSource(actor: AuthContext, driveId: string | null): Promise<EvidenceSource> {
  try {
    const root = await openClientsRoot(actor);
    if (driveId && driveId !== root.driveId) {
      throw new EvidenceSourceError('The evidence folder is not in the firm\'s client folders. Find the evidence folder again.', 409);
    }
    return {
      driveId: root.driveId,
      list: graphFolderLister(root.access, root.driveId),
      download: async (itemId, maxBytes) => new Uint8Array(await graphDownload(root.access, root.driveId, itemId, maxBytes)),
    };
  } catch (error) {
    throw evidenceSourceError(error);
  }
}
