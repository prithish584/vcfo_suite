import 'server-only';

import { createHash } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { AuthContext } from '@/auth/guards';
import { db } from '@/db/client';
import {
  complianceImportAliases,
  complianceImportRows,
  complianceImports,
  complianceInstanceDetails,
  complianceInstances,
  profiles,
} from '@/db/schema';
import type {
  ComplianceImportAliasTarget,
  ComplianceImportRecord,
  ComplianceImportRowRecord,
  ComplianceImportStatus,
} from '@/db/schema-onboarding';
import { systemActorContext } from '@/db/repositories/actor-context';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { saveTrackerHistory } from '@/db/repositories/compliance-history';
import { upsertFilingDetails, type FilingDetailsPatch } from '@/db/repositories/client-compliances';
import { systemGenerateComplianceInstances } from '@/db/repositories/compliance';
import { upsertEngagementObligations } from '@/db/repositories/engagement-obligations';
import { markOnboardingStep } from '@/db/repositories/engagement-onboarding';
import { getEngagementById } from '@/db/repositories/engagements/read';
import type { EngagementDbRow } from '@/db/repositories/engagements/scope';
import { FilingStatusError, markFilingFiled } from '@/db/repositories/filing-status';
import { ACTIVITY_SEED } from '@/data/compliance-activities';
import { isAdminOrManager, isStaffRole } from '@/lib/auth';
import { obligationById } from '@/lib/compliance/obligations-seed';
import { periodKeyForInstance } from '@/lib/compliance/period-key';
import { MAX_TRACKER_BYTES, PUBLISH_CHUNK_ROWS, PUBLISH_STALE_MS, isTrackerFileName } from '@/lib/onboarding/import/constants';
import { trackerObligations } from '@/lib/onboarding/import/profile';
import { ANY_KEY, OBLIGATION_FAMILIES, aliasKeysOf, normaliseAliasKey } from '@/lib/onboarding/tracker/aliases';
import { parseTrackerWorkbook, remarkFacts } from '@/lib/onboarding/tracker/parse';
import { formatIsoDay, resolveTrackerRows, trackFromMonth } from '@/lib/onboarding/tracker/resolve';
import type {
  AliasRecord,
  ImportRowOutcome,
  InstanceForMatch,
  ResolvedTrackerRow,
  TrackerIssue,
  TrackerRow,
  TrackerSheet,
  TrackerSummary,
} from '@/lib/onboarding/tracker/types';
import { defaultTrackFrom } from '@/lib/projects/start-point';
import { appEngagementId, engagementDbId } from '@/lib/projects/legacy-engagement-ids';
import { todayIsoInIndia } from '@/lib/statutory-calendar/fy';

/**
 * COMPLIANCE IMPORTS — a client's monthly compliance tracker (an Excel workbook) read into the
 * app's filing calendar (client onboarding M3, migration 0081). One `compliance_imports` row per
 * uploaded or picked workbook, and one `compliance_import_rows` row per tracker row with what the
 * import does with it.
 *
 *   preview  The workbook is parsed and resolved (`src/lib/onboarding/tracker/`) against the firm
 *            aliases and the project's calendar. Nothing on the calendar changes.
 *   publish  The calendar is built first, then each matched row with a filed date marks its filing
 *            filed on that date (`markFilingFiled`), and an ARN or amount in the Remarks fills the
 *            filing details where they are empty (`upsertFilingDetails`). A filing the app already
 *            has as filed on the same date is `already_filed`; on a different date it is a
 *            `conflict`, and nothing is overwritten. A future date is `invalid_date`.
 *
 * >>> ACCESS CONTROL <<<
 * A project is reachable only through `getEngagementById`, so admins see every project, managers
 * their own and project leads the ones they lead. Clients never see imports.
 *   read, upload, preview  staff who reach the project (`isStaffRole`), never from a chat read copy.
 *   publish, resume        admins and managers (`isAdminOrManager`) who reach the project.
 *   firm aliases           read by any staff member; written by admins and managers only, because
 *                          one alias answers for every client of the firm.
 *   suggest profile        admins and managers (`upsertEngagementObligations` checks it again).
 *
 * The publish runs as the person who started it, in steps (`systemPublishTrackerChunk`), from the
 * `compliance-import-publish` job or inline when Inngest is missing (`src/jobs/compliance-import.ts`).
 * The `system*` functions are the documented exception for that job: they take the import id only,
 * and rebuild the actor's AuthContext from `published_by` before any write (`systemActorContext`),
 * so every filing write still goes through the scoped repositories as that person.
 */

// ---------------------------------------------------------------------------------------------
// Types the routes and the page read
// ---------------------------------------------------------------------------------------------

/** Where a publish stands. Kept in `compliance_imports.summary.publish`. */
export interface TrackerPublishProgress {
  startedAt: string;
  /** The last time a step of the publish wrote progress; a stale one may be resumed. */
  at: string;
  startedBy: string;
  calendarBuilt: boolean;
  /** Rows handled so far, over every run of this publish. */
  processed: number;
  /** Rows with a filed date waiting to be handled when the publish started. */
  total: number;
  finishedAt?: string;
}

/** `compliance_imports.summary`: the resolver's summary, the parse warnings and the publish progress. */
export interface TrackerImportSummary extends TrackerSummary {
  warnings: TrackerIssue[];
  publish?: TrackerPublishProgress;
}

export interface TrackerImportListItem {
  id: string;
  fileName: string | null;
  source: 'upload' | 'sharepoint';
  status: ComplianceImportStatus;
  trackFrom: string | null;
  totals: TrackerSummary['totals'] | null;
  error: string | null;
  createdAt: string;
  createdByName: string | null;
  publishedAt: string | null;
  publishedByName: string | null;
  /** A publish that stopped (failed, or quiet for too long) that a manager may resume. */
  canResume: boolean;
}

export interface TrackerImportRowView {
  id: string;
  sheet: string;
  rowNumber: number;
  period: string | null;
  act: string;
  form: string;
  section: string | null;
  hidden: boolean;
  dueRaw: string;
  dueOn: string | null;
  filedRaw: string;
  /** The date the Filed Date cell gave. */
  filedOn: string | null;
  /** The date a publish sets (a collapsed block's date on the row that stands for it), or null. */
  publishFiledOn: string | null;
  remarks: string;
  obligationId: string | null;
  activityKey: string | null;
  periodKey: string | null;
  instanceId: string | null;
  outcome: ImportRowOutcome;
  message: string | null;
  aliasRule: string | null;
}

export interface TrackerImportView extends TrackerImportListItem {
  /** The app id of the engagement. */
  engagementId: string;
  summary: TrackerImportSummary | null;
  rows: TrackerImportRowView[];
}

export interface TrackerImportsState {
  engagementId: string;
  imports: TrackerImportListItem[];
  /** Staff who reach the project upload and preview. */
  canEdit: boolean;
  /** Admins and managers publish, resume and suggest the profile. */
  canPublish: boolean;
  /** Admins and managers save firm aliases. */
  canMapAliases: boolean;
}

export interface TrackerFileInput {
  fileName: string;
  bytes: Uint8Array;
  /** The SharePoint file the workbook came from, when it was picked there. */
  source?: { driveId: string; itemId: string } | null;
}

export interface ImportAliasInput {
  act: string;
  form: string;
  target: ComplianceImportAliasTarget;
  obligationId?: string | null;
  activityKey?: string | null;
  /** `pair` (default) maps this act and form; `act` maps every form under this act. */
  scope?: 'pair' | 'act';
}

export interface ImportAliasView extends AliasRecord {
  id: string;
  createdAt: string;
}

/** An import problem a route shows as it is, with its HTTP status. */
export class TrackerImportError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409 = 400,
  ) {
    super(message);
    this.name = 'TrackerImportError';
  }
}

// ---------------------------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------------------------

/** The most rows one import keeps. A tracker is a few hundred; more means the wrong file. */
export const MAX_IMPORT_ROWS = 5000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mayEdit(ctx: AuthContext): boolean {
  return isStaffRole(ctx.role) && !ctx.chat;
}

function mayPublish(ctx: AuthContext): boolean {
  return isAdminOrManager(ctx.role) && !ctx.chat;
}

/** The engagement when this person may see its imports, else null. */
async function reachable(ctx: AuthContext, engagementId: string): Promise<EngagementDbRow | null> {
  if (!isStaffRole(ctx.role)) return null;
  const dbId = engagementDbId(engagementId);
  if (!UUID.test(dbId)) return null;
  return getEngagementById(ctx, dbId);
}

async function reachableFor(ctx: AuthContext, engagementId: string, allowed: (ctx: AuthContext) => boolean): Promise<EngagementDbRow> {
  if (!allowed(ctx)) throw new TrackerImportError('You cannot do this for the project.', 403);
  const eng = await reachable(ctx, engagementId);
  if (!eng) throw new TrackerImportError('This project is not available.', 404);
  return eng;
}

/** One tracker import of one engagement (database id), or null. */
async function importOf(engagementDbIdValue: string, importId: string): Promise<ComplianceImportRecord | null> {
  if (!UUID.test(importId)) return null;
  const [row] = await db
    .select()
    .from(complianceImports)
    .where(and(eq(complianceImports.id, importId), eq(complianceImports.engagementId, engagementDbIdValue), eq(complianceImports.kind, 'tracker')))
    .limit(1);
  return row ?? null;
}

async function importFor(ctx: AuthContext, engagementId: string, importId: string, allowed: (ctx: AuthContext) => boolean) {
  const eng = await reachableFor(ctx, engagementId, allowed);
  const imp = await importOf(eng.id, importId);
  if (!imp) throw new TrackerImportError('This import is not available.', 404);
  return { eng, imp };
}

// ---------------------------------------------------------------------------------------------
// Reads shared by the preview and the publish
// ---------------------------------------------------------------------------------------------

/** Every firm alias, as the resolver reads them (firm-wide; read inside scoped functions only). */
async function firmAliases(): Promise<AliasRecord[]> {
  const rows = await db.select().from(complianceImportAliases);
  return rows.map((r) => ({ actKey: r.actKey, formKey: r.formKey, target: r.target, obligationId: r.obligationId, activityKey: r.activityKey }));
}

/**
 * The engagement's calendar rows keyed by period key. When two rows share a key, the filed one
 * wins, else the earlier due date, so the import never marks a second copy of a filed return.
 */
async function calendarByKey(engagementDbIdValue: string): Promise<Map<string, InstanceForMatch>> {
  const rows = await db
    .select({
      id: complianceInstances.id,
      obligationId: complianceInstances.obligationId,
      dueDate: complianceInstances.dueDate,
      periodStart: complianceInstances.periodStart,
      periodEnd: complianceInstances.periodEnd,
      status: complianceInstances.status,
      filedOn: complianceInstances.filedOn,
    })
    .from(complianceInstances)
    .where(eq(complianceInstances.engagementId, engagementDbIdValue))
    .orderBy(asc(complianceInstances.dueDate));
  const byKey = new Map<string, InstanceForMatch>();
  for (const r of rows) {
    let key: string;
    try {
      key = periodKeyForInstance({ obligationId: r.obligationId, dueDate: String(r.dueDate), periodStart: r.periodStart, periodEnd: r.periodEnd });
    } catch {
      continue;
    }
    const current = byKey.get(key);
    if (current && (current.status === 'filed' || r.status !== 'filed')) continue;
    byKey.set(key, { id: r.id, key, status: r.status, filedOn: r.filedOn ? String(r.filedOn).slice(0, 10) : null });
  }
  return byKey;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

function summaryOf(imp: Pick<ComplianceImportRecord, 'summary'>): TrackerImportSummary | null {
  return (imp.summary as unknown as TrackerImportSummary | null) ?? null;
}

function isStale(imp: Pick<ComplianceImportRecord, 'status' | 'summary'>, now = Date.now()): boolean {
  if (imp.status !== 'publishing') return false;
  const at = summaryOf(imp)?.publish?.at;
  return !at || now - new Date(at).getTime() > PUBLISH_STALE_MS;
}

async function namesOf(ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (!wanted.length) return new Map();
  const rows = await db.select({ id: profiles.id, name: profiles.name, email: profiles.email }).from(profiles).where(inArray(profiles.id, wanted));
  return new Map(rows.map((r) => [r.id, r.name?.trim() || r.email] as const));
}

function listItem(imp: ComplianceImportRecord, names: Map<string, string>, ctx: AuthContext): TrackerImportListItem {
  const summary = summaryOf(imp);
  return {
    id: imp.id,
    fileName: imp.fileName,
    source: imp.sourceItemId ? 'sharepoint' : 'upload',
    status: imp.status,
    trackFrom: imp.trackFrom ? String(imp.trackFrom) : null,
    totals: summary?.totals ?? null,
    error: imp.error,
    createdAt: imp.createdAt.toISOString(),
    createdByName: imp.createdBy ? names.get(imp.createdBy) ?? null : null,
    publishedAt: iso(imp.publishedAt),
    publishedByName: imp.publishedBy ? names.get(imp.publishedBy) ?? null : null,
    canResume: mayPublish(ctx) && (imp.status === 'failed' || isStale(imp)),
  };
}

function rowView(r: ComplianceImportRowRecord): TrackerImportRowView {
  return {
    id: r.id,
    sheet: r.sheet ?? '',
    rowNumber: r.rowNumber ?? 0,
    period: r.period,
    act: r.act ?? '',
    form: r.form ?? '',
    section: r.section,
    hidden: r.hidden,
    dueRaw: r.dueRaw ?? '',
    dueOn: r.dueOn ? String(r.dueOn) : null,
    filedRaw: r.filedRaw ?? '',
    filedOn: r.filedOn ? String(r.filedOn) : null,
    publishFiledOn: r.publishFiledOn ? String(r.publishFiledOn) : null,
    remarks: r.remarks ?? '',
    obligationId: r.obligationId,
    activityKey: r.activityKey,
    periodKey: r.periodKey,
    instanceId: r.instanceId,
    outcome: (r.outcome ?? 'matched') as ImportRowOutcome,
    message: r.message,
    aliasRule: r.aliasRule,
  };
}

async function viewOf(ctx: AuthContext, imp: ComplianceImportRecord): Promise<TrackerImportView> {
  const [rows, names] = await Promise.all([
    db
      .select()
      .from(complianceImportRows)
      .where(eq(complianceImportRows.importId, imp.id))
      .orderBy(asc(complianceImportRows.sheetIndex), asc(complianceImportRows.rowNumber)),
    namesOf([imp.createdBy, imp.publishedBy]),
  ]);
  return { ...listItem(imp, names, ctx), engagementId: appEngagementId(imp.engagementId), summary: summaryOf(imp), rows: rows.map(rowView) };
}

// ---------------------------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------------------------

/** A stored row as the resolver reads it, so a preview can be resolved again without the file. */
function trackerRowOf(r: ComplianceImportRowRecord): TrackerRow {
  return {
    sheet: r.sheet ?? '',
    sheetIndex: r.sheetIndex ?? 0,
    period: r.period ?? '',
    rowNumber: r.rowNumber ?? 0,
    act: r.act ?? '',
    form: r.form ?? '',
    section: r.section,
    dueRaw: r.dueRaw ?? '',
    dueOn: r.dueOn ? String(r.dueOn) : null,
    dueError: r.dueError,
    filedRaw: r.filedRaw ?? '',
    filedOn: r.filedOn ? String(r.filedOn) : null,
    filedError: r.filedError,
    remarks: r.remarks ?? '',
    hidden: r.hidden,
  };
}

/** The sheets the summary keeps, in the shape the resolver's summary reads. */
function sheetsOf(summary: TrackerImportSummary | null): TrackerSheet[] {
  return (summary?.sheets ?? []).map((s, index) => ({
    name: s.sheet,
    index,
    status: s.status,
    period: s.period,
    titlePeriod: null,
    headerRow: null,
    dateOrder: 'dmy',
    rowCount: s.rows,
  }));
}

/** The columns of one import row: the parsed row and what the resolver made of it. */
function rowValues(importId: string, parsed: TrackerRow, resolved: ResolvedTrackerRow) {
  return {
    importId,
    sheet: parsed.sheet,
    sheetIndex: parsed.sheetIndex,
    period: parsed.period,
    rowNumber: parsed.rowNumber,
    act: parsed.act,
    form: parsed.form,
    section: parsed.section,
    hidden: parsed.hidden,
    dueRaw: parsed.dueRaw,
    dueOn: parsed.dueOn,
    dueError: parsed.dueError,
    filedRaw: parsed.filedRaw,
    filedOn: parsed.filedOn,
    filedError: parsed.filedError,
    publishFiledOn: resolved.filedOn,
    remarks: parsed.remarks,
    obligationId: resolved.obligationId,
    activityKey: resolved.activityKey,
    periodKey: resolved.periodKey,
    aliasRule: resolved.aliasRule ? `${resolved.aliasSource === 'firm' ? '' : 'default: '}${resolved.aliasRule}` : null,
    instanceId: resolved.instanceId,
    outcome: resolved.outcome,
    message: resolved.message,
  };
}

/**
 * The rows to store. `filed_on` keeps the cell's own date, so a second resolve starts from the
 * tracker as it was; `publish_filed_on` keeps the date a publish sets, which for the row that
 * stands for a collapsed block is the block's date.
 */
function insertableRows(importId: string, rows: readonly TrackerRow[], resolved: readonly ResolvedTrackerRow[]) {
  return rows.map((row, i) => rowValues(importId, row, resolved[i]!));
}

async function insertRows(importId: string, values: ReturnType<typeof insertableRows>): Promise<void> {
  for (let i = 0; i < values.length; i += 500) {
    await db.insert(complianceImportRows).values(values.slice(i, i + 500));
  }
}

function trackFromOf(eng: EngagementDbRow): string {
  return `${trackFromMonth(eng.complianceStartOn ?? defaultTrackFrom(todayIsoInIndia()))}-01`;
}

/** Parses and resolves a workbook for one engagement; reads only. Throws the parser's refusal. */
async function readTracker(eng: EngagementDbRow, file: TrackerFileInput) {
  const fileName = file.fileName.trim().slice(0, 300) || 'tracker.xlsx';
  if (!isTrackerFileName(fileName)) throw new TrackerImportError('Upload the tracker as an .xlsx file.');
  if (file.bytes.byteLength > MAX_TRACKER_BYTES) throw new TrackerImportError('The file is larger than 10 MB, so it is not a compliance tracker.');

  const parsed = await parseTrackerWorkbook(file.bytes);
  if (parsed.errors.length) throw new TrackerImportError(parsed.errors[0]!.message);
  if (parsed.rows.length > MAX_IMPORT_ROWS) {
    throw new TrackerImportError(`The tracker has ${parsed.rows.length} rows; an import takes at most ${MAX_IMPORT_ROWS}. Remove old sheets and try again.`);
  }
  const trackFrom = trackFromOf(eng);
  const [aliases, calendar] = await Promise.all([firmAliases(), calendarByKey(eng.id)]);
  const resolved = resolveTrackerRows(parsed, { trackFrom, firmAliases: aliases, instances: [...calendar.values()], today: todayIsoInIndia() });
  const summary: TrackerImportSummary = { ...resolved.summary, warnings: parsed.warnings.slice(0, 200) };
  return { fileName, trackFrom, parsed, resolved, summary };
}

/**
 * What an import of this workbook would hold, without storing anything: the Ask card shows it
 * before a person approves the import. Staff who reach the project only.
 */
export async function dryRunTrackerImport(ctx: AuthContext, engagementId: string, file: TrackerFileInput): Promise<TrackerImportSummary> {
  const eng = await reachableFor(ctx, engagementId, (c) => isStaffRole(c.role));
  return (await readTracker(eng, file)).summary;
}

/**
 * Reads an uploaded or picked tracker and stores its preview. Nothing on the calendar changes.
 * A file that is not a tracker is refused with the parser's reason and nothing is stored.
 */
export async function createTrackerImport(ctx: AuthContext, engagementId: string, file: TrackerFileInput): Promise<TrackerImportView> {
  const eng = await reachableFor(ctx, engagementId, mayEdit);
  const { fileName, trackFrom, parsed, resolved, summary } = await readTracker(eng, file);

  const [created] = await db
    .insert(complianceImports)
    .values({
      engagementId: eng.id,
      kind: 'tracker',
      fileName,
      fileSha256: createHash('sha256').update(file.bytes).digest('hex'),
      sourceDriveId: file.source?.driveId ?? null,
      sourceItemId: file.source?.itemId ?? null,
      status: 'preview',
      summary: summary as unknown as Record<string, unknown>,
      trackFrom,
      createdBy: ctx.userId,
    })
    .returning();
  await insertRows(created!.id, insertableRows(created!.id, parsed.rows, resolved.rows));
  await recordAuditEvent(ctx, {
    engagementId: eng.id,
    action: 'onboarding.import.preview',
    summary: `Previewed the compliance tracker ${fileName}: ${resolved.summary.totals.rows} rows, ${resolved.summary.totals.withFiledDate} with a filed date`,
    metadata: { importId: created!.id, fileName, source: file.source ? 'sharepoint' : 'upload', totals: resolved.summary.totals },
  });
  return viewOf(ctx, created!);
}

/**
 * Resolves a stored preview again with the firm aliases and the calendar as they are now, after
 * an alias is saved or the profile changes. Only a preview that was not published can change.
 */
async function reresolve(imp: ComplianceImportRecord, eng: EngagementDbRow): Promise<ComplianceImportRecord> {
  if (imp.status !== 'preview') return imp;
  const stored = await db
    .select()
    .from(complianceImportRows)
    .where(eq(complianceImportRows.importId, imp.id))
    .orderBy(asc(complianceImportRows.sheetIndex), asc(complianceImportRows.rowNumber));
  const rows = stored.map(trackerRowOf);
  const previous = summaryOf(imp);
  const [aliases, calendar] = await Promise.all([firmAliases(), calendarByKey(eng.id)]);
  const resolved = resolveTrackerRows(
    { rows, sheets: sheetsOf(previous) },
    { trackFrom: imp.trackFrom ? String(imp.trackFrom) : trackFromOf(eng), firmAliases: aliases, instances: [...calendar.values()], today: todayIsoInIndia() },
  );
  const summary: TrackerImportSummary = { ...resolved.summary, warnings: previous?.warnings ?? [] };
  const values = insertableRows(imp.id, rows, resolved.rows);
  const updated = await db.transaction(async (tx) => {
    // Only a row still in preview changes, so a publish that started meanwhile is never undone.
    const [row] = await tx
      .update(complianceImports)
      .set({ summary: summary as unknown as Record<string, unknown> })
      .where(and(eq(complianceImports.id, imp.id), eq(complianceImports.status, 'preview')))
      .returning();
    if (!row) return null;
    await tx.delete(complianceImportRows).where(eq(complianceImportRows.importId, imp.id));
    for (let i = 0; i < values.length; i += 500) await tx.insert(complianceImportRows).values(values.slice(i, i + 500));
    return row;
  });
  return updated ?? imp;
}

/** The imports of one project, newest first, or null when it is not reachable. */
export async function listTrackerImports(ctx: AuthContext, engagementId: string): Promise<TrackerImportsState | null> {
  if (ctx.chat && !isStaffRole(ctx.role)) return null;
  const eng = await reachable(ctx, engagementId);
  if (!eng) return null;
  const rows = await db
    .select()
    .from(complianceImports)
    .where(and(eq(complianceImports.engagementId, eng.id), eq(complianceImports.kind, 'tracker')))
    .orderBy(desc(complianceImports.createdAt))
    .limit(50);
  const names = await namesOf(rows.flatMap((r) => [r.createdBy, r.publishedBy]));
  return {
    engagementId: appEngagementId(eng.id),
    imports: rows.map((r) => listItem(r, names, ctx)),
    canEdit: mayEdit(ctx),
    canPublish: mayPublish(ctx),
    canMapAliases: mayPublish(ctx),
  };
}

/** One import with its rows, or null when the project or the import is not reachable. */
export async function getTrackerImport(ctx: AuthContext, engagementId: string, importId: string): Promise<TrackerImportView | null> {
  const eng = await reachable(ctx, engagementId);
  if (!eng) return null;
  const imp = await importOf(eng.id, importId);
  return imp ? viewOf(ctx, imp) : null;
}

/** Resolves a preview again (after the calendar or the aliases changed) and returns it. */
export async function refreshTrackerImport(ctx: AuthContext, engagementId: string, importId: string): Promise<TrackerImportView> {
  const { eng, imp } = await importFor(ctx, engagementId, importId, mayEdit);
  if (imp.status !== 'preview') throw new TrackerImportError('Only a preview can be checked again. Upload the tracker again to start a new one.', 409);
  return viewOf(ctx, await reresolve(imp, eng));
}

// ---------------------------------------------------------------------------------------------
// Firm aliases
// ---------------------------------------------------------------------------------------------

/** The firm's saved aliases, newest first. Any staff member reads them. */
export async function listImportAliases(ctx: AuthContext): Promise<ImportAliasView[]> {
  if (!isStaffRole(ctx.role)) return [];
  const rows = await db.select().from(complianceImportAliases).orderBy(desc(complianceImportAliases.createdAt));
  return rows.map((r) => ({
    id: r.id,
    actKey: r.actKey,
    formKey: r.formKey,
    target: r.target,
    obligationId: r.obligationId,
    activityKey: r.activityKey,
    createdAt: r.createdAt.toISOString(),
  }));
}

const ACTIVITY_IDS = new Set(ACTIVITY_SEED.map((a) => a.id));

/** Checks an alias names a real target, and returns the keys it is stored under. */
export function aliasRecordOf(input: ImportAliasInput): AliasRecord {
  const keys = aliasKeysOf(input.act, input.form);
  const actKey = keys.actKey;
  const formKey = input.scope === 'act' || !keys.formKey ? ANY_KEY : keys.formKey;
  if (!actKey && formKey === ANY_KEY) throw new TrackerImportError('The row has no act or form text to remember.');
  const record: AliasRecord = { actKey: actKey || ANY_KEY, formKey, target: input.target, obligationId: null, activityKey: null };
  if (input.target === 'obligation') {
    const id = input.obligationId?.trim() ?? '';
    if (!obligationById(id) && !OBLIGATION_FAMILIES.includes(id)) throw new TrackerImportError('Choose a filing from the list.');
    record.obligationId = id;
  } else if (input.target === 'activity') {
    const key = input.activityKey?.trim() ?? '';
    if (!ACTIVITY_IDS.has(key)) throw new TrackerImportError('Choose an activity from the list.');
    record.activityKey = key;
  } else if (input.target !== 'ignore') {
    throw new TrackerImportError('Choose a filing, an activity or Ignore.');
  }
  return record;
}

/**
 * Saves a firm alias (admins and managers): this act and form text means this filing, this
 * activity, or nothing to import. Every later import reads it before the default rules, so the
 * next client with the same row needs no fix. With `refresh`, that preview is resolved again.
 */
export async function saveImportAlias(
  ctx: AuthContext,
  input: ImportAliasInput,
  refresh?: { engagementId: string; importId: string },
): Promise<{ alias: AliasRecord; import: TrackerImportView | null }> {
  if (!mayPublish(ctx)) throw new TrackerImportError('Only a manager or an admin can save a firm mapping.', 403);
  const alias = aliasRecordOf(input);
  // A refresh target is checked before the firm-wide write, so a wrong project id writes nothing.
  const target = refresh ? await importFor(ctx, refresh.engagementId, refresh.importId, mayEdit) : null;
  const now = new Date();
  await db
    .insert(complianceImportAliases)
    .values({ ...alias, createdBy: ctx.userId, createdAt: now })
    .onConflictDoUpdate({
      target: [complianceImportAliases.actKey, complianceImportAliases.formKey],
      set: { target: alias.target, obligationId: alias.obligationId, activityKey: alias.activityKey, createdBy: ctx.userId, createdAt: now },
    });
  const what = alias.target === 'obligation' ? alias.obligationId : alias.target === 'activity' ? alias.activityKey : 'ignore';
  await recordAuditEvent(ctx, {
    engagementId: target?.eng.id ?? null,
    action: 'onboarding.import.alias',
    summary: `Saved the tracker mapping "${input.act}${input.form ? ` | ${input.form}` : ''}" to ${what}`,
    metadata: { actKey: alias.actKey, formKey: alias.formKey, target: alias.target, obligationId: alias.obligationId ?? null, activityKey: alias.activityKey ?? null },
  });
  if (!target) return { alias, import: null };
  return { alias, import: await viewOf(ctx, await reresolve(target.imp, target.eng)) };
}

/** Removes one firm alias (admins and managers), so its rows fall back to the default rules. */
export async function removeImportAlias(ctx: AuthContext, aliasId: string): Promise<boolean> {
  if (!mayPublish(ctx)) throw new TrackerImportError('Only a manager or an admin can change a firm mapping.', 403);
  if (!UUID.test(aliasId)) return false;
  const removed = await db.delete(complianceImportAliases).where(eq(complianceImportAliases.id, aliasId)).returning({ id: complianceImportAliases.id });
  return removed.length > 0;
}

/** The normalised keys a row is looked up under, for the page to match rows with saved aliases. */
export function importAliasKeys(act: string, form: string): { actKey: string; formKey: string } {
  return { actKey: normaliseAliasKey(act), formKey: normaliseAliasKey(form) };
}

// ---------------------------------------------------------------------------------------------
// Suggest profile from tracker
// ---------------------------------------------------------------------------------------------

/**
 * "Suggest profile from tracker" (admins and managers): an `include` row, source `tracker`, for
 * every catalogue obligation the tracker names (or the ones chosen from that list). Rows a person
 * set by hand are kept. The calendar is then rebuilt now, and a preview is resolved again so its
 * rows find the new periods.
 */
export async function suggestProfileFromTracker(
  ctx: AuthContext,
  engagementId: string,
  importId: string,
  chosen?: readonly string[],
): Promise<{ written: number; keptManual: string[]; obligationIds: string[]; import: TrackerImportView }> {
  const { eng, imp } = await importFor(ctx, engagementId, importId, mayPublish);
  const rows = await db
    .select({ obligationId: complianceImportRows.obligationId, outcome: complianceImportRows.outcome })
    .from(complianceImportRows)
    .where(and(eq(complianceImportRows.importId, imp.id), isNotNull(complianceImportRows.obligationId)));
  const mentioned = trackerObligations(rows.map((r) => ({ obligationId: r.obligationId, outcome: (r.outcome ?? 'matched') as ImportRowOutcome })));
  const wanted = chosen ? new Set(chosen) : null;
  const ids = mentioned.map((m) => m.obligationId).filter((id) => !wanted || wanted.has(id));
  const note = `Named in the tracker ${imp.fileName ?? ''}`.trim().slice(0, 500);
  const result = await upsertEngagementObligations(
    ctx,
    appEngagementId(eng.id),
    ids.map((obligationId) => ({ obligationId, mode: 'include' as const, note })),
    'tracker',
  );
  if (result.written > 0) await systemGenerateComplianceInstances(new Date(), { engagementDbId: eng.id });
  await recordAuditEvent(ctx, {
    engagementId: eng.id,
    action: 'onboarding.import.profile',
    summary: `Compliance profile from the tracker: ${result.written} filings switched on${result.keptManual.length ? `, ${result.keptManual.length} kept as set by hand` : ''}`,
    metadata: { importId: imp.id, obligationIds: ids, keptManual: result.keptManual },
  });
  return { written: result.written, keptManual: result.keptManual, obligationIds: ids, import: await viewOf(ctx, await reresolve(imp, eng)) };
}

// ---------------------------------------------------------------------------------------------
// Publish
// ---------------------------------------------------------------------------------------------

/** A row the publish handles: a matched obligation row with a filed date. */
export interface PublishRowInput {
  sheet: string | null;
  rowNumber: number | null;
  filedOn: string;
  remarks: string | null;
}

export interface PublishRowResult {
  outcome: ImportRowOutcome;
  message: string | null;
  instanceId: string | null;
}

/** What the filing details hold now; the import fills a field only when it is empty. */
export interface ExistingDetails {
  acknowledgementNo: string | null;
  amountPaid: string | null;
}

/** The reference number of the Remarks most like an ARN, and the amount, as a details patch. */
export function detailsFromRemarks(remarks: string | null | undefined, existing: ExistingDetails | null): FilingDetailsPatch {
  const facts = remarkFacts(remarks ?? '');
  const order = ['arn', 'ack', 'token', 'trrn', 'challan', 'cin'];
  const rank = (label: string) => {
    const i = order.findIndex((o) => label.startsWith(o));
    return i === -1 ? order.length : i;
  };
  const best = [...facts.references].sort((a, b) => rank(a.label) - rank(b.label))[0];
  const patch: FilingDetailsPatch = {};
  if (best && !existing?.acknowledgementNo?.trim()) patch.acknowledgementNo = best.value.slice(0, 100);
  if (facts.amount !== null && facts.amount > 0 && !existing?.amountPaid) patch.amountPaid = facts.amount.toFixed(2);
  return patch;
}

/** The filed date of one calendar row now, for a 409 on a row the calendar read showed open. */
async function currentFiledOn(instanceId: string): Promise<string | null> {
  const [row] = await db.select({ filedOn: complianceInstances.filedOn }).from(complianceInstances).where(eq(complianceInstances.id, instanceId)).limit(1);
  return row?.filedOn ? String(row.filedOn).slice(0, 10) : null;
}

/**
 * Publishes one row as `ctx`: marks the filing filed on the tracker's date, then fills an empty
 * ARN or amount from the Remarks. Never overwrites: a filing already filed on the same date is
 * `already_filed`, on another date a `conflict`. A future date is `invalid_date`. A refusal of the
 * filing repository is the row's `error`; anything else is thrown, so the publish stops and can
 * be resumed.
 */
export async function publishImportRow(
  ctx: AuthContext,
  row: PublishRowInput,
  instance: Pick<InstanceForMatch, 'id' | 'status' | 'filedOn'> | null,
  options: { fileName: string | null; existing?: ExistingDetails | null; readFiledOn?: (instanceId: string) => Promise<string | null> },
): Promise<PublishRowResult> {
  if (!instance) {
    return {
      outcome: 'error',
      message: 'The calendar has no filing for this period. Switch the filing on in the compliance profile, build the calendar, then resume.',
      instanceId: null,
    };
  }
  const where = `${(row.sheet ?? '').trim()} row ${row.rowNumber ?? '?'}`;
  const note = `Imported from ${options.fileName ?? 'the tracker'} · ${where}`;
  let outcome: ImportRowOutcome;
  let message: string;
  try {
    await markFilingFiled(ctx, instance.id, { filedOn: row.filedOn, note, source: 'import' });
    outcome = 'filed';
    message = `Marked filed on ${formatIsoDay(row.filedOn)}.`;
  } catch (error) {
    if (!(error instanceof FilingStatusError)) throw error;
    if (error.status === 409) {
      const appDate = instance.status === 'filed' && instance.filedOn ? instance.filedOn : await (options.readFiledOn ?? currentFiledOn)(instance.id);
      if (!appDate || appDate === row.filedOn) {
        outcome = 'already_filed';
        message = appDate ? `Already filed in the app on ${formatIsoDay(appDate)}.` : 'Already filed in the app.';
      } else {
        return {
          outcome: 'conflict',
          message: `The app has this filed on ${formatIsoDay(appDate)}, but the tracker says ${formatIsoDay(row.filedOn)}. Nothing is overwritten.`,
          instanceId: instance.id,
        };
      }
    } else if (error.status === 400) {
      return { outcome: 'invalid_date', message: `${error.message}: the tracker says ${formatIsoDay(row.filedOn)}. Nothing was set.`, instanceId: instance.id };
    } else {
      return { outcome: 'error', message: error.message, instanceId: instance.id };
    }
  }
  const patch = detailsFromRemarks(row.remarks, options.existing ?? null);
  if (Object.keys(patch).length) {
    try {
      await upsertFilingDetails(ctx, instance.id, patch);
      const saved = [patch.acknowledgementNo ? `reference ${patch.acknowledgementNo}` : null, patch.amountPaid ? `amount ${patch.amountPaid}` : null].filter(Boolean);
      message += ` Saved ${saved.join(' and ')} from the remarks.`;
    } catch (error) {
      console.warn('[compliance-imports] filing details not saved', instance.id, error instanceof Error ? error.message.slice(0, 200) : error);
      message += ' The reference in the remarks could not be saved.';
    }
  }
  return { outcome, message, instanceId: instance.id };
}

/** Rows the publish still has to handle: matched obligation rows with a filed date. */
const pendingWhere = (importId: string) =>
  and(
    eq(complianceImportRows.importId, importId),
    eq(complianceImportRows.outcome, 'matched'),
    isNotNull(complianceImportRows.publishFiledOn),
    isNotNull(complianceImportRows.obligationId),
    isNotNull(complianceImportRows.periodKey),
  );

async function pendingCount(importId: string): Promise<number> {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(complianceImportRows).where(pendingWhere(importId));
  return Number(row?.n ?? 0);
}

/**
 * Starts a publish (`mode: 'publish'`, from a preview) or resumes one that stopped (`'resume'`,
 * from a failed publish or one quiet for ten minutes). Admins and managers only. The person who
 * starts it is the actor of every write. The caller then queues the job
 * (`queueTrackerPublish` in `src/jobs/compliance-import.ts`).
 */
export async function startTrackerPublish(
  ctx: AuthContext,
  engagementId: string,
  importId: string,
  mode: 'publish' | 'resume',
): Promise<TrackerImportView> {
  const { eng, imp } = await importFor(ctx, engagementId, importId, mayPublish);
  const from: ComplianceImportStatus | null =
    mode === 'publish' ? (imp.status === 'preview' ? 'preview' : null) : imp.status === 'failed' || isStale(imp) ? imp.status : null;
  if (!from) {
    const why =
      imp.status === 'published'
        ? 'This import is already published.'
        : imp.status === 'publishing'
          ? 'This import is being published now.'
          : mode === 'resume'
            ? 'Only a publish that stopped can be resumed.'
            : 'Only a preview can be published.';
    throw new TrackerImportError(why, 409);
  }
  if (mode === 'resume') {
    // A row that failed in an earlier run is tried again. A preview error has no period key, so it stays.
    await db
      .update(complianceImportRows)
      .set({ outcome: 'matched', message: null })
      .where(
        and(
          eq(complianceImportRows.importId, imp.id),
          eq(complianceImportRows.outcome, 'error'),
          isNotNull(complianceImportRows.publishFiledOn),
          isNotNull(complianceImportRows.obligationId),
          isNotNull(complianceImportRows.periodKey),
        ),
      );
  }
  const now = new Date().toISOString();
  const previous = summaryOf(imp);
  const publish: TrackerPublishProgress = {
    startedAt: previous?.publish?.startedAt ?? now,
    at: now,
    startedBy: ctx.name || ctx.email,
    calendarBuilt: false,
    processed: previous?.publish?.processed ?? 0,
    total: (previous?.publish?.processed ?? 0) + (await pendingCount(imp.id)),
  };
  const [row] = await db
    .update(complianceImports)
    .set({ status: 'publishing', publishedBy: ctx.userId, error: null, summary: { ...(previous ?? {}), publish } as unknown as Record<string, unknown> })
    .where(and(eq(complianceImports.id, imp.id), eq(complianceImports.status, from)))
    .returning();
  if (!row) throw new TrackerImportError('This import is being published now.', 409);
  await recordAuditEvent(ctx, {
    engagementId: eng.id,
    action: mode === 'publish' ? 'onboarding.import.publish' : 'onboarding.import.resume',
    summary: `${mode === 'publish' ? 'Started publishing' : 'Resumed publishing'} the compliance tracker ${imp.fileName ?? ''}`.trim(),
    metadata: { importId: imp.id, pending: publish.total - publish.processed },
  });
  return viewOf(ctx, row);
}

async function saveProgress(importId: string, summary: TrackerImportSummary, publish: TrackerPublishProgress): Promise<void> {
  await db
    .update(complianceImports)
    .set({ summary: { ...summary, publish } as unknown as Record<string, unknown> })
    .where(and(eq(complianceImports.id, importId), eq(complianceImports.status, 'publishing')));
}

/** SYSTEM (the publish job): marks a publish failed with a reason, so a manager can resume it. */
export async function systemFailTrackerImport(importId: string, error: unknown): Promise<void> {
  if (!UUID.test(importId)) return;
  const text = error instanceof Error ? error.message : typeof error === 'string' ? error : 'The publish stopped.';
  await db
    .update(complianceImports)
    .set({ status: 'failed', error: text.slice(0, 500) })
    .where(and(eq(complianceImports.id, importId), eq(complianceImports.status, 'publishing')));
}

async function detailsOf(instanceIds: readonly string[]): Promise<Map<string, ExistingDetails>> {
  if (!instanceIds.length) return new Map();
  const rows = await db
    .select({ instanceId: complianceInstanceDetails.instanceId, acknowledgementNo: complianceInstanceDetails.acknowledgementNo, amountPaid: complianceInstanceDetails.amountPaid })
    .from(complianceInstanceDetails)
    .where(inArray(complianceInstanceDetails.instanceId, [...instanceIds]));
  return new Map(rows.map((r) => [r.instanceId, { acknowledgementNo: r.acknowledgementNo, amountPaid: r.amountPaid }] as const));
}

/** Counts of every outcome of an import's rows. */
async function outcomeCounts(importId: string): Promise<Partial<Record<ImportRowOutcome, number>>> {
  const rows = await db
    .select({ outcome: complianceImportRows.outcome, n: sql<number>`count(*)::int` })
    .from(complianceImportRows)
    .where(eq(complianceImportRows.importId, importId))
    .groupBy(complianceImportRows.outcome);
  const counts: Partial<Record<ImportRowOutcome, number>> = {};
  for (const r of rows) if (r.outcome) counts[r.outcome as ImportRowOutcome] = Number(r.n);
  return counts;
}

async function finishPublish(ctx: AuthContext, imp: ComplianceImportRecord, summary: TrackerImportSummary, publish: TrackerPublishProgress): Promise<void> {
  // Rows before go-live that carry a filed date become history (never calendar rows or tasks).
  // It runs before the counts so the summary shows them; running it twice saves nothing twice.
  let history = 0;
  try {
    const saved = await saveTrackerHistory(ctx, { engagementDbId: imp.engagementId, importId: imp.id });
    history = saved.saved + saved.already;
  } catch (error) {
    console.warn('[compliance-imports] history not saved', imp.id, error instanceof Error ? error.message : error);
  }
  const counts = await outcomeCounts(imp.id);
  const rows = Object.values(counts).reduce((n, c) => n + (c ?? 0), 0);
  const finished: TrackerPublishProgress = { ...publish, at: new Date().toISOString(), finishedAt: new Date().toISOString() };
  const totals = { ...counts, rows, withFiledDate: summary.totals?.withFiledDate ?? 0 };
  const [done] = await db
    .update(complianceImports)
    .set({
      status: 'published',
      publishedAt: new Date(),
      error: null,
      summary: { ...summary, totals, publish: finished } as unknown as Record<string, unknown>,
    })
    .where(and(eq(complianceImports.id, imp.id), eq(complianceImports.status, 'publishing')))
    .returning({ id: complianceImports.id });
  if (!done) return;
  const filed = counts.filed ?? 0;
  const historyLine = history ? ` ${history} filed before go-live kept as history.` : '';
  const line = `${filed} filing${filed === 1 ? '' : 's'} marked filed from ${imp.fileName ?? 'the tracker'}; ${counts.already_filed ?? 0} already filed, ${counts.conflict ?? 0} conflicts.${historyLine}`;
  try {
    await markOnboardingStep(ctx, appEngagementId(imp.engagementId), 'import', 'done', line);
  } catch (error) {
    // A project imported outside onboarding has no onboarding row; the import itself is done.
    if (!(error instanceof Error && error.message === 'onboarding_not_started')) {
      console.warn('[compliance-imports] import step not marked', imp.id, error instanceof Error ? error.message : error);
    }
  }
  await recordAuditEvent(ctx, {
    engagementId: imp.engagementId,
    action: 'onboarding.import.published',
    summary: `Published the compliance tracker: ${line}`,
    metadata: { importId: imp.id, counts, history },
  });
}

/**
 * SYSTEM (the publish job and its inline fallback): one step of a publish. The first step builds
 * the calendar; each step then publishes up to `max` rows as the person who started the publish,
 * and writes its progress. The last step marks the import published and the onboarding step done.
 * Safe to run again: a handled row is never picked twice, and a filing already filed is a 409 the
 * row records as `already_filed`.
 */
export async function systemPublishTrackerChunk(importId: string, max: number = PUBLISH_CHUNK_ROWS): Promise<{ done: boolean; status: ComplianceImportStatus | 'missing' }> {
  if (!UUID.test(importId)) return { done: true, status: 'missing' };
  const [imp] = await db.select().from(complianceImports).where(eq(complianceImports.id, importId)).limit(1);
  if (!imp) return { done: true, status: 'missing' };
  if (imp.status !== 'publishing') return { done: true, status: imp.status };

  const actor = await systemActorContext(imp.publishedBy);
  if (!actor || !isAdminOrManager(actor.role)) {
    await systemFailTrackerImport(importId, 'The person who started the publish can no longer publish. A manager or admin can resume it.');
    return { done: true, status: 'failed' };
  }
  const summary = summaryOf(imp) ?? ({} as TrackerImportSummary);
  const publish: TrackerPublishProgress = summary.publish ?? {
    startedAt: new Date().toISOString(),
    at: new Date().toISOString(),
    startedBy: actor.name,
    calendarBuilt: false,
    processed: 0,
    total: 0,
  };
  if (!publish.calendarBuilt) {
    await systemGenerateComplianceInstances(new Date(), { engagementDbId: imp.engagementId });
    publish.calendarBuilt = true;
    publish.at = new Date().toISOString();
    await saveProgress(imp.id, summary, publish);
  }

  const pending = await db
    .select()
    .from(complianceImportRows)
    .where(pendingWhere(imp.id))
    .orderBy(asc(complianceImportRows.sheetIndex), asc(complianceImportRows.rowNumber))
    .limit(max);
  if (pending.length) {
    const calendar = await calendarByKey(imp.engagementId);
    const details = await detailsOf(pending.map((r) => calendar.get(r.periodKey!)?.id).filter((id): id is string => !!id));
    for (const row of pending) {
      const instance = calendar.get(row.periodKey!) ?? null;
      const result = await publishImportRow(
        actor,
        { sheet: row.sheet, rowNumber: row.rowNumber, filedOn: String(row.publishFiledOn), remarks: row.remarks },
        instance,
        { fileName: imp.fileName, existing: instance ? details.get(instance.id) ?? null : null },
      );
      await db
        .update(complianceImportRows)
        .set({ outcome: result.outcome, message: result.message, instanceId: result.instanceId ?? row.instanceId })
        .where(eq(complianceImportRows.id, row.id));
    }
    publish.processed += pending.length;
    publish.at = new Date().toISOString();
    await saveProgress(imp.id, summary, publish);
  }
  if (pending.length < max) {
    await finishPublish(actor, imp, summary, publish);
    return { done: true, status: 'published' };
  }
  return { done: false, status: 'publishing' };
}
