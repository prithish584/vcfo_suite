import { graphListChildren } from '@/lib/sharepoint/graph';
import {
  fyStartOfMonth,
  hasMonthWord,
  monthInFileName,
  parseFyName,
  parseHalfName,
  parseMonthName,
  parseQuarterName,
  halfEndOf,
  quarterEndOf,
  trackFromMonthOf,
} from './folder-periods';
import { evidenceUndatedAllowed } from './classify';
import {
  EVIDENCE_SKIP_LIST_MAX,
  type EvidenceCrawlResult,
  type EvidenceFile,
  type EvidenceListItem,
  type EvidenceRoot,
  type EvidenceSkip,
  type EvidenceSkipReason,
  type FolderLister,
} from './types';

/**
 * EVIDENCE CRAWL — lists a client's statutory proof files in SharePoint, metadata only (plan M4).
 *
 * `findEvidenceRoot` finds `<client>/*- VCFO/Statutory Payments & Filings` under the client folder.
 * `crawlEvidence` walks that folder and returns one flat list of files with the fields
 * `compliance_evidence_files` keeps. It reads no file bytes, so the Ask drop pipeline's 400-file
 * cap does not apply; its own limits only stop a runaway tree.
 *
 * Dated folders decide what is walked:
 *   - a financial-year folder ("5. FY 2026-27") is walked only when its year ends on or after the
 *     track-from month, so FY 2025-26 and older are never opened;
 *   - a month folder ("1.April", "04. Apr 2026") is walked only when its month is on or after the
 *     track-from month. A month folder without a year needs a financial-year folder above it;
 *   - a quarter or half-year folder inside a financial year is walked when it ends on or after the
 *     track-from month;
 *   - any other folder ("GST", "GSTR 3B", "Challans") is walked to find the dated folders inside.
 * A file is listed only inside a dated folder, or when its own name gives a month on or after the
 * track-from month. Everything left out is counted with a reason for the review screen.
 *
 * Pure apart from the injected `list`, which the caller backs with Graph (`graphListChildren`, which
 * already retries throttling and runs at most four requests at once) or a fake in tests.
 */

/** A folder lister backed by Graph, read with the person's own token. */
export function graphFolderLister(access: string, driveId: string): FolderLister {
  return (itemId) => graphListChildren(access, driveId, itemId);
}

export interface EvidenceRootRefusal {
  ok: false;
  reason: 'no_vcfo_folder' | 'no_statutory_folder';
  /** The folders that were looked at, for the person to pick one by hand. */
  candidates: string[];
}

/** Normalises a folder name for comparison: lower case, "&" as "and", letters and digits only. */
function key(name: string): string {
  return name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
}

/** "WebPT - VCFO", "Acme – VCFO", "Acumatica_VCFO", "VCFO". */
const VCFO_FOLDER = /(?:^|[-–—_\s])\s*vcfo\s*$/i;
/**
 * "Statutory Payments & Filings", "Statutory Compliances" and the small variations people type
 * (matched on `key`, so case, spaces and "&" do not matter).
 */
const STATUTORY_FOLDER = /^statutory(?:payments?(?:and)?)?(?:filings?|compliances?)$/;

/**
 * The evidence root under one client folder: the "Statutory Payments & Filings" folder inside the
 * client's "<name> - VCFO" folder. When the client folder holds several "- VCFO" folders, the first
 * one (in name order) that holds the statutory folder wins.
 */
export async function findEvidenceRoot(
  list: FolderLister,
  driveId: string,
  clientFolder: { id: string; name: string },
): Promise<({ ok: true } & EvidenceRoot) | EvidenceRootRefusal> {
  const children = (await list(clientFolder.id)).filter((c) => c.folder);
  const vcfo = children.filter((c) => VCFO_FOLDER.test(c.name.trim())).sort((a, b) => a.name.localeCompare(b.name));
  if (vcfo.length === 0) return { ok: false, reason: 'no_vcfo_folder', candidates: children.map((c) => c.name).sort() };
  const seen: string[] = [];
  for (const folder of vcfo) {
    const inside = (await list(folder.id)).filter((c) => c.folder);
    const statutory = inside.find((c) => STATUTORY_FOLDER.test(key(c.name)));
    if (statutory) {
      return {
        ok: true,
        driveId,
        itemId: statutory.id,
        name: statutory.name,
        path: `${clientFolder.name}/${folder.name}/${statutory.name}`,
        webUrl: statutory.webUrl ?? null,
      };
    }
    seen.push(...inside.map((c) => `${folder.name}/${c.name}`));
  }
  return { ok: false, reason: 'no_statutory_folder', candidates: seen.sort() };
}

export interface CrawlLimits {
  /** The most files listed; the crawl stops listing folders once it is reached. */
  maxFiles: number;
  /** The most folders listed. */
  maxFolders: number;
  /** How deep below the evidence root a folder may be. */
  maxDepth: number;
  /** How many folders are listed at once. Graph's own limit of four applies as well. */
  concurrency: number;
}

export const DEFAULT_CRAWL_LIMITS: CrawlLimits = { maxFiles: 5000, maxFolders: 2000, maxDepth: 10, concurrency: 4 };

export interface CrawlEvidenceInput {
  list: FolderLister;
  /** The evidence root to walk (from `findEvidenceRoot` or the project's stored root). */
  root: Pick<EvidenceRoot, 'driveId' | 'itemId'>;
  /** The first month the calendar tracks: "2026-04" or "2026-04-01". */
  trackFrom: string;
  limits?: Partial<CrawlLimits>;
}

/** What the folders above an item say about its period. */
interface FolderContext {
  fyStart: number | null;
  /** True once the item is inside a financial-year, quarter, half-year or month folder. */
  dated: boolean;
}

interface QueuedFolder {
  itemId: string;
  path: string;
  depth: number;
  ctx: FolderContext;
}

/** System files that are never proofs. */
const SYSTEM_FILE = /^(\.|~\$)|^(thumbs\.db|desktop\.ini|\.ds_store)$/i;

type FolderDecision = { walk: true; ctx: FolderContext } | { walk: false; reason: EvidenceSkipReason };

/** Whether to walk a folder, and what it adds to the context of the items inside it. */
export function decideFolder(name: string, ctx: FolderContext, trackFrom: string): FolderDecision {
  const from = trackFromMonthOf(trackFrom);
  const fromDay = `${from}-01`;

  const fy = parseFyName(name);
  if (fy !== null) {
    if (`${fy + 1}-03-31` < fromDay) return { walk: false, reason: 'before_track_from' };
    return { walk: true, ctx: { fyStart: fy, dated: true } };
  }

  const quarter = parseQuarterName(name);
  if (quarter !== null && ctx.fyStart !== null) {
    if (quarterEndOf(ctx.fyStart, quarter) < fromDay) return { walk: false, reason: 'before_track_from' };
    return { walk: true, ctx: { ...ctx, dated: true } };
  }
  const half = parseHalfName(name);
  if (half !== null && ctx.fyStart !== null) {
    if (halfEndOf(ctx.fyStart, half) < fromDay) return { walk: false, reason: 'before_track_from' };
    return { walk: true, ctx: { ...ctx, dated: true } };
  }

  const month = parseMonthName(name, ctx.fyStart);
  if (month !== null) {
    if (month < from) return { walk: false, reason: 'before_track_from' };
    return { walk: true, ctx: { fyStart: ctx.fyStart ?? fyStartOfMonth(month), dated: true } };
  }
  if (hasMonthWord(name)) return { walk: false, reason: 'month_without_year' };

  return { walk: true, ctx };
}

/** Whether a file is listed: inside a dated folder, or named with a month on or after track-from. */
function decideFile(item: EvidenceListItem, ctx: FolderContext, trackFrom: string, path: string): EvidenceSkipReason | null {
  if (!item.file || item.package || SYSTEM_FILE.test(item.name)) return 'not_a_file';
  if (ctx.dated) return null;
  const month = monthInFileName(item.name);
  if (month !== null) return month >= trackFromMonthOf(trackFrom) ? null : 'before_track_from';
  const fy = parseFyName(item.name);
  if (fy !== null) return `${fy + 1}-03-31` >= `${trackFromMonthOf(trackFrom)}-01` ? null : 'before_track_from';
  // Insurance is kept in the vault however it is dated (owner answer, 14 Dec 2026).
  return evidenceUndatedAllowed(path) ? null : 'undated';
}

/** Lists the evidence root's files that the calendar can use; see the module comment for the rules. */
export async function crawlEvidence(input: CrawlEvidenceInput): Promise<EvidenceCrawlResult> {
  const limits = { ...DEFAULT_CRAWL_LIMITS, ...input.limits };
  trackFromMonthOf(input.trackFrom);
  const files: EvidenceFile[] = [];
  const skipped: EvidenceSkip[] = [];
  let skippedCount = 0;
  let folders = 0;
  let truncated = false;

  const skip = (entry: EvidenceSkip) => {
    skippedCount += 1;
    if (skipped.length < EVIDENCE_SKIP_LIST_MAX) skipped.push(entry);
  };

  const queue: QueuedFolder[] = [{ itemId: input.root.itemId, path: '', depth: 0, ctx: { fyStart: null, dated: false } }];

  const visit = async (folder: QueuedFolder) => {
    folders += 1;
    const children = await input.list(folder.itemId);
    for (const child of children) {
      const path = folder.path ? `${folder.path}/${child.name}` : child.name;
      if (child.folder) {
        const decision = decideFolder(child.name, folder.ctx, input.trackFrom);
        if (decision.walk === false) skip({ path, type: 'folder', reason: decision.reason });
        else if (folder.depth + 1 > limits.maxDepth) skip({ path, type: 'folder', reason: 'too_deep' });
        else queue.push({ itemId: child.id, path, depth: folder.depth + 1, ctx: decision.ctx });
        continue;
      }
      const reason = decideFile(child, folder.ctx, input.trackFrom, path);
      if (reason) {
        skip({ path, type: 'file', reason });
        continue;
      }
      if (files.length >= limits.maxFiles) {
        truncated = true;
        skip({ path, type: 'file', reason: 'limit' });
        continue;
      }
      files.push({
        driveId: input.root.driveId,
        itemId: child.id,
        path,
        name: child.name,
        size: child.size ?? 0,
        lastModified: child.lastModifiedDateTime ?? null,
        cTag: child.cTag ?? child.eTag ?? null,
        webUrl: child.webUrl ?? null,
      });
    }
  };

  // Up to `concurrency` folders are listed at once. Each finished listing starts the next folders,
  // so the children of the first folder are listed side by side. The first error stops the crawl.
  await new Promise<void>((resolve, reject) => {
    let active = 0;
    let failed = false;
    const pump = () => {
      if (failed) return;
      while (active < limits.concurrency && queue.length > 0) {
        if (folders >= limits.maxFolders || files.length >= limits.maxFiles) {
          truncated = true;
          for (const left of queue.splice(0)) skip({ path: left.path, type: 'folder', reason: 'limit' });
          break;
        }
        active += 1;
        visit(queue.shift()!).then(
          () => {
            active -= 1;
            pump();
          },
          (error: unknown) => {
            failed = true;
            reject(error);
          },
        );
      }
      if (active === 0 && queue.length === 0) resolve();
    };
    pump();
  });

  files.sort((a, b) => a.path.localeCompare(b.path));
  return { files, skipped, skippedCount, folders, truncated };
}

