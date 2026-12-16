import 'server-only';

import { createHash } from 'node:crypto';
import {
  systemClaimMirror,
  systemFindMirroredCopy,
  systemLinkClientFolder,
  systemMirrorDone,
  systemMirrorNeedsFolder,
  systemMirrorRetryLater,
  systemMirrorSkipped,
  type MirrorJobProject,
  type MirrorJobRow,
} from '@/db/repositories/sharepoint-mirrors';
import { SHAREPOINT_MIRROR_AREAS, SHAREPOINT_UPLOAD_MAP, type SharepointMirrorArea } from '@/data/sharepoint-upload-map';
import { getObjectBuffer } from '@/storage/s3';
import { AppTokenError, resetAppToken, sharepointAppToken, sharepointMirrorEnabled } from './app-token';
import { sharepointConfig } from './config';
import {
  GRAPH_SIMPLE_UPLOAD_MAX_BYTES,
  GraphError,
  graphItemByPath,
  graphListChildren,
  graphSiteDrives,
  graphUploadFile,
  type DriveItem,
  type SiteDrive,
} from './graph';
import { libraryCandidates } from './library';
import { matchClientFolder } from './match';
import { mirrorPath, pickServiceFolder, servicesFor } from './mirror-path';

/**
 * One run of the SharePoint upload mirror for one outbox row (Dec 2026). It reads the file from S3
 * with the app's own Graph token, finds the client folder, picks the service and topic folders by
 * src/data/sharepoint-upload-map.ts and saves the file there. SharePoint renames on a clash, so
 * nothing already there is ever overwritten, and nothing is ever deleted.
 *
 * Every outcome is written on the row; this never throws, so a job or an inline run can call it
 * without a guard. The Graph and S3 calls come in `deps`, so tests run with a fake SharePoint.
 */

export interface MirrorGraph {
  siteDrives(access: string, hostname: string, sitePath: string): Promise<{ defaultId: string; drives: SiteDrive[] }>;
  itemByPath(access: string, driveId: string, path: string): Promise<DriveItem>;
  listChildren(access: string, driveId: string, itemId: string): Promise<DriveItem[]>;
  upload(access: string, driveId: string, parentItemId: string, relativePath: string, bytes: Uint8Array, contentType: string | null | undefined): Promise<DriveItem>;
}

export interface MirrorDeps {
  enabled(): boolean;
  token(): Promise<string>;
  forgetToken(): void;
  readObject(key: string): Promise<Buffer | null>;
  graph: MirrorGraph;
  claim: typeof systemClaimMirror;
  done: typeof systemMirrorDone;
  needsFolder: typeof systemMirrorNeedsFolder;
  skipped: typeof systemMirrorSkipped;
  retryLater: typeof systemMirrorRetryLater;
  findCopy: typeof systemFindMirroredCopy;
  linkFolder: typeof systemLinkClientFolder;
  /** The clients root lookup is kept this long, so 1,000 client folders are not listed per file. */
  now(): number;
}

/**
 * The real dependencies. Each one is called through a wrapper, so a module that only imports this
 * file (and a test that partly mocks one of these modules) never touches them at load time.
 */
export const mirrorDeps: MirrorDeps = {
  enabled: () => sharepointMirrorEnabled(),
  token: () => sharepointAppToken(),
  forgetToken: () => resetAppToken(),
  readObject: (key) => getObjectBuffer(key),
  graph: {
    siteDrives: (...a) => graphSiteDrives(...a),
    itemByPath: (...a) => graphItemByPath(...a),
    listChildren: (...a) => graphListChildren(...a),
    upload: (...a) => graphUploadFile(...a),
  },
  claim: (id) => systemClaimMirror(id),
  done: (...a) => systemMirrorDone(...a),
  needsFolder: (...a) => systemMirrorNeedsFolder(...a),
  skipped: (...a) => systemMirrorSkipped(...a),
  retryLater: (...a) => systemMirrorRetryLater(...a),
  findCopy: (...a) => systemFindMirroredCopy(...a),
  linkFolder: (...a) => systemLinkClientFolder(...a),
  now: () => Date.now(),
};

export type MirrorOutcome = 'off' | 'not_due' | 'done' | 'duplicate' | 'needs_folder' | 'skipped' | 'retry' | 'failed';

/** Cached clients root and its folder list: (drive, root id, folders, until). */
const ROOT_TTL_MS = 10 * 60 * 1000;
let rootCache: { driveId: string; rootId: string; folders: Array<{ id: string; name: string }>; until: number } | null = null;

/** Forgets the cached clients folder list (tests, and after a folder is linked by hand). */
export function resetMirrorRootCache(): void {
  rootCache = null;
}

class NeedsFolder extends Error {}

async function clientsRoot(access: string, deps: MirrorDeps): Promise<NonNullable<typeof rootCache>> {
  if (rootCache && rootCache.until > deps.now()) return rootCache;
  const cfg = sharepointConfig();
  if (!cfg) throw new NeedsFolder('SharePoint is not set up for VCFO Suite (SHAREPOINT_SITE_URL).');
  const site = await deps.graph.siteDrives(access, cfg.hostname, cfg.sitePath);
  for (const { driveId, path } of libraryCandidates(cfg.clientsPath, site)) {
    try {
      const root = await deps.graph.itemByPath(access, driveId, path);
      if (!root.folder) continue;
      const children = await deps.graph.listChildren(access, driveId, root.id);
      const folders = children.filter((c) => c.folder).map((c) => ({ id: c.id, name: c.name }));
      rootCache = { driveId, rootId: root.id, folders, until: deps.now() + ROOT_TTL_MS };
      return rootCache;
    } catch (error) {
      if (!(error instanceof GraphError && error.status === 404)) throw error;
    }
  }
  throw new NeedsFolder(`The Clients folder (${cfg.clientsPath}) was not found in SharePoint.`);
}

/** The project's client folder: the linked one, or the one folder whose name matches the company. */
async function clientFolder(access: string, row: MirrorJobRow, project: MirrorJobProject, deps: MirrorDeps): Promise<{ driveId: string; folderId: string; folderName: string }> {
  if (project.driveId && project.folderId) return { driveId: project.driveId, folderId: project.folderId, folderName: project.folderName ?? '' };
  const root = await clientsRoot(access, deps);
  const match = matchClientFolder(project.companyName, root.folders);
  if (match.kind === 'none') throw new NeedsFolder(`No SharePoint client folder matches "${project.companyName}". Link the folder on the project.`);
  if (match.kind === 'many') {
    const names = match.options.slice(0, 3).map((o) => o.name).join(', ');
    throw new NeedsFolder(`More than one SharePoint folder matches "${project.companyName}" (${names}). Link the right one on the project.`);
  }
  const link = { driveId: root.driveId, folderId: match.folder.id, folderName: match.folder.name };
  await deps.linkFolder(row.engagementId, link);
  return link;
}

function periodOf(row: MirrorJobRow): Date {
  if (row.periodDate) {
    const d = new Date(`${row.periodDate}T00:00:00Z`);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return row.createdAt;
}

/** A failure message a person can act on, without tokens or ids. */
function describe(error: unknown): string {
  if (error instanceof AppTokenError) return `Microsoft refused the app's sign-in (${error.code ?? error.status}). Check the Azure app secret and tenant.`;
  if (error instanceof GraphError) {
    if (error.status === 401 || error.status === 403) return 'SharePoint refused the app. The admin must grant Sites.Selected with Write on the site.';
    if (error.status === 413) return 'The file is too large for SharePoint upload.';
    if (error.status === 429 || error.status === 503 || error.status === 504) return 'SharePoint was busy. It will be tried again.';
    return `SharePoint answered ${error.status}.`;
  }
  return error instanceof Error ? error.message.slice(0, 200) : 'Unknown error';
}

/** Runs one row. Never throws. */
export async function mirrorOne(id: string, deps: MirrorDeps = mirrorDeps): Promise<MirrorOutcome> {
  if (!deps.enabled()) return 'off';
  let claimed: Awaited<ReturnType<MirrorDeps['claim']>>;
  try {
    claimed = await deps.claim(id);
  } catch (error) {
    console.error('[sharepoint-mirror] claim failed', id, error instanceof Error ? error.message.slice(0, 200) : error);
    return 'retry';
  }
  if (!claimed) return 'not_due';
  const { row, project } = claimed;
  try {
    if (project.isDemo) {
      await deps.skipped(row.id, 'Demo projects are not copied to SharePoint.');
      return 'skipped';
    }
    if (!SHAREPOINT_MIRROR_AREAS.includes(row.area as SharepointMirrorArea)) {
      await deps.skipped(row.id, `Unknown upload kind "${row.area}".`);
      return 'skipped';
    }
    const area = row.area as SharepointMirrorArea;
    const bytes = await deps.readObject(row.s3Key);
    if (!bytes) {
      await deps.skipped(row.id, 'The file is no longer in VCFO Suite.');
      return 'skipped';
    }
    if (bytes.byteLength === 0 || bytes.byteLength > GRAPH_SIMPLE_UPLOAD_MAX_BYTES) {
      await deps.skipped(row.id, bytes.byteLength === 0 ? 'The file is empty.' : 'The file is larger than 250 MB.');
      return 'skipped';
    }
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const access = await deps.token();
    const folder = await clientFolder(access, row, project, deps);

    let children: DriveItem[];
    try {
      children = await deps.graph.listChildren(access, folder.driveId, folder.folderId);
    } catch (error) {
      if (error instanceof GraphError && error.status === 404) {
        throw new NeedsFolder(`The linked SharePoint folder "${folder.folderName}" is gone. Link the folder again on the project.`);
      }
      throw error;
    }
    const folderNames = children.filter((c) => c.folder).map((c) => c.name);
    const services = servicesFor(area, row.detail?.form ?? null);
    let serviceFolder: DriveItem | null = null;
    let topicSiblings: string[] = folderNames;
    if (SHAREPOINT_UPLOAD_MAP[area].services.length > 0) {
      serviceFolder = pickServiceFolder(children.filter((c) => c.folder), services);
      topicSiblings = serviceFolder
        ? (await deps.graph.listChildren(access, folder.driveId, serviceFolder.id)).filter((c) => c.folder).map((c) => c.name)
        : [];
    }
    const label = row.label ?? (area === 'vault' ? row.detail?.category ?? null : null);
    const path = mirrorPath({ area, fileName: row.fileName, serviceFolder: serviceFolder?.name ?? null, topicSiblings, periodDate: periodOf(row), label });

    const copy = await deps.findCopy(row.engagementId, sha256, path.folder, row.id);
    if (copy) {
      await deps.done(row.id, { targetPath: copy.targetPath, driveId: copy.driveId, itemId: copy.itemId, webUrl: copy.webUrl, sha256, duplicateOf: copy.id });
      return 'duplicate';
    }
    const item = await deps.graph.upload(access, folder.driveId, folder.folderId, path.relative, bytes, row.contentType);
    const savedPath = `${path.folder}/${item.name || row.fileName}`;
    await deps.done(row.id, { targetPath: savedPath, driveId: folder.driveId, itemId: item.id, webUrl: item.webUrl ?? null, sha256 });
    return 'done';
  } catch (error) {
    if (error instanceof NeedsFolder) {
      await deps.needsFolder(row.id, error.message).catch(() => undefined);
      return 'needs_folder';
    }
    if (error instanceof GraphError && error.status === 401) deps.forgetToken();
    console.error('[sharepoint-mirror] copy failed', row.id, error instanceof Error ? error.message.slice(0, 200) : error);
    try {
      const status = await deps.retryLater(row.id, row.attempts, describe(error));
      return status === 'failed' ? 'failed' : 'retry';
    } catch {
      return 'retry';
    }
  }
}
