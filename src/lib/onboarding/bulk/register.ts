import type { OnboardingSteps } from '@/db/schema-onboarding';
import { START_POINT_LABEL, type StartPoint } from '@/lib/projects/start-point';
import { matchClientFolder } from '@/lib/sharepoint/match';
import type { BulkFolder } from './types';

/**
 * THE ONBOARDING REGISTER (client onboarding M5): every SharePoint client folder next to its
 * project, when one exists, with where its onboarding stands. Pure, so the server and the tests
 * build the same rows. The repository reads the projects (`onboarding-register.ts`); SharePoint is
 * read as the signed-in person; this file only puts the two side by side.
 */

/** The latest tracker or evidence import of a project. */
export interface RegisterImport {
  fileName: string | null;
  status: 'preview' | 'publishing' | 'published' | 'failed';
  createdAt: string;
  publishedAt: string | null;
}

/** One project as the register shows it. */
export interface RegisterProject {
  /** The app id of the engagement. */
  id: string;
  slug: string | null;
  companyName: string;
  stage: string;
  startPoint: StartPoint;
  complianceStartOn: string | null;
  leads: string[];
  managers: string[];
  sharepointFolderId: string | null;
  sharepointFolderName: string | null;
  onboarding: { status: 'in_progress' | 'live'; steps: OnboardingSteps; liveAt: string | null } | null;
  tracker: RegisterImport | null;
  evidence: RegisterImport | null;
  /** Evidence files the crawl attached to a filing, or used to set a filed date. */
  evidenceAttached: number;
  /** Evidence files the crawl saw in all. */
  evidenceFiles: number;
}

/**
 * How a folder and a project were paired:
 *  - linked     the project's stored SharePoint link names this folder;
 *  - name       the folder's name matches the project's company, but nothing is linked yet;
 *  - none       a folder with no project, or a project with no folder;
 *  - unchecked  SharePoint was not read, so only the project's stored link is known.
 */
export type RegisterMatch = 'linked' | 'name' | 'none' | 'unchecked';

export interface RegisterRow {
  key: string;
  folder: BulkFolder | null;
  match: RegisterMatch;
  project: RegisterProject | null;
}

/**
 * Folders and projects side by side. With folders, there is one row per folder, in name order, then
 * a row for each project that no folder holds. Without folders (no Microsoft 365 connection), there
 * is one row per project.
 */
export function mergeRegister(folders: readonly BulkFolder[] | null, projects: readonly RegisterProject[]): RegisterRow[] {
  const byCompany = (a: RegisterProject, b: RegisterProject) => a.companyName.localeCompare(b.companyName);
  if (folders === null) {
    return [...projects].sort(byCompany).map((p) => ({
      key: `project:${p.id}`,
      folder: p.sharepointFolderId ? { id: p.sharepointFolderId, name: p.sharepointFolderName ?? '' } : null,
      match: p.sharepointFolderId ? 'linked' : 'unchecked',
      project: p,
    }));
  }

  const folderIds = new Set(folders.map((f) => f.id));
  const onFolder = new Map<string, { project: RegisterProject; match: RegisterMatch }>();
  for (const p of projects) {
    if (p.sharepointFolderId && folderIds.has(p.sharepointFolderId) && !onFolder.has(p.sharepointFolderId)) {
      onFolder.set(p.sharepointFolderId, { project: p, match: 'linked' });
    }
  }
  const placed = new Set([...onFolder.values()].map((v) => v.project.id));
  // A project with no working link takes the one free folder its company name matches.
  const free = () => folders.filter((f) => !onFolder.has(f.id));
  for (const p of [...projects].sort(byCompany)) {
    if (placed.has(p.id) || (p.sharepointFolderId && folderIds.has(p.sharepointFolderId))) continue;
    const match = matchClientFolder(p.companyName, free());
    if (match.kind === 'one') {
      onFolder.set(match.folder.id, { project: p, match: 'name' });
      placed.add(p.id);
    }
  }

  const rows: RegisterRow[] = folders.map((f) => {
    const hit = onFolder.get(f.id);
    return { key: `folder:${f.id}`, folder: f, match: hit?.match ?? 'none', project: hit?.project ?? null };
  });
  for (const p of [...projects].sort(byCompany)) {
    if (placed.has(p.id)) continue;
    // A link to a folder that is not under Clients (moved, or out of this person's reach) still shows its name.
    const folder = p.sharepointFolderId ? { id: p.sharepointFolderId, name: p.sharepointFolderName ?? '' } : null;
    rows.push({ key: `project:${p.id}`, folder, match: folder ? 'linked' : 'none', project: p });
  }
  return rows;
}

/** A word and a tone for one cell; the view turns the tone into a chip colour. */
export type RegisterCell = { text: string; tone: 'ok' | 'warn' | 'bad' | 'prog' | 'idle' };

const IMPORT_WORD: Record<RegisterImport['status'], RegisterCell> = {
  preview: { text: 'In preview', tone: 'prog' },
  publishing: { text: 'Publishing', tone: 'prog' },
  published: { text: 'Published', tone: 'ok' },
  failed: { text: 'Failed', tone: 'bad' },
};

function stepCell(steps: OnboardingSteps | undefined, key: 'import' | 'evidence'): RegisterCell | null {
  const s = steps?.[key]?.status;
  if (s === 'done') return { text: 'Done', tone: 'ok' };
  if (s === 'skipped') return { text: 'Skipped', tone: 'idle' };
  return null;
}

const NONE: RegisterCell = { text: '—', tone: 'idle' };

/** The register's status cells for one row, in plain words. */
export function registerCells(row: RegisterRow): {
  phase: RegisterCell;
  trackFrom: string | null;
  tracker: RegisterCell;
  importStatus: RegisterCell;
  evidence: RegisterCell;
  live: RegisterCell;
} {
  const p = row.project;
  if (!p) {
    return { phase: NONE, trackFrom: null, tracker: NONE, importStatus: NONE, evidence: NONE, live: { text: 'No project', tone: 'idle' } };
  }
  const steps = p.onboarding?.steps;
  const tracker: RegisterCell = p.tracker
    ? { text: p.tracker.fileName || 'Found', tone: 'ok' }
    : steps?.import?.status === 'skipped'
      ? { text: 'Not used', tone: 'idle' }
      : { text: 'None yet', tone: 'idle' };
  const importStatus = p.tracker ? IMPORT_WORD[p.tracker.status] : stepCell(steps, 'import') ?? { text: 'Not started', tone: 'idle' };
  const evidence: RegisterCell =
    p.evidenceAttached > 0
      ? { text: `${p.evidenceAttached} attached`, tone: p.evidence?.status === 'failed' ? 'warn' : 'ok' }
      : p.evidence
        ? IMPORT_WORD[p.evidence.status]
        : stepCell(steps, 'evidence') ?? (p.evidenceFiles > 0 ? { text: `${p.evidenceFiles} found`, tone: 'prog' } : { text: 'Not started', tone: 'idle' });
  const live: RegisterCell = !p.onboarding
    ? { text: 'Not started', tone: 'idle' }
    : p.onboarding.status === 'live'
      ? { text: 'Live', tone: 'ok' }
      : { text: 'In progress', tone: 'prog' };
  return {
    phase: { text: START_POINT_LABEL[p.startPoint], tone: 'idle' },
    trackFrom: p.startPoint === 'incorporation' ? null : p.complianceStartOn,
    tracker,
    importStatus,
    evidence,
    live,
  };
}

export interface RegisterCounts {
  rows: number;
  folders: number;
  withProject: number;
  noProject: number;
  live: number;
  inProgress: number;
  notStarted: number;
}

export function registerCounts(rows: readonly RegisterRow[]): RegisterCounts {
  const out: RegisterCounts = { rows: rows.length, folders: 0, withProject: 0, noProject: 0, live: 0, inProgress: 0, notStarted: 0 };
  for (const r of rows) {
    if (r.folder && r.match !== 'unchecked') out.folders += 1;
    if (!r.project) {
      out.noProject += 1;
      continue;
    }
    out.withProject += 1;
    if (r.project.onboarding?.status === 'live') out.live += 1;
    else if (r.project.onboarding) out.inProgress += 1;
    else out.notStarted += 1;
  }
  return out;
}

/** Whether SharePoint was read as the person, and the reason when it was not. */
export type RegisterSharepoint = { state: 'ok'; folders: number } | { state: 'off'; code: string; message: string };

/** What `GET /api/onboarding/register` returns. */
export interface OnboardingRegister {
  rows: RegisterRow[];
  counts: RegisterCounts;
  sharepoint: RegisterSharepoint;
  /** Firm admins create projects in bulk; managers see the register only. */
  canCreate: boolean;
}
