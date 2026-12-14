import 'server-only';

import { and, asc, desc, eq, ilike, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import type { AuthContext } from '@/auth/guards';
import { db } from '@/db/client';
import {
  complianceEvidenceFiles,
  complianceImports,
  complianceInstanceDetails,
  complianceInstanceProofs,
  complianceInstances,
  engagementOnboarding,
  profiles,
} from '@/db/schema';
import type { ComplianceEvidenceFileRow, ComplianceImportRecord, ComplianceImportStatus } from '@/db/schema-onboarding';
import { systemActorContext } from '@/db/repositories/actor-context';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { addFilingProof, upsertFilingDetails } from '@/db/repositories/client-compliances';
import { systemGenerateComplianceInstances } from '@/db/repositories/compliance';
import { markOnboardingStep } from '@/db/repositories/engagement-onboarding';
import { getEngagementById } from '@/db/repositories/engagements/read';
import type { EngagementDbRow } from '@/db/repositories/engagements/scope';
import { FilingStatusError, markFilingFiled } from '@/db/repositories/filing-status';
import { isAdminOrManager, isStaffRole } from '@/lib/auth';
import { obligationById } from '@/lib/compliance/obligations-seed';
import { parsePeriodKey, periodKeyForInstance } from '@/lib/compliance/period-key';
import {
  EVIDENCE_COPY_LIMIT_BYTES,
  chooseFiledDate,
  crawlOutcomeOf,
  detailsFromEvidence,
  isPdfName,
  megabytes,
  mimeOfName,
  proofKindOf,
  routePlanText,
  showIsoDay,
  webUrlWithoutIdentity,
  type EvidenceDateFile,
  type EvidenceExistingDetails,
  type FiledDateChoice,
} from '@/lib/onboarding/evidence/apply';
import { classifyEvidence } from '@/lib/onboarding/evidence/classify';
import { crawlEvidence } from '@/lib/onboarding/evidence/crawl';
import { extractFromPdf } from '@/lib/onboarding/evidence/extract';
import type { EvidenceSource } from '@/lib/onboarding/evidence/sharepoint';
import type { EvidenceFacts, EvidenceKind, EvidenceOutcome, EvidenceRoute, EvidenceSkip } from '@/lib/onboarding/evidence/types';
import { defaultTrackFrom } from '@/lib/projects/start-point';
import { appEngagementId, engagementDbId } from '@/lib/projects/legacy-engagement-ids';
import { todayIsoInIndia } from '@/lib/statutory-calendar/fy';

/**
 * COMPLIANCE EVIDENCE — a client's proof files in SharePoint (challans, acknowledgements, returns)
 * attached to the app's filing calendar (client onboarding M4, migration 0081). One
 * `compliance_imports` row of kind `evidence` per run, and one `compliance_evidence_files` row per
 * SharePoint file the crawl saw (one row per file per project, moved to the newest run).
 *
 * A run goes through these phases (`summary.phase`):
 *   listing   The evidence root is walked (metadata only, `crawlEvidence`), and each file is
 *             classified: `proposed`, `unmapped`, `skipped` (a working, or a month before the
 *             track-from month) or `too_large` (over 15 MB). Status `preview`.
 *   reading   Each proposed PDF is read for its numbers (`extractFromPdf`): challan CIN, payment
 *             date, amount, ARN, TRACES token, PF TRRN and the filing date. Status `preview`.
 *   review    Each proposed file is matched to its calendar filing by period key, with what the
 *             apply will do. A manager or admin leaves files out and approves the list.
 *   applying  After approval, per filing: `addFilingProof` copies each file into the app and keeps
 *             the SharePoint link; `upsertFilingDetails` fills an empty ARN and amount;
 *             `markFilingFiled` runs ONLY where the filing is not filed yet. A filing already
 *             filed on another date is a `conflict`, and its date is never overwritten. Status
 *             `publishing`.
 *   applied   Status `published`, and the onboarding step `evidence` is done.
 * Running it again is safe: a file already attached to a filing is found by the unique index on
 * (instance, SharePoint item) and is not copied twice.
 *
 * >>> ACCESS CONTROL <<<
 * A project is reachable only through `getEngagementById`, so admins see every project, managers
 * their own and project leads the ones they lead. Clients never see evidence.
 *   read, crawl, resume a crawl   staff who reach the project (`isStaffRole`), never a chat copy.
 *   approve, apply, resume apply  admins and managers (`isAdminOrManager`) who reach the project.
 *   mark the rest filed           admins and managers (owner answer 6).
 *
 * The crawl and the apply run as the person who started them, in steps (`systemEvidenceStep`),
 * from the `compliance-evidence-run` job or inline when Inngest is missing
 * (`src/jobs/compliance-evidence.ts`). The `system*` functions are the documented exception for
 * that job: they take the run id only, and rebuild the actor's AuthContext before any work
 * (`systemActorContext`), so SharePoint is read with that person's token and every filing write
 * goes through the scoped repositories as that person. Nothing here sends a message.
 */

// ---------------------------------------------------------------------------------------------
// Types the routes and the page read
// ---------------------------------------------------------------------------------------------

export type EvidencePhase = 'listing' | 'reading' | 'review' | 'applying' | 'applied';

/** `compliance_imports.summary` of an evidence run. */
export interface EvidenceRunSummary {
  phase: EvidencePhase;
  root: { driveId: string; itemId: string; path: string | null };
  /** The first month the calendar tracks, "2026-04-01". */
  trackFrom: string;
  startedBy: string;
  /** The person whose Microsoft 365 token the crawl reads with (who started or last resumed it). */
  crawlActorId: string;
  /** The last time a step wrote progress; a run quiet for ten minutes may be resumed. */
  at: string;
  crawl?: { folders: number; files: number; skippedCount: number; truncated: boolean; skipped: EvidenceSkip[]; finishedAt?: string };
  reading?: { done: number; total: number };
  approval?: { by: string; byId: string; at: string; files: number; excluded: number } | null;
  apply?: { startedAt: string; startedBy: string; calendarBuilt: boolean; processed: number; total: number; finishedAt?: string };
  counts?: Partial<Record<EvidenceOutcome, number>>;
  /** The part a failed run stopped in, so a resume carries on there. */
  failedIn?: 'crawl' | 'apply';
  /** The person's Microsoft 365 token could not be refreshed: the step asks them to reconnect. */
  reconnect?: boolean;
}

/** `compliance_evidence_files.extracted`: what was read from the file and the review's choices. */
export interface EvidenceExtracted {
  facts?: EvidenceFacts;
  /** When the text was read, and the content tag it was read at. */
  readAt?: string;
  readCTag?: string | null;
  pages?: number;
  textLength?: number;
  /** The file's SharePoint address, as Graph gave it. */
  webUrl?: string | null;
  /** The period the classification found, for the date checks. */
  periodStart?: string | null;
  periodEnd?: string | null;
  /** The classification's notes for the review. */
  notes?: string[];
  /** The filed date the review proposes from this file. */
  proposedFiledOn?: string | null;
  /** Left out at the review by a manager. */
  review?: { excluded: boolean; by: string; at: string } | null;
  /** Copies outside the filing calendar (the payroll import): the vault or the labour registers. */
  routes?: EvidenceRoute[];
}

export interface EvidenceFileView {
  id: string;
  path: string;
  name: string;
  size: number;
  kind: EvidenceKind | null;
  family: string | null;
  obligationId: string | null;
  obligationName: string | null;
  periodKey: string | null;
  /** The calendar's period label when the file is matched, else one read from the period key. */
  periodLabel: string | null;
  instanceId: string | null;
  instanceStatus: string | null;
  instanceFiledOn: string | null;
  facts: EvidenceFacts;
  proposedFiledOn: string | null;
  outcome: EvidenceOutcome;
  message: string | null;
  excluded: boolean;
  /** The file's SharePoint address, for a person to open it there. */
  webUrl: string | null;
}

export interface EvidenceRunView {
  id: string;
  engagementId: string;
  status: ComplianceImportStatus;
  phase: EvidencePhase;
  rootPath: string | null;
  trackFrom: string | null;
  createdAt: string;
  createdByName: string | null;
  publishedAt: string | null;
  publishedByName: string | null;
  error: string | null;
  reconnect: boolean;
  /** A crawl or apply that stopped (failed, or quiet for ten minutes) this person may resume. */
  canResume: boolean;
  crawl: EvidenceRunSummary['crawl'] | null;
  reading: EvidenceRunSummary['reading'] | null;
  approval: EvidenceRunSummary['approval'] | null;
  apply: EvidenceRunSummary['apply'] | null;
  counts: Partial<Record<EvidenceOutcome, number>>;
  files: EvidenceFileView[];
}

export interface EvidenceRunListItem {
  id: string;
  status: ComplianceImportStatus;
  phase: EvidencePhase;
  createdAt: string;
}

export interface EvidenceState {
  engagementId: string;
  /** The SharePoint folder the crawl reads, or null until it is found or picked. */
  root: { driveId: string; itemId: string; path: string | null } | null;
  /** The first month the calendar tracks, "2026-04-01". */
  trackFrom: string;
  /** Staff who reach the project set the root and crawl. */
  canEdit: boolean;
  /** Admins and managers approve, apply and mark the rest filed. */
  canPublish: boolean;
  runs: EvidenceRunListItem[];
  run: EvidenceRunView | null;
}

/** An evidence problem a route shows as it is, with its HTTP status. */
export class EvidenceError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409 = 400,
  ) {
    super(message);
    this.name = 'EvidenceError';
  }
}

/** Files whose text is read in one step of the reading phase. */
export const EVIDENCE_READ_CHUNK = 8;
/** Filings applied in one step of the apply. */
export const EVIDENCE_APPLY_GROUPS = 6;
/** A run that has not moved for this long is taken as stopped, and may be resumed. */
export const EVIDENCE_STALE_MS = 10 * 60_000;

/** The note owner answer 6 writes on a filing marked filed on its due date without proof. */
export const ASSUMED_FILED_NOTE = 'Assumed filed on the due date at onboarding; no proof found. Correct this if the real date differs.';
export const PROOF_NO_DATE_NOTE =
  'Proof attached at onboarding, but no filed date could be read from it. Assumed filed on the due date; correct this if the real date differs.';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------------------------

function mayEdit(ctx: AuthContext): boolean {
  return isStaffRole(ctx.role) && !ctx.chat;
}

function mayPublish(ctx: AuthContext): boolean {
  return isAdminOrManager(ctx.role) && !ctx.chat;
}

async function reachable(ctx: AuthContext, engagementId: string): Promise<EngagementDbRow | null> {
  if (!isStaffRole(ctx.role)) return null;
  const dbId = engagementDbId(engagementId);
  if (!UUID.test(dbId)) return null;
  return getEngagementById(ctx, dbId);
}

async function reachableFor(ctx: AuthContext, engagementId: string, allowed: (ctx: AuthContext) => boolean): Promise<EngagementDbRow> {
  if (!allowed(ctx)) throw new EvidenceError('You cannot do this for the project.', 403);
  const eng = await reachable(ctx, engagementId);
  if (!eng) throw new EvidenceError('This project is not available.', 404);
  return eng;
}

async function runOf(engagementDbIdValue: string, runId: string): Promise<ComplianceImportRecord | null> {
  if (!UUID.test(runId)) return null;
  const [row] = await db
    .select()
    .from(complianceImports)
    .where(and(eq(complianceImports.id, runId), eq(complianceImports.engagementId, engagementDbIdValue), eq(complianceImports.kind, 'evidence')))
    .limit(1);
  return row ?? null;
}

async function runFor(ctx: AuthContext, engagementId: string, runId: string, allowed: (ctx: AuthContext) => boolean) {
  const eng = await reachableFor(ctx, engagementId, allowed);
  const run = await runOf(eng.id, runId);
  if (!run) throw new EvidenceError('This evidence run is not available.', 404);
  return { eng, run };
}

// ---------------------------------------------------------------------------------------------
// Small reads and helpers
// ---------------------------------------------------------------------------------------------

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

function summaryOf(run: Pick<ComplianceImportRecord, 'summary'>): EvidenceRunSummary | null {
  return (run.summary as unknown as EvidenceRunSummary | null) ?? null;
}

function extractedOf(row: Pick<ComplianceEvidenceFileRow, 'extracted'>): EvidenceExtracted {
  return (row.extracted as unknown as EvidenceExtracted | null) ?? {};
}

function trackFromOf(eng: Pick<EngagementDbRow, 'complianceStartOn'>): string {
  const start = eng.complianceStartOn ? String(eng.complianceStartOn) : defaultTrackFrom(todayIsoInIndia());
  return `${start.slice(0, 7)}-01`;
}

/** True when a crawl or an apply is running and has moved in the last ten minutes. */
function isRunning(run: Pick<ComplianceImportRecord, 'status' | 'summary'>, now = Date.now()): boolean {
  const summary = summaryOf(run);
  const busy = run.status === 'publishing' || (run.status === 'preview' && (summary?.phase === 'listing' || summary?.phase === 'reading'));
  if (!busy) return false;
  return Boolean(summary?.at) && now - new Date(summary!.at).getTime() <= EVIDENCE_STALE_MS;
}

function isStale(run: Pick<ComplianceImportRecord, 'status' | 'summary'>, now = Date.now()): boolean {
  const summary = summaryOf(run);
  const busy = run.status === 'publishing' || (run.status === 'preview' && (summary?.phase === 'listing' || summary?.phase === 'reading'));
  return busy && !isRunning(run, now);
}

async function namesOf(ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (!wanted.length) return new Map();
  const rows = await db.select({ id: profiles.id, name: profiles.name, email: profiles.email }).from(profiles).where(inArray(profiles.id, wanted));
  return new Map(rows.map((r) => [r.id, r.name?.trim() || r.email] as const));
}

/** A calendar filing as the evidence step reads it. */
export interface EvidenceInstance {
  id: string;
  status: string;
  filedOn: string | null;
  periodStart: string | null;
  dueDate: string;
  periodLabel: string | null;
}

/**
 * The engagement's calendar rows keyed by period key. When two rows share a key, the filed one
 * wins, else the earlier due date, so evidence never attaches to a second copy of a filed return.
 */
async function calendarByKey(engagementDbIdValue: string): Promise<Map<string, EvidenceInstance>> {
  const rows = await db
    .select({
      id: complianceInstances.id,
      obligationId: complianceInstances.obligationId,
      dueDate: complianceInstances.dueDate,
      periodStart: complianceInstances.periodStart,
      periodEnd: complianceInstances.periodEnd,
      periodLabel: complianceInstances.periodLabel,
      status: complianceInstances.status,
      filedOn: complianceInstances.filedOn,
    })
    .from(complianceInstances)
    .where(eq(complianceInstances.engagementId, engagementDbIdValue))
    .orderBy(asc(complianceInstances.dueDate));
  const byKey = new Map<string, EvidenceInstance>();
  for (const r of rows) {
    let key: string;
    try {
      key = periodKeyForInstance({ obligationId: r.obligationId, dueDate: String(r.dueDate), periodStart: r.periodStart, periodEnd: r.periodEnd });
    } catch {
      continue;
    }
    const current = byKey.get(key);
    if (current && (current.status === 'filed' || r.status !== 'filed')) continue;
    byKey.set(key, {
      id: r.id,
      status: r.status,
      filedOn: r.filedOn ? String(r.filedOn).slice(0, 10) : null,
      periodStart: r.periodStart ? String(r.periodStart).slice(0, 10) : null,
      dueDate: String(r.dueDate).slice(0, 10),
      periodLabel: r.periodLabel ?? null,
    });
  }
  return byKey;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Apr 2026", "period to 30 Jun 2026" or "FY 2026-27", from a period key. */
export function periodLabelOfKey(key: string | null): string | null {
  const parsed = key ? parsePeriodKey(key) : null;
  if (!parsed) return null;
  if (parsed.kind === 'm') return `${MONTHS[Number(parsed.value.slice(5, 7)) - 1]} ${parsed.value.slice(0, 4)}`;
  if (parsed.kind === 'p') return `period to ${showIsoDay(parsed.value)}`;
  return `FY ${parsed.value}`;
}

const isFiled = (instance: Pick<EvidenceInstance, 'status' | 'filedOn'>) => instance.status === 'filed' && Boolean(instance.filedOn);

/** The HTTP status of a Graph or route error, read without importing the Graph module. */
function httpStatusOf(error: unknown): number | null {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : null;
}

function fileView(row: ComplianceEvidenceFileRow, instances: Map<string, EvidenceInstance>): EvidenceFileView {
  const x = extractedOf(row);
  const instance = row.instanceId ? instances.get(row.instanceId) ?? null : null;
  return {
    id: row.id,
    path: row.path ?? row.name ?? '',
    name: row.name ?? '',
    size: Number(row.size ?? 0),
    kind: row.kind ?? null,
    family: row.family,
    obligationId: row.obligationId,
    obligationName: row.obligationId ? obligationById(row.obligationId)?.particular ?? row.obligationId : null,
    periodKey: row.periodKey,
    periodLabel: instance?.periodLabel ?? periodLabelOfKey(row.periodKey),
    instanceId: row.instanceId,
    instanceStatus: instance?.status ?? null,
    instanceFiledOn: instance?.filedOn ?? null,
    facts: x.facts ?? {},
    proposedFiledOn: x.proposedFiledOn ?? null,
    outcome: (row.outcome ?? 'proposed') as EvidenceOutcome,
    message: row.message,
    excluded: Boolean(x.review?.excluded),
    webUrl: x.webUrl ?? null,
  };
}

async function instancesOf(ids: readonly (string | null)[]): Promise<Map<string, EvidenceInstance>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (!wanted.length) return new Map();
  const rows = await db
    .select({
      id: complianceInstances.id,
      status: complianceInstances.status,
      filedOn: complianceInstances.filedOn,
      periodStart: complianceInstances.periodStart,
      dueDate: complianceInstances.dueDate,
      periodLabel: complianceInstances.periodLabel,
    })
    .from(complianceInstances)
    .where(inArray(complianceInstances.id, wanted));
  return new Map(
    rows.map((r) => [
      r.id,
      {
        id: r.id,
        status: r.status,
        filedOn: r.filedOn ? String(r.filedOn).slice(0, 10) : null,
        periodStart: r.periodStart ? String(r.periodStart).slice(0, 10) : null,
        dueDate: String(r.dueDate).slice(0, 10),
        periodLabel: r.periodLabel ?? null,
      },
    ]),
  );
}

/** Counts of every outcome of a run's files. */
async function outcomeCounts(runId: string): Promise<Partial<Record<EvidenceOutcome, number>>> {
  const rows = await db
    .select({ outcome: complianceEvidenceFiles.outcome, n: sql<number>`count(*)::int` })
    .from(complianceEvidenceFiles)
    .where(eq(complianceEvidenceFiles.importId, runId))
    .groupBy(complianceEvidenceFiles.outcome);
  const counts: Partial<Record<EvidenceOutcome, number>> = {};
  for (const r of rows) if (r.outcome) counts[r.outcome as EvidenceOutcome] = Number(r.n);
  return counts;
}

/** The order files are listed in: what needs a person first. */
const OUTCOME_ORDER: EvidenceOutcome[] = [
  'conflict',
  'error',
  'held',
  'proposed',
  'unmapped',
  'too_large',
  'filed_date_set',
  'attached',
  'to_registers',
  'to_vault',
  'skipped',
];

async function viewOf(ctx: AuthContext, run: ComplianceImportRecord): Promise<EvidenceRunView> {
  const [rows, names] = await Promise.all([
    db.select().from(complianceEvidenceFiles).where(eq(complianceEvidenceFiles.importId, run.id)).orderBy(asc(complianceEvidenceFiles.path)),
    namesOf([run.createdBy, run.publishedBy]),
  ]);
  const instances = await instancesOf(rows.map((r) => r.instanceId));
  const files = rows
    .map((r) => fileView(r, instances))
    .sort((a, b) => OUTCOME_ORDER.indexOf(a.outcome) - OUTCOME_ORDER.indexOf(b.outcome) || a.path.localeCompare(b.path));
  const counts: Partial<Record<EvidenceOutcome, number>> = {};
  for (const f of files) counts[f.outcome] = (counts[f.outcome] ?? 0) + 1;
  const summary = summaryOf(run);
  const failedIn = summary?.failedIn ?? (summary?.phase === 'applying' ? 'apply' : 'crawl');
  const resumable = run.status === 'failed' || isStale(run);
  return {
    id: run.id,
    engagementId: appEngagementId(run.engagementId),
    status: run.status,
    phase: summary?.phase ?? 'listing',
    rootPath: summary?.root.path ?? run.fileName ?? null,
    trackFrom: run.trackFrom ? String(run.trackFrom) : summary?.trackFrom ?? null,
    createdAt: run.createdAt.toISOString(),
    createdByName: run.createdBy ? names.get(run.createdBy) ?? null : null,
    publishedAt: iso(run.publishedAt),
    publishedByName: run.publishedBy ? names.get(run.publishedBy) ?? null : null,
    error: run.error,
    reconnect: Boolean(summary?.reconnect) && run.status === 'failed',
    canResume: resumable && (failedIn === 'apply' ? mayPublish(ctx) : mayEdit(ctx)),
    crawl: summary?.crawl ?? null,
    reading: summary?.reading ?? null,
    approval: summary?.approval ?? null,
    apply: summary?.apply ?? null,
    counts,
    files,
  };
}

async function evidenceRootOf(engagementDbIdValue: string): Promise<EvidenceState['root']> {
  const [row] = await db
    .select({
      driveId: engagementOnboarding.evidenceRootDriveId,
      itemId: engagementOnboarding.evidenceRootItemId,
      path: engagementOnboarding.evidenceRootPath,
    })
    .from(engagementOnboarding)
    .where(eq(engagementOnboarding.engagementId, engagementDbIdValue))
    .limit(1);
  if (!row?.itemId || !row.driveId) return null;
  return { driveId: row.driveId, itemId: row.itemId, path: row.path ?? null };
}

// ---------------------------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------------------------

/** The evidence step of one project: its root, its runs and one run (the newest, or `runId`). */
export async function getEvidenceState(ctx: AuthContext, engagementId: string, runId?: string | null): Promise<EvidenceState | null> {
  if (!mayEdit(ctx)) return null;
  const eng = await reachable(ctx, engagementId);
  if (!eng) return null;
  const [root, runs] = await Promise.all([
    evidenceRootOf(eng.id),
    db
      .select()
      .from(complianceImports)
      .where(and(eq(complianceImports.engagementId, eng.id), eq(complianceImports.kind, 'evidence')))
      .orderBy(desc(complianceImports.createdAt))
      .limit(10),
  ]);
  const chosen = runId ? runs.find((r) => r.id === runId) ?? (await runOf(eng.id, runId)) : runs[0] ?? null;
  return {
    engagementId: appEngagementId(eng.id),
    root,
    trackFrom: trackFromOf(eng),
    canEdit: mayEdit(ctx),
    canPublish: mayPublish(ctx),
    runs: runs.map((r) => ({ id: r.id, status: r.status, phase: summaryOf(r)?.phase ?? 'listing', createdAt: r.createdAt.toISOString() })),
    run: chosen ? await viewOf(ctx, chosen) : null,
  };
}

// ---------------------------------------------------------------------------------------------
// Crawl, review and apply: the person's side
// ---------------------------------------------------------------------------------------------

async function latestRun(engagementDbIdValue: string): Promise<ComplianceImportRecord | null> {
  const [row] = await db
    .select()
    .from(complianceImports)
    .where(and(eq(complianceImports.engagementId, engagementDbIdValue), eq(complianceImports.kind, 'evidence')))
    .orderBy(desc(complianceImports.createdAt))
    .limit(1);
  return row ?? null;
}

/**
 * Starts a crawl of the project's evidence root, as this person. Staff who reach the project. The
 * caller then queues the job (`queueEvidenceRun` in `src/jobs/compliance-evidence.ts`).
 */
export async function startEvidenceCrawl(ctx: AuthContext, engagementId: string): Promise<EvidenceRunView> {
  const eng = await reachableFor(ctx, engagementId, mayEdit);
  const root = await evidenceRootOf(eng.id);
  if (!root) throw new EvidenceError('Find the evidence folder in SharePoint first.', 409);
  const latest = await latestRun(eng.id);
  if (latest && isRunning(latest)) throw new EvidenceError('A crawl or an apply is running for this project now. Wait for it to finish.', 409);
  const trackFrom = trackFromOf(eng);
  const now = new Date().toISOString();
  const summary: EvidenceRunSummary = {
    phase: 'listing',
    root,
    trackFrom,
    startedBy: ctx.name || ctx.email,
    crawlActorId: ctx.userId,
    at: now,
  };
  const [run] = await db
    .insert(complianceImports)
    .values({
      engagementId: eng.id,
      kind: 'evidence',
      fileName: (root.path ?? '').split('/').pop() || 'Evidence folder',
      sourceDriveId: root.driveId,
      sourceItemId: root.itemId,
      status: 'preview',
      summary: summary as unknown as Record<string, unknown>,
      trackFrom,
      createdBy: ctx.userId,
    })
    .returning();
  if (!run) throw new EvidenceError('The crawl could not be started.', 409);
  await recordAuditEvent(ctx, {
    engagementId: eng.id,
    action: 'onboarding.evidence.crawl',
    summary: `Started reading the SharePoint evidence folder ${root.path ?? ''}`.trim(),
    metadata: { runId: run.id, trackFrom },
  });
  return viewOf(ctx, run);
}

/**
 * Resumes a run that stopped: a failed or quiet crawl (staff who reach the project), or a failed
 * or quiet apply (admins and managers). The person who resumes becomes the actor of the rest.
 */
export async function resumeEvidenceRun(ctx: AuthContext, engagementId: string, runId: string): Promise<EvidenceRunView> {
  const { eng, run } = await runFor(ctx, engagementId, runId, mayEdit);
  if (!(run.status === 'failed' || isStale(run))) throw new EvidenceError('Only a crawl or an apply that stopped can be resumed.', 409);
  const summary = summaryOf(run);
  if (!summary) throw new EvidenceError('This evidence run cannot be resumed. Crawl again.', 409);
  const part = summary.failedIn ?? (summary.phase === 'applying' ? 'apply' : 'crawl');
  if (part === 'apply' && !mayPublish(ctx)) throw new EvidenceError('A manager or admin resumes an apply.', 403);
  const now = new Date().toISOString();
  const next: EvidenceRunSummary = { ...summary, at: now, failedIn: undefined, reconnect: false };
  let set: Partial<typeof complianceImports.$inferInsert>;
  if (part === 'apply') {
    // A file that failed in an earlier run of the apply is tried again.
    await db
      .update(complianceEvidenceFiles)
      .set({ outcome: 'proposed', message: 'Tried again on resume.', updatedAt: new Date() })
      .where(and(eq(complianceEvidenceFiles.importId, run.id), eq(complianceEvidenceFiles.outcome, 'error'), sql`${complianceEvidenceFiles.periodKey} is not null`));
    next.phase = 'applying';
    set = { status: 'publishing', publishedBy: ctx.userId, error: null, summary: next as unknown as Record<string, unknown> };
  } else {
    next.crawlActorId = ctx.userId;
    if (next.phase !== 'reading') next.phase = 'listing';
    set = { status: 'preview', error: null, summary: next as unknown as Record<string, unknown> };
  }
  const [row] = await db
    .update(complianceImports)
    .set(set)
    .where(and(eq(complianceImports.id, run.id), eq(complianceImports.status, run.status)))
    .returning();
  if (!row) throw new EvidenceError('This run changed just now. Load it again.', 409);
  await recordAuditEvent(ctx, {
    engagementId: eng.id,
    action: part === 'apply' ? 'onboarding.evidence.apply_resume' : 'onboarding.evidence.crawl_resume',
    summary: part === 'apply' ? 'Resumed attaching the SharePoint evidence' : 'Resumed reading the SharePoint evidence folder',
    metadata: { runId: run.id },
  });
  return viewOf(ctx, row);
}

export interface EvidenceReviewInput {
  /** Files to leave out of the apply. */
  exclude?: string[];
  /** Files left out before, put back. */
  include?: string[];
  /** Approves the list as it stands after the changes above. */
  approve?: boolean;
}

/**
 * The manager's review of a crawled list: leave files out, put them back, and approve. Admins and
 * managers only, while the run waits for review. Changing the list after an approval withdraws it.
 */
export async function reviewEvidence(ctx: AuthContext, engagementId: string, runId: string, input: EvidenceReviewInput): Promise<EvidenceRunView> {
  const { eng, run } = await runFor(ctx, engagementId, runId, mayPublish);
  const summary = summaryOf(run);
  if (run.status !== 'preview' || summary?.phase !== 'review') throw new EvidenceError('Only a crawled list waiting for review can be changed.', 409);
  const latest = await latestRun(eng.id);
  if (latest && latest.id !== run.id) throw new EvidenceError('A newer crawl replaced this list. Review the newest one.', 409);

  const by = ctx.name || ctx.email;
  const now = new Date().toISOString();
  const changes = [
    ...(input.exclude ?? []).map((id) => ({ id, excluded: true })),
    ...(input.include ?? []).map((id) => ({ id, excluded: false })),
  ].filter((c) => UUID.test(c.id));
  let changed = 0;
  if (changes.length) {
    const rows = await db
      .select({ id: complianceEvidenceFiles.id, extracted: complianceEvidenceFiles.extracted })
      .from(complianceEvidenceFiles)
      .where(
        and(
          eq(complianceEvidenceFiles.importId, run.id),
          eq(complianceEvidenceFiles.outcome, 'proposed'),
          inArray(
            complianceEvidenceFiles.id,
            changes.map((c) => c.id),
          ),
        ),
      );
    const wanted = new Map(changes.map((c) => [c.id, c.excluded] as const));
    for (const row of rows) {
      const x = extractedOf(row);
      const excluded = wanted.get(row.id) ?? false;
      if (Boolean(x.review?.excluded) === excluded) continue;
      const next: EvidenceExtracted = { ...x, review: excluded ? { excluded: true, by, at: now } : null };
      await db
        .update(complianceEvidenceFiles)
        .set({ extracted: next as unknown as Record<string, unknown>, updatedAt: new Date() })
        .where(eq(complianceEvidenceFiles.id, row.id));
      changed += 1;
    }
  }

  let approval = summary.approval ?? null;
  if (changed) approval = null;
  if (input.approve) {
    const proposed = await db
      .select({ extracted: complianceEvidenceFiles.extracted })
      .from(complianceEvidenceFiles)
      .where(and(eq(complianceEvidenceFiles.importId, run.id), eq(complianceEvidenceFiles.outcome, 'proposed')));
    const excluded = proposed.filter((r) => extractedOf(r).review?.excluded).length;
    approval = { by, byId: ctx.userId, at: now, files: proposed.length - excluded, excluded };
  }
  const [row] = await db
    .update(complianceImports)
    .set({ summary: { ...summary, approval, at: now } as unknown as Record<string, unknown> })
    .where(and(eq(complianceImports.id, run.id), eq(complianceImports.status, 'preview')))
    .returning();
  if (!row) throw new EvidenceError('This run changed just now. Load it again.', 409);
  if (changed || input.approve) {
    await recordAuditEvent(ctx, {
      engagementId: eng.id,
      action: input.approve ? 'onboarding.evidence.approve' : 'onboarding.evidence.review',
      summary: input.approve
        ? `Approved the SharePoint evidence list: ${approval?.files ?? 0} files to attach, ${approval?.excluded ?? 0} left out`
        : `Changed the SharePoint evidence list: ${changed} file${changed === 1 ? '' : 's'}`,
      metadata: { runId: run.id, changed },
    });
  }
  return viewOf(ctx, row);
}

/**
 * Starts the apply of an approved list, as this person (admins and managers). The caller then
 * queues the job (`queueEvidenceRun`).
 */
export async function startEvidenceApply(ctx: AuthContext, engagementId: string, runId: string): Promise<EvidenceRunView> {
  const { eng, run } = await runFor(ctx, engagementId, runId, mayPublish);
  const summary = summaryOf(run);
  if (run.status === 'publishing') throw new EvidenceError('This list is being applied now.', 409);
  if (run.status === 'published') throw new EvidenceError('This list is already applied.', 409);
  if (run.status !== 'preview' || summary?.phase !== 'review') throw new EvidenceError('Only a crawled list waiting for review can be applied.', 409);
  if (!summary.approval) throw new EvidenceError('Approve the list first.', 409);
  const latest = await latestRun(eng.id);
  if (latest && latest.id !== run.id) throw new EvidenceError('A newer crawl replaced this list. Review the newest one.', 409);
  const [pending] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(complianceEvidenceFiles)
    .where(and(eq(complianceEvidenceFiles.importId, run.id), eq(complianceEvidenceFiles.outcome, 'proposed')));
  const now = new Date().toISOString();
  const next: EvidenceRunSummary = {
    ...summary,
    phase: 'applying',
    at: now,
    apply: { startedAt: now, startedBy: ctx.name || ctx.email, calendarBuilt: false, processed: 0, total: Number(pending?.n ?? 0) },
  };
  const [row] = await db
    .update(complianceImports)
    .set({ status: 'publishing', publishedBy: ctx.userId, error: null, summary: next as unknown as Record<string, unknown> })
    .where(and(eq(complianceImports.id, run.id), eq(complianceImports.status, 'preview')))
    .returning();
  if (!row) throw new EvidenceError('This list is being applied now.', 409);
  await recordAuditEvent(ctx, {
    engagementId: eng.id,
    action: 'onboarding.evidence.apply',
    summary: `Started attaching the SharePoint evidence: ${next.apply!.total} files`,
    metadata: { runId: run.id, files: next.apply!.total },
  });
  return viewOf(ctx, row);
}

// ---------------------------------------------------------------------------------------------
// Apply one filing (exported for the tests)
// ---------------------------------------------------------------------------------------------

/** One file of a filing, as the apply reads it. */
export interface EvidenceApplyFile extends EvidenceDateFile {
  path: string;
  size: number;
  driveId: string | null;
  itemId: string;
  cTag: string | null;
  webUrl: string | null;
  excluded: boolean;
  copy: boolean;
}

export interface EvidenceApplyGroup {
  obligationId: string;
  instance: EvidenceInstance | null;
  files: EvidenceApplyFile[];
}

export interface EvidenceFileResult {
  outcome: EvidenceOutcome;
  message: string;
  instanceId: string | null;
}

export interface EvidenceApplyIo {
  /** The file's bytes; a file over `maxBytes` is refused with an error whose status is 413. */
  download: (itemId: string, maxBytes: number) => Promise<Uint8Array>;
  /** What the filing details hold now. */
  existing: EvidenceExistingDetails | null;
  today: string;
  /** The filed date of a filing now, for a 409 on a filing the calendar read showed open. */
  readFiledOn?: (instanceId: string) => Promise<string | null>;
}

async function currentFiledOn(instanceId: string): Promise<string | null> {
  const [row] = await db.select({ filedOn: complianceInstances.filedOn }).from(complianceInstances).where(eq(complianceInstances.id, instanceId)).limit(1);
  return row?.filedOn ? String(row.filedOn).slice(0, 10) : null;
}

/**
 * Applies the approved files of one filing as `ctx`:
 *   1. Each file to copy (not a working, not left out, 15 MB or less) is copied into the app with
 *      its SharePoint source (`addFilingProof`). A file already attached comes back as it is.
 *   2. An empty ARN or amount in the filing details is filled from the files (`upsertFilingDetails`).
 *   3. The filed date: only when the filing is not filed yet, it is marked filed on the date the
 *      best file gives (`markFilingFiled`). A filing already filed on another date is a
 *      `conflict`; its date is never changed.
 * A refusal of a filing repository is that file's `error`. A Graph failure other than a missing or
 * too large file is thrown, so the run stops and can be resumed.
 */
export async function applyEvidenceGroup(ctx: AuthContext, group: EvidenceApplyGroup, io: EvidenceApplyIo): Promise<Map<string, EvidenceFileResult>> {
  const results = new Map<string, EvidenceFileResult>();
  const instance = group.instance;
  const toCopy: EvidenceApplyFile[] = [];
  for (const file of group.files) {
    if (file.excluded) {
      results.set(file.id, { outcome: 'skipped', message: 'Left out at the review.', instanceId: instance?.id ?? null });
    } else if (!file.copy || file.kind === 'working') {
      results.set(file.id, { outcome: 'skipped', message: 'A working: it is listed for the review and not copied into the app.', instanceId: null });
    } else if (!instance) {
      results.set(file.id, {
        outcome: 'unmapped',
        message: 'The calendar has no filing for this period. Switch the filing on in the compliance profile, build the calendar, then crawl again.',
        instanceId: null,
      });
    } else if (file.size > EVIDENCE_COPY_LIMIT_BYTES) {
      results.set(file.id, { outcome: 'too_large', message: `The file is ${megabytes(file.size)}, over the 15 MB limit, so it is not copied.`, instanceId: instance.id });
    } else {
      toCopy.push(file);
    }
  }
  if (!instance || !toCopy.length) return results;

  // 1. Copy each file, keeping its SharePoint source.
  const attached: Array<{ file: EvidenceApplyFile; existing: boolean }> = [];
  for (const file of toCopy) {
    let bytes: Uint8Array;
    try {
      bytes = await io.download(file.itemId, EVIDENCE_COPY_LIMIT_BYTES);
    } catch (error) {
      const status = httpStatusOf(error);
      if (status === 413) {
        results.set(file.id, { outcome: 'too_large', message: 'The file is over the 15 MB limit now, so it is not copied.', instanceId: instance.id });
        continue;
      }
      if (status === 404) {
        results.set(file.id, { outcome: 'error', message: 'The file is no longer in SharePoint. Crawl again.', instanceId: instance.id });
        continue;
      }
      throw error;
    }
    try {
      const proof = await addFilingProof(ctx, instance.id, { name: file.name, type: mimeOfName(file.name), bytes }, proofKindOf(file.kind), {
        source: 'sharepoint',
        sharepointDriveId: file.driveId,
        sharepointItemId: file.itemId,
        sharepointWebUrl: webUrlWithoutIdentity(file.webUrl),
        sourceCTag: file.cTag,
      });
      attached.push({ file, existing: Boolean(proof.existing) });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The file could not be attached.';
      results.set(file.id, { outcome: 'error', message: `Not attached: ${message}`, instanceId: instance.id });
    }
  }
  if (!attached.length) return results;
  const base = new Map(attached.map(({ file, existing }) => [file.id, existing ? 'Already attached.' : 'Attached.'] as const));

  // 2. Fill an empty reference and amount.
  const patch = detailsFromEvidence(
    attached.map(({ file }) => file),
    io.existing,
  );
  let detailsNote = '';
  if (Object.keys(patch).length) {
    try {
      await upsertFilingDetails(ctx, instance.id, patch);
      const saved = [patch.acknowledgementNo ? `reference ${patch.acknowledgementNo}` : null, patch.amountPaid ? `amount ${patch.amountPaid}` : null].filter(Boolean);
      detailsNote = ` Saved ${saved.join(' and ')}.`;
    } catch (error) {
      console.warn('[compliance-evidence] filing details not saved', instance.id, error instanceof Error ? error.message.slice(0, 200) : error);
      detailsNote = ' The reference could not be saved.';
    }
  }

  // 3. The filed date, never over an existing one.
  const choice: FiledDateChoice | null = chooseFiledDate(
    group.obligationId,
    attached.map(({ file }) => file),
    { today: io.today, periodStart: instance.periodStart },
  );
  const notes = choice?.notes.length ? ` ${choice.notes.join(' ')}` : '';
  let dateFile: EvidenceFileResult | null = null;
  let others = '';
  if (choice) {
    let appDate = isFiled(instance) ? instance.filedOn : null;
    if (!appDate) {
      try {
        await markFilingFiled(ctx, instance.id, { filedOn: choice.date, note: `From SharePoint evidence: ${choice.fileName}`, source: 'import' });
        dateFile = { outcome: 'filed_date_set', message: `${base.get(choice.fileId)} Marked filed on ${showIsoDay(choice.date)} from this file.`, instanceId: instance.id };
        others = ` Filed on ${showIsoDay(choice.date)}.`;
      } catch (error) {
        if (!(error instanceof FilingStatusError)) throw error;
        if (error.status === 409) {
          appDate = (await (io.readFiledOn ?? currentFiledOn)(instance.id)) ?? null;
          if (!appDate) dateFile = { outcome: 'attached', message: `${base.get(choice.fileId)} Already filed in the app.`, instanceId: instance.id };
        } else {
          dateFile = {
            outcome: 'attached',
            message: `${base.get(choice.fileId)} The date in the file (${showIsoDay(choice.date)}) was not used: ${error.message}.`,
            instanceId: instance.id,
          };
        }
      }
    }
    if (!dateFile && appDate) {
      if (appDate === choice.date) {
        dateFile = { outcome: 'attached', message: `${base.get(choice.fileId)} Already filed on ${showIsoDay(appDate)}, as the file says.`, instanceId: instance.id };
      } else {
        dateFile = {
          outcome: 'conflict',
          message: `${base.get(choice.fileId)} The app has this filed on ${showIsoDay(appDate)}, but the file says ${showIsoDay(choice.date)}. The date was not changed.`,
          instanceId: instance.id,
        };
      }
      others = ` Filed on ${showIsoDay(appDate)}.`;
    }
  } else if (isFiled(instance)) {
    others = ` Filed on ${showIsoDay(instance.filedOn!)}.`;
  } else {
    others = ' No filed date was found in the files, so the filing stays open.';
  }

  for (const { file } of attached) {
    if (choice && file.id === choice.fileId && dateFile) {
      results.set(file.id, { ...dateFile, message: `${dateFile.message}${detailsNote}${notes}`.trim() });
    } else {
      results.set(file.id, { outcome: 'attached', message: `${base.get(file.id)}${others}${detailsNote}`.trim(), instanceId: instance.id });
    }
  }
  return results;
}

// ---------------------------------------------------------------------------------------------
// The job's side: one step of a run
// ---------------------------------------------------------------------------------------------

export interface EvidenceStepDeps {
  /** Opens the actor's SharePoint reader for the run's drive (`openEvidenceSource`). */
  openSource: (actor: AuthContext, driveId: string | null) => Promise<EvidenceSource>;
  /** Reads a PDF's numbers; defaults to `extractFromPdf`. */
  readPdf?: typeof extractFromPdf;
}

export interface EvidenceStepResult {
  done: boolean;
  status: ComplianceImportStatus | 'missing';
}

async function saveSummary(runId: string, status: ComplianceImportStatus, summary: EvidenceRunSummary): Promise<boolean> {
  const rows = await db
    .update(complianceImports)
    .set({ summary: { ...summary, at: new Date().toISOString() } as unknown as Record<string, unknown> })
    .where(and(eq(complianceImports.id, runId), eq(complianceImports.status, status)))
    .returning({ id: complianceImports.id });
  return rows.length > 0;
}

/** SYSTEM (the evidence job): marks a run failed with a reason, so it can be resumed. */
export async function systemFailEvidenceRun(runId: string, error: unknown): Promise<void> {
  if (!UUID.test(runId)) return;
  const [run] = await db.select().from(complianceImports).where(eq(complianceImports.id, runId)).limit(1);
  if (!run || (run.status !== 'preview' && run.status !== 'publishing')) return;
  const summary = summaryOf(run);
  if (run.status === 'preview' && summary?.phase === 'review') return;
  const text = error instanceof Error ? error.message : typeof error === 'string' ? error : 'The run stopped.';
  const reconnect = Boolean((error as { reconnect?: unknown } | null)?.reconnect) || httpStatusOf(error) === 401;
  const next = summary ? { ...summary, failedIn: run.status === 'publishing' ? ('apply' as const) : ('crawl' as const), reconnect } : null;
  await db
    .update(complianceImports)
    .set({ status: 'failed', error: text.slice(0, 500), ...(next ? { summary: next as unknown as Record<string, unknown> } : {}) })
    .where(and(eq(complianceImports.id, runId), eq(complianceImports.status, run.status)));
}

/** One row per crawled file, as stored. */
type EvidenceFileInsert = typeof complianceEvidenceFiles.$inferInsert;

/** Outcomes a new crawl keeps when the file has not changed: the work is done. */
const KEPT_OUTCOMES: readonly EvidenceOutcome[] = ['attached', 'filed_date_set', 'conflict', 'to_vault', 'to_registers'];

async function runListing(run: ComplianceImportRecord, summary: EvidenceRunSummary, source: EvidenceSource): Promise<void> {
  const crawl = await crawlEvidence({ list: source.list, root: { driveId: summary.root.driveId, itemId: summary.root.itemId }, trackFrom: summary.trackFrom });
  const now = new Date();
  for (let i = 0; i < crawl.files.length; i += 200) {
    const batch = crawl.files.slice(i, i + 200);
    const existing = await db
      .select()
      .from(complianceEvidenceFiles)
      .where(
        and(
          eq(complianceEvidenceFiles.engagementId, run.engagementId),
          inArray(
            complianceEvidenceFiles.itemId,
            batch.map((f) => f.itemId),
          ),
        ),
      );
    const byItem = new Map(existing.map((r) => [r.itemId, r] as const));
    const keep: string[] = [];
    const fresh: EvidenceFileInsert[] = [];
    for (const file of batch) {
      const before = byItem.get(file.itemId);
      const unchanged = Boolean(before && file.cTag && before.cTag === file.cTag);
      if (before && unchanged && KEPT_OUTCOMES.includes(before.outcome as EvidenceOutcome)) {
        keep.push(before.id);
        continue;
      }
      const c = classifyEvidence({ path: file.path, name: file.name }, { trackFrom: summary.trackFrom });
      const outcome = crawlOutcomeOf(c, file.size);
      const previous = before && unchanged ? extractedOf(before) : null;
      const extracted: EvidenceExtracted = {
        webUrl: file.webUrl,
        periodStart: c.periodStart,
        periodEnd: c.periodEnd,
        notes: c.notes,
        ...(c.routes?.length ? { routes: c.routes } : {}),
        // An unchanged file read before keeps its numbers, so it is not downloaded again.
        ...(previous?.readAt ? { facts: previous.facts, readAt: previous.readAt, readCTag: previous.readCTag, pages: previous.pages, textLength: previous.textLength } : {}),
      };
      fresh.push({
        engagementId: run.engagementId,
        importId: run.id,
        driveId: file.driveId,
        itemId: file.itemId,
        path: file.path,
        name: file.name,
        size: file.size,
        lastModified: file.lastModified ? new Date(file.lastModified) : null,
        cTag: file.cTag,
        family: c.family,
        obligationId: c.obligationId,
        // A file that goes only to the vault or the registers is applied on its own, not with a filing.
        periodKey: outcome.routeOnly ? null : c.periodKey,
        kind: c.kind,
        extracted: extracted as unknown as Record<string, unknown>,
        instanceId: null,
        outcome: outcome.outcome,
        message: outcome.message || null,
        updatedAt: now,
      });
    }
    if (keep.length) {
      await db.update(complianceEvidenceFiles).set({ importId: run.id, updatedAt: now }).where(inArray(complianceEvidenceFiles.id, keep));
    }
    if (fresh.length) {
      await db
        .insert(complianceEvidenceFiles)
        .values(fresh)
        .onConflictDoUpdate({
          target: [complianceEvidenceFiles.engagementId, complianceEvidenceFiles.itemId],
          set: {
            importId: sql`excluded.import_id`,
            driveId: sql`excluded.drive_id`,
            path: sql`excluded.path`,
            name: sql`excluded.name`,
            size: sql`excluded.size`,
            lastModified: sql`excluded.last_modified`,
            cTag: sql`excluded.c_tag`,
            family: sql`excluded.family`,
            obligationId: sql`excluded.obligation_id`,
            periodKey: sql`excluded.period_key`,
            kind: sql`excluded.kind`,
            extracted: sql`excluded.extracted`,
            instanceId: sql`excluded.instance_id`,
            outcome: sql`excluded.outcome`,
            message: sql`excluded.message`,
            updatedAt: sql`excluded.updated_at`,
          },
        });
    }
  }
  const [toRead] = await db.select({ n: sql<number>`count(*)::int` }).from(complianceEvidenceFiles).where(readingWhere(run.id));
  summary.crawl = {
    folders: crawl.folders,
    files: crawl.files.length,
    skippedCount: crawl.skippedCount,
    truncated: crawl.truncated,
    skipped: crawl.skipped.slice(0, 200),
    finishedAt: new Date().toISOString(),
  };
  summary.reading = { done: 0, total: Number(toRead?.n ?? 0) };
  summary.phase = 'reading';
}

/** Proposed PDFs of a run whose text has not been read yet. */
const readingWhere = (runId: string) =>
  and(
    eq(complianceEvidenceFiles.importId, runId),
    eq(complianceEvidenceFiles.outcome, 'proposed'),
    // Only proofs of a filing are read; payroll files that go only to the vault or registers are not.
    isNotNull(complianceEvidenceFiles.periodKey),
    ilike(complianceEvidenceFiles.name, '%.pdf'),
    or(isNull(complianceEvidenceFiles.extracted), sql`(${complianceEvidenceFiles.extracted} ->> 'readAt') is null`),
  );

/** Reads the numbers of up to `max` PDFs. Returns how many were handled. */
async function runReading(run: ComplianceImportRecord, summary: EvidenceRunSummary, source: EvidenceSource, readPdf: typeof extractFromPdf, max: number): Promise<number> {
  const rows = await db.select().from(complianceEvidenceFiles).where(readingWhere(run.id)).orderBy(asc(complianceEvidenceFiles.path)).limit(max);
  for (const row of rows) {
    const x = extractedOf(row);
    const set: Partial<EvidenceFileInsert> = { updatedAt: new Date() };
    if (!isPdfName(row.name ?? '')) {
      // Only a PDF's text is read; anything else is marked read so it is not picked again.
      const next: EvidenceExtracted = { ...x, facts: x.facts ?? {}, readAt: new Date().toISOString(), readCTag: row.cTag };
      await db.update(complianceEvidenceFiles).set({ extracted: next as unknown as Record<string, unknown>, updatedAt: new Date() }).where(eq(complianceEvidenceFiles.id, row.id));
      continue;
    }
    try {
      const bytes = await source.download(row.itemId, EVIDENCE_COPY_LIMIT_BYTES);
      const read = await readPdf(bytes);
      const next: EvidenceExtracted = { ...x, facts: read.facts, readAt: new Date().toISOString(), readCTag: row.cTag, pages: read.pages, textLength: read.textLength };
      set.extracted = next as unknown as Record<string, unknown>;
      if (read.textLength === 0) {
        set.message = [row.message, 'No text could be read (a scan?), so no numbers were taken from it.'].filter(Boolean).join(' ');
      }
    } catch (error) {
      const status = httpStatusOf(error);
      if (status === 413) {
        set.outcome = 'too_large';
        set.message = 'The file is over the 15 MB limit, so it is not copied.';
      } else if (status === 404) {
        set.outcome = 'error';
        set.message = 'The file is no longer in SharePoint. Crawl again.';
      } else {
        throw error;
      }
    }
    await db.update(complianceEvidenceFiles).set(set).where(eq(complianceEvidenceFiles.id, row.id));
  }
  summary.reading = { done: (summary.reading?.done ?? 0) + rows.length, total: Math.max(summary.reading?.total ?? 0, (summary.reading?.done ?? 0) + rows.length) };
  return rows.length;
}

/** Files of one run as the apply and the matching read them. */
function applyFileOf(row: ComplianceEvidenceFileRow): EvidenceApplyFile {
  const x = extractedOf(row);
  const kind = (row.kind ?? 'other') as EvidenceKind;
  return {
    id: row.id,
    name: row.name ?? 'proof',
    path: row.path ?? '',
    kind,
    facts: x.facts ?? {},
    size: Number(row.size ?? 0),
    driveId: row.driveId,
    itemId: row.itemId,
    cTag: row.cTag,
    webUrl: x.webUrl ?? null,
    excluded: Boolean(x.review?.excluded),
    copy: kind !== 'working',
  };
}

/** Matches each proposed file to its calendar filing and writes what the apply will do. */
async function runMatching(run: ComplianceImportRecord, summary: EvidenceRunSummary): Promise<void> {
  const calendar = await calendarByKey(run.engagementId);
  const rows = await db
    .select()
    .from(complianceEvidenceFiles)
    .where(and(eq(complianceEvidenceFiles.importId, run.id), eq(complianceEvidenceFiles.outcome, 'proposed')));
  const groups = new Map<string, ComplianceEvidenceFileRow[]>();
  for (const row of rows) groups.set(row.periodKey ?? '', [...(groups.get(row.periodKey ?? '') ?? []), row]);
  const today = todayIsoInIndia();
  for (const [key, members] of groups) {
    const instance = key ? calendar.get(key) ?? null : null;
    const files = members.map(applyFileOf);
    const choice = instance && members[0]?.obligationId ? chooseFiledDate(members[0].obligationId, files, { today, periodStart: instance.periodStart }) : null;
    for (const row of members) {
      const x = extractedOf(row);
      const notes = (x.notes ?? []).join(' ');
      let plan: string;
      let proposedFiledOn: string | null = null;
      const routes = x.routes ?? [];
      if (!key && routes.length) {
        plan = routePlanText(routes);
      } else if (!instance) {
        plan = 'No filing on the calendar for this period yet. Applying builds the calendar first; if it is still missing, switch the filing on in the compliance profile.';
      } else if (choice && choice.fileId === row.id) {
        proposedFiledOn = choice.date;
        if (!isFiled(instance)) plan = `Attach, and mark the filing filed on ${showIsoDay(choice.date)}.`;
        else if (instance.filedOn === choice.date) plan = `Attach. Already filed on ${showIsoDay(choice.date)}, as the file says.`;
        else plan = `Attach. The app has this filed on ${showIsoDay(instance.filedOn!)}, but the file says ${showIsoDay(choice.date)}. The date stays.`;
        if (choice.notes.length) plan += ` ${choice.notes.join(' ')}`;
      } else if (isFiled(instance)) {
        plan = `Attach. Filed on ${showIsoDay(instance.filedOn!)}.`;
      } else {
        plan = choice ? 'Attach.' : 'Attach. No filed date was found in the files, so the filing stays open.';
      }
      if (key && routes.length) plan += ` Also: ${routePlanText(routes)}`;
      const next: EvidenceExtracted = { ...x, proposedFiledOn };
      await db
        .update(complianceEvidenceFiles)
        .set({
          instanceId: instance?.id ?? null,
          message: [plan, notes].filter(Boolean).join(' '),
          extracted: next as unknown as Record<string, unknown>,
          updatedAt: new Date(),
        })
        .where(eq(complianceEvidenceFiles.id, row.id));
    }
  }
  summary.counts = await outcomeCounts(run.id);
  summary.phase = 'review';
  summary.approval = null;
}

async function detailsOf(instanceIds: readonly string[]): Promise<Map<string, EvidenceExistingDetails>> {
  if (!instanceIds.length) return new Map();
  const rows = await db
    .select({ instanceId: complianceInstanceDetails.instanceId, acknowledgementNo: complianceInstanceDetails.acknowledgementNo, amountPaid: complianceInstanceDetails.amountPaid })
    .from(complianceInstanceDetails)
    .where(inArray(complianceInstanceDetails.instanceId, [...instanceIds]));
  return new Map(rows.map((r) => [r.instanceId, { acknowledgementNo: r.acknowledgementNo, amountPaid: r.amountPaid }] as const));
}

/** Payroll files that go only to the vault or the labour registers, handled per step. */
const ROUTED_PER_STEP = 10;

/** A routed file's result, worded for one row. */
type RoutedResult = { outcome: EvidenceOutcome; message: string };

/**
 * Applies up to `ROUTED_PER_STEP` files that go only to the vault or the labour registers (they
 * have no period key). Returns how many were handled; 0 when none is left.
 */
async function runRoutedChunk(actor: AuthContext, run: ComplianceImportRecord, summary: EvidenceRunSummary, source: EvidenceSource): Promise<number> {
  const rows = await db
    .select()
    .from(complianceEvidenceFiles)
    .where(and(eq(complianceEvidenceFiles.importId, run.id), eq(complianceEvidenceFiles.outcome, 'proposed'), isNull(complianceEvidenceFiles.periodKey)))
    .orderBy(asc(complianceEvidenceFiles.path))
    .limit(ROUTED_PER_STEP);
  if (!rows.length) return 0;
  const { applyEvidenceRoutes } = await import('@/lib/onboarding/evidence/routes');
  for (const row of rows) {
    const x = extractedOf(row);
    const routes = x.routes ?? [];
    let result: RoutedResult;
    if (x.review?.excluded) result = { outcome: 'skipped', message: 'Left out at the review.' };
    else if (!routes.length) result = { outcome: 'unmapped', message: 'No rule says which filing and period this file is for.' };
    else {
      result = await applyEvidenceRoutes(
        actor,
        { name: row.name ?? 'file', path: row.path ?? '', itemId: row.itemId, size: Number(row.size ?? 0), routes },
        { engagementDbId: run.engagementId, download: source.download },
      );
    }
    await db
      .update(complianceEvidenceFiles)
      .set({ outcome: result.outcome, message: result.message, updatedAt: new Date() })
      .where(eq(complianceEvidenceFiles.id, row.id));
  }
  if (summary.apply) summary.apply.processed += rows.length;
  return rows.length;
}

/** Applies up to `maxGroups` filings. Returns how many files were handled. */
async function runApplyChunk(actor: AuthContext, run: ComplianceImportRecord, summary: EvidenceRunSummary, source: EvidenceSource, maxGroups: number): Promise<number> {
  const routed = await runRoutedChunk(actor, run, summary, source);
  if (routed) return routed;
  const keys = await db
    .selectDistinct({ periodKey: complianceEvidenceFiles.periodKey })
    .from(complianceEvidenceFiles)
    .where(and(eq(complianceEvidenceFiles.importId, run.id), eq(complianceEvidenceFiles.outcome, 'proposed')))
    .orderBy(asc(complianceEvidenceFiles.periodKey))
    .limit(maxGroups);
  if (!keys.length) return 0;
  const wanted = keys.map((k) => k.periodKey).filter((k): k is string => !!k);
  const rows = await db
    .select()
    .from(complianceEvidenceFiles)
    .where(
      and(
        eq(complianceEvidenceFiles.importId, run.id),
        eq(complianceEvidenceFiles.outcome, 'proposed'),
        wanted.length ? or(inArray(complianceEvidenceFiles.periodKey, wanted), isNull(complianceEvidenceFiles.periodKey)) : isNull(complianceEvidenceFiles.periodKey),
      ),
    );
  const calendar = await calendarByKey(run.engagementId);
  const instanceIds = wanted.map((k) => calendar.get(k)?.id).filter((id): id is string => !!id);
  const details = await detailsOf(instanceIds);
  const today = todayIsoInIndia();
  const groups = new Map<string, ComplianceEvidenceFileRow[]>();
  for (const row of rows) groups.set(row.periodKey ?? '', [...(groups.get(row.periodKey ?? '') ?? []), row]);
  for (const [key, members] of groups) {
    const instance = key ? calendar.get(key) ?? null : null;
    const results = await applyEvidenceGroup(
      actor,
      { obligationId: members[0]?.obligationId ?? '', instance, files: members.map(applyFileOf) },
      { download: source.download, existing: instance ? details.get(instance.id) ?? null : null, today },
    );
    for (const row of members) {
      let result = results.get(row.id) ?? { outcome: 'error' as const, message: 'The file was not handled.', instanceId: instance?.id ?? null };
      // NPS: the proof attached to the filing is also filed in the vault.
      const routes = extractedOf(row).routes ?? [];
      if (routes.length && (result.outcome === 'attached' || result.outcome === 'filed_date_set' || result.outcome === 'conflict')) {
        const { applyEvidenceRoutes } = await import('@/lib/onboarding/evidence/routes');
        const copy = await applyEvidenceRoutes(
          actor,
          { name: row.name ?? 'file', path: row.path ?? '', itemId: row.itemId, size: Number(row.size ?? 0), routes },
          { engagementDbId: run.engagementId, download: source.download },
        );
        const extra = copy.outcome === 'to_vault' ? `Also ${copy.message.charAt(0).toLowerCase()}${copy.message.slice(1)}` : `Not filed in the vault: ${copy.message}`;
        result = { ...result, message: `${result.message} ${extra}` };
      }
      await db
        .update(complianceEvidenceFiles)
        .set({ outcome: result.outcome, message: result.message, instanceId: result.instanceId ?? row.instanceId, updatedAt: new Date() })
        .where(eq(complianceEvidenceFiles.id, row.id));
    }
  }
  if (summary.apply) summary.apply.processed += rows.length;
  return rows.length;
}

async function finishApply(actor: AuthContext, run: ComplianceImportRecord, summary: EvidenceRunSummary): Promise<void> {
  const counts = await outcomeCounts(run.id);
  const now = new Date().toISOString();
  const next: EvidenceRunSummary = { ...summary, phase: 'applied', counts, at: now, apply: summary.apply ? { ...summary.apply, finishedAt: now } : undefined };
  const [done] = await db
    .update(complianceImports)
    .set({ status: 'published', publishedAt: new Date(), error: null, summary: next as unknown as Record<string, unknown> })
    .where(and(eq(complianceImports.id, run.id), eq(complianceImports.status, 'publishing')))
    .returning({ id: complianceImports.id });
  if (!done) return;
  const attached = (counts.attached ?? 0) + (counts.filed_date_set ?? 0) + (counts.conflict ?? 0);
  const payroll = [
    counts.to_vault ? `${counts.to_vault} filed in the vault` : '',
    counts.to_registers ? `${counts.to_registers} paysheet${counts.to_registers === 1 ? '' : 's'} filed in the labour registers` : '',
    counts.held ? `${counts.held} held` : '',
  ].filter(Boolean);
  const line = `${attached} proof${attached === 1 ? '' : 's'} attached from SharePoint; ${counts.filed_date_set ?? 0} filed dates set, ${counts.conflict ?? 0} conflicts.${payroll.length ? ` Payroll files: ${payroll.join(', ')}.` : ''}`;
  try {
    await markOnboardingStep(actor, appEngagementId(run.engagementId), 'evidence', 'done', line);
  } catch (error) {
    // A project read outside onboarding has no onboarding row; the evidence itself is attached.
    if (!(error instanceof Error && error.message === 'onboarding_not_started')) {
      console.warn('[compliance-evidence] evidence step not marked', run.id, error instanceof Error ? error.message : error);
    }
  }
  await recordAuditEvent(actor, {
    engagementId: run.engagementId,
    action: 'onboarding.evidence.applied',
    summary: `Attached the SharePoint evidence: ${line}`,
    metadata: { runId: run.id, counts },
  });
}

/**
 * SYSTEM (the evidence job and its inline fallback): one step of a run. A crawl lists the folder
 * in one step, then reads a few PDFs per step, then matches the files to the calendar and waits
 * for review. An apply builds the calendar first, then applies a few filings per step, as the
 * person who started it, and finally marks the onboarding step done. Each step writes its
 * progress, so a stopped run resumes where it was. Safe to run again.
 */
export async function systemEvidenceStep(runId: string, deps: EvidenceStepDeps): Promise<EvidenceStepResult> {
  if (!UUID.test(runId)) return { done: true, status: 'missing' };
  const [run] = await db.select().from(complianceImports).where(eq(complianceImports.id, runId)).limit(1);
  if (!run || run.kind !== 'evidence') return { done: true, status: 'missing' };
  const summary = summaryOf(run);
  if (!summary) {
    await systemFailEvidenceRun(runId, 'The run has no settings. Crawl again.');
    return { done: true, status: 'failed' };
  }
  if (run.status === 'failed' || run.status === 'published') return { done: true, status: run.status };
  if (run.status === 'preview' && summary.phase === 'review') return { done: true, status: 'preview' };

  const applying = run.status === 'publishing';
  const actor = await systemActorContext(applying ? run.publishedBy : summary.crawlActorId ?? run.createdBy);
  const allowed = actor && (applying ? isAdminOrManager(actor.role) : isStaffRole(actor.role));
  if (!actor || !allowed || !(await getEngagementById(actor, run.engagementId))) {
    await systemFailEvidenceRun(
      runId,
      applying
        ? 'The person who started the apply can no longer apply it. A manager or admin can resume it.'
        : 'The person who started the crawl can no longer read this project. Someone else can resume it.',
    );
    return { done: true, status: 'failed' };
  }

  // The person's own SharePoint reader. A token that cannot refresh fails the run with "reconnect".
  const source = await deps.openSource(actor, run.sourceDriveId);

  if (!applying) {
    if (summary.phase === 'listing') {
      await runListing(run, summary, source);
      await saveSummary(run.id, 'preview', summary);
      return { done: false, status: 'preview' };
    }
    const handled = await runReading(run, summary, source, deps.readPdf ?? extractFromPdf, EVIDENCE_READ_CHUNK);
    if (handled >= EVIDENCE_READ_CHUNK) {
      await saveSummary(run.id, 'preview', summary);
      return { done: false, status: 'preview' };
    }
    await runMatching(run, summary);
    await saveSummary(run.id, 'preview', summary);
    return { done: true, status: 'preview' };
  }

  if (!summary.apply) summary.apply = { startedAt: new Date().toISOString(), startedBy: actor.name, calendarBuilt: false, processed: 0, total: 0 };
  if (!summary.apply.calendarBuilt) {
    await systemGenerateComplianceInstances(new Date(), { engagementDbId: run.engagementId });
    summary.apply.calendarBuilt = true;
    await saveSummary(run.id, 'publishing', summary);
  }
  const handled = await runApplyChunk(actor, run, summary, source, EVIDENCE_APPLY_GROUPS);
  if (handled > 0) {
    await saveSummary(run.id, 'publishing', summary);
    return { done: false, status: 'publishing' };
  }
  await finishApply(actor, run, summary);
  return { done: true, status: 'published' };
}

// ---------------------------------------------------------------------------------------------
// Owner answer 6: mark the rest filed on their due date
// ---------------------------------------------------------------------------------------------

export interface MarkRestInput {
  /** The first and last month of the range, "2026-04" and "2026-05". */
  from: string;
  to: string;
  /** True to list what would be marked without changing anything. */
  dryRun?: boolean;
  /**
   * True to also mark open filings that have a proof attached but no filed date, because the proof
   * did not show one. They get their own note. Without it, only filings with no proof are marked.
   */
  includeWithProof?: boolean;
}

export interface MarkRestItem {
  instanceId: string;
  obligationId: string;
  name: string;
  periodLabel: string | null;
  dueDate: string;
  /** True when a proof is attached but no filed date was found in it. */
  withProof: boolean;
}

export interface MarkRestResult {
  items: MarkRestItem[];
  marked: number;
  /** Open filings in the range that are not due yet, so they stay open. */
  notDueYet: number;
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Owner answer 6: open filings in a month range that have no proof and no filed date are marked
 * filed on their due date, with a note that says so. Monthly filings count by their period month,
 * any other filing by the month it is due. A filing not due yet stays open (never a future date),
 * and a filed one is never touched. Admins and managers only.
 */
export async function markRestFiledOnDueDate(ctx: AuthContext, engagementId: string, input: MarkRestInput): Promise<MarkRestResult> {
  const eng = await reachableFor(ctx, engagementId, mayPublish);
  if (!MONTH_RE.test(input.from) || !MONTH_RE.test(input.to) || input.from > input.to) throw new EvidenceError('Choose a month range, the first month first.');
  const today = todayIsoInIndia();
  const open = await db
    .select({
      id: complianceInstances.id,
      obligationId: complianceInstances.obligationId,
      dueDate: complianceInstances.dueDate,
      periodStart: complianceInstances.periodStart,
      periodLabel: complianceInstances.periodLabel,
      evidenceUrl: complianceInstances.evidenceUrl,
    })
    .from(complianceInstances)
    .where(and(eq(complianceInstances.engagementId, eng.id), ne(complianceInstances.status, 'filed'), isNull(complianceInstances.filedOn)))
    .orderBy(asc(complianceInstances.dueDate));
  const inRange = open.filter((r) => {
    const monthly = obligationById(r.obligationId)?.frequency === 'monthly' && r.periodStart;
    const month = String(monthly ? r.periodStart : r.dueDate).slice(0, 7);
    return month >= input.from && month <= input.to;
  });
  const ids = inRange.map((r) => r.id);
  const withProof = ids.length
    ? new Set(
        (
          await db
            .selectDistinct({ instanceId: complianceInstanceProofs.instanceId })
            .from(complianceInstanceProofs)
            .where(inArray(complianceInstanceProofs.instanceId, ids))
        ).map((r) => r.instanceId),
      )
    : new Set<string>();
  const hasProof = (r: (typeof inRange)[number]) => withProof.has(r.id) || Boolean(r.evidenceUrl?.trim());
  const candidates = inRange.filter((r) => input.includeWithProof || !hasProof(r));
  const due = candidates.filter((r) => String(r.dueDate).slice(0, 10) <= today);
  const items: MarkRestItem[] = due.map((r) => ({
    instanceId: r.id,
    obligationId: r.obligationId,
    name: obligationById(r.obligationId)?.particular ?? r.obligationId,
    periodLabel: r.periodLabel ?? null,
    dueDate: String(r.dueDate).slice(0, 10),
    withProof: hasProof(r),
  }));
  const result: MarkRestResult = { items, marked: 0, notDueYet: candidates.length - due.length };
  if (input.dryRun) return result;
  for (const item of items) {
    try {
      await markFilingFiled(ctx, item.instanceId, { filedOn: item.dueDate, note: item.withProof ? PROOF_NO_DATE_NOTE : ASSUMED_FILED_NOTE, source: 'import' });
      result.marked += 1;
    } catch (error) {
      // A filing filed meanwhile is left as it is.
      if (!(error instanceof FilingStatusError && error.status === 409)) throw error;
    }
  }
  await recordAuditEvent(ctx, {
    engagementId: eng.id,
    action: 'onboarding.evidence.mark_rest',
    summary: `Marked ${result.marked} filing${result.marked === 1 ? '' : 's'} filed on their due dates (${input.from} to ${input.to}); ${
      input.includeWithProof ? 'no filed date was found for them' : 'no proof was found for them'
    }`,
    metadata: { from: input.from, to: input.to, marked: result.marked, includeWithProof: Boolean(input.includeWithProof) },
  });
  return result;
}
