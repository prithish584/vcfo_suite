import 'server-only';
import { and, eq, inArray, max } from 'drizzle-orm';
import { addDays, format } from 'date-fns';
import { db } from '@/db/client';
import { complianceInstances, engagementObligations } from '@/db/schema';
import type { EngagementObligationSource } from '@/db/schema-onboarding';
import type { AuthContext } from '@/auth/guards';
import { isAdminOrManager, isStaffRole } from '@/lib/auth';
import { appEngagementId, engagementDbId } from '@/lib/projects/legacy-engagement-ids';
import {
  buildProfileView,
  cleanObligationParams,
  profileFromRegistrations,
  type ObligationMode,
  type ObligationParams,
  type ObligationProfileEntry,
  type ObligationProfileRow,
  type ObligationProfileViewRow,
  type ProfileRowInput,
} from '@/lib/compliance/obligation-profile';
import { COMPLIANCE_OBLIGATIONS, obligationById } from '@/lib/compliance/obligations-seed';
import { questionnaireExclusion } from '@/lib/compliance/questionnaire-applicability';
import type { EntityLegalForm } from '@/lib/compliance/types';
import { getEngagementById } from './engagements/read';
import type { EngagementDbRow } from './engagements/scope';

/**
 * ENGAGEMENT OBLIGATIONS — each project's compliance profile (client onboarding M2, migration 0081):
 * catalogue obligations switched on (`include`) or off (`exclude`) for one project, with their
 * settings (`params`: due day, state, switch date). The rules the generator applies to these rows
 * are in `src/lib/compliance/obligation-profile.ts`.
 *
 * >>> ACCESS CONTROL <<<
 * A project is reachable only through `getEngagementById`, so admins see every project, managers
 * their own and project leads the ones they lead. Clients never see the profile.
 *   read  — staff who reach the project (super admin, admin, manager, lead).
 *   write — super admin, admin and manager (`isAdminOrManager`), never from a chat read copy.
 * One documented exception: `applyRegistrationsHeldProfile` runs for anyone who may edit the
 * project's onboarding (leads too), because it follows from the registrations they record. It only
 * writes and removes rows whose source is `registrations`.
 *
 * Rows a person set by hand (source `profile`) are never overwritten by the registrations or the
 * tracker; only another hand edit changes them.
 *
 * `systemObligationProfiles` is the system-job reader for the compliance generator (no AuthContext).
 */

export type { ObligationProfileRow, ObligationProfileViewRow };

/** What the profile page reads (`GET /api/engagements/:id/obligations`). */
export interface EngagementObligationsState {
  /** The app id of the engagement. */
  engagementId: string;
  entityLegalForm: EntityLegalForm;
  rows: ObligationProfileRow[];
  view: ObligationProfileViewRow[];
  canEdit: boolean;
}

/** One row to write. `params` replaces the stored settings; leave it out to keep them. */
export interface EngagementObligationInput {
  obligationId: string;
  mode: ObligationMode;
  params?: ObligationParams | Record<string, unknown>;
  note?: string | null;
}

export interface UpsertObligationsResult {
  /** Rows inserted or changed. */
  written: number;
  /** Rows left alone because a person set them by hand. */
  keptManual: string[];
}

/** A Postgres uuid, so a bad id reads as "not found", not as an SQL error. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mayEditProfile(ctx: AuthContext): boolean {
  return isAdminOrManager(ctx.role) && !ctx.chat;
}

/** The engagement when this person may see it, else null. */
async function reachable(ctx: AuthContext, engagementId: string): Promise<EngagementDbRow | null> {
  if (!isStaffRole(ctx.role)) return null;
  const dbId = engagementDbId(engagementId);
  if (!UUID.test(dbId)) return null;
  return getEngagementById(ctx, dbId);
}

async function reachableForProfileEdit(ctx: AuthContext, engagementId: string): Promise<EngagementDbRow> {
  if (!mayEditProfile(ctx)) throw new Error('not_permitted');
  const eng = await reachable(ctx, engagementId);
  if (!eng) throw new Error('not_found');
  return eng;
}

function toRow(r: typeof engagementObligations.$inferSelect): ObligationProfileRow {
  return {
    obligationId: r.obligationId,
    mode: r.mode,
    params: cleanObligationParams(r.params),
    source: r.source,
    note: r.note ?? null,
    updatedAt: r.updatedAt.toISOString(),
  };
}

/** Rows of this file are the compliance kind; registrations and services are `client-scope.ts`. */
const COMPLIANCE_KIND = eq(engagementObligations.kind, 'compliance');

async function rowsOf(engagementDbIdValue: string): Promise<ObligationProfileRow[]> {
  const rows = await db
    .select()
    .from(engagementObligations)
    .where(and(eq(engagementObligations.engagementId, engagementDbIdValue), COMPLIANCE_KIND));
  return rows.map(toRow);
}

function legalFormOf(eng: EngagementDbRow): EntityLegalForm {
  return ((eng.entityLegalForm as EntityLegalForm | null) || 'company') as EntityLegalForm;
}

function stateOf(ctx: AuthContext, eng: EngagementDbRow, rows: ObligationProfileRow[]): EngagementObligationsState {
  const entityLegalForm = legalFormOf(eng);
  return {
    engagementId: appEngagementId(eng.id),
    entityLegalForm,
    rows,
    view: buildProfileView(COMPLIANCE_OBLIGATIONS, {
      entityLegalForm,
      profile: rows,
      exclude: questionnaireExclusion((eng.complianceQuestionnaire as Record<string, unknown> | null) ?? null),
    }),
    canEdit: mayEditProfile(ctx),
  };
}

/** The project's compliance profile and the profile page's list, or null when it is not reachable. */
export async function getEngagementObligations(ctx: AuthContext, engagementId: string): Promise<EngagementObligationsState | null> {
  const eng = await reachable(ctx, engagementId);
  if (!eng) return null;
  return stateOf(ctx, eng, await rowsOf(eng.id));
}

/** Checks every row names a catalogue obligation and appears once. */
function checkRows(rows: readonly EngagementObligationInput[]): void {
  const seen = new Set<string>();
  for (const row of rows) {
    if (!obligationById(row.obligationId)) throw new Error('unknown_obligation');
    if (row.mode !== 'include' && row.mode !== 'exclude') throw new Error('invalid_mode');
    if (seen.has(row.obligationId)) throw new Error('duplicate_obligation');
    seen.add(row.obligationId);
  }
}

/**
 * The switch date for an obligation that replaces others, when none was given: the day after the
 * latest filed period of the obligations it replaces. Their filed periods then keep their place, and
 * the new obligation starts after them, so the client gets no second, overdue copy of a filed return.
 * Null when nothing it replaces is filed yet.
 */
async function defaultSwitchDate(engagementDbIdValue: string, obligationId: string): Promise<string | null> {
  const replaced = obligationById(obligationId)?.supersedes ?? [];
  if (!replaced.length) return null;
  const [row] = await db
    .select({ last: max(complianceInstances.dueDate) })
    .from(complianceInstances)
    .where(
      and(
        eq(complianceInstances.engagementId, engagementDbIdValue),
        inArray(complianceInstances.obligationId, [...replaced]),
        eq(complianceInstances.status, 'filed'),
      ),
    );
  const last = row?.last ? String(row.last).slice(0, 10) : null;
  return last ? format(addDays(new Date(`${last}T00:00:00`), 1), 'yyyy-MM-dd') : null;
}

/**
 * Writes profile rows for one project. Rows set by hand (source `profile`) are only changed by
 * another hand edit; a `registrations` or `tracker` write leaves them and lists them in `keptManual`.
 */
async function writeRows(
  ctx: AuthContext,
  engagementDbIdValue: string,
  rows: readonly EngagementObligationInput[],
  source: EngagementObligationSource,
): Promise<UpsertObligationsResult> {
  if (!rows.length) return { written: 0, keptManual: [] };
  const existing = new Map((await rowsOf(engagementDbIdValue)).map((r) => [r.obligationId, r] as const));
  const keptManual: string[] = [];
  let written = 0;
  const now = new Date();
  for (const row of rows) {
    const current = existing.get(row.obligationId);
    if (current?.source === 'profile' && source !== 'profile') {
      keptManual.push(row.obligationId);
      continue;
    }
    let params = row.params === undefined ? cleanObligationParams(current?.params) : cleanObligationParams(row.params);
    if (row.mode === 'include' && !params.from && obligationById(row.obligationId)?.supersedes?.length) {
      const from = await defaultSwitchDate(engagementDbIdValue, row.obligationId);
      if (from) params = { ...params, from };
    }
    const note = row.note === undefined ? current?.note ?? null : row.note?.trim().slice(0, 500) || null;
    await db
      .insert(engagementObligations)
      .values({
        engagementId: engagementDbIdValue,
        obligationId: row.obligationId,
        mode: row.mode,
        params: params as Record<string, unknown>,
        kind: 'compliance',
        source,
        note,
        updatedBy: ctx.userId,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [engagementObligations.engagementId, engagementObligations.obligationId],
        set: { mode: row.mode, params: params as Record<string, unknown>, source, note, updatedBy: ctx.userId, updatedAt: now },
      });
    written += 1;
  }
  return { written, keptManual };
}

/**
 * Sets profile rows for one project (admins and managers). `source` says where they came from: the
 * profile page (`profile`), the registrations held (`registrations`) or the client's tracker
 * (`tracker`, the importer's "Suggest profile from tracker"). Does not rebuild the calendar; the
 * caller asks for that (`requestComplianceRegenerate`) or the page's "Rebuild calendar" does.
 */
export async function upsertEngagementObligations(
  ctx: AuthContext,
  engagementId: string,
  rows: readonly EngagementObligationInput[],
  source: EngagementObligationSource,
): Promise<UpsertObligationsResult & { state: EngagementObligationsState }> {
  const eng = await reachableForProfileEdit(ctx, engagementId);
  checkRows(rows);
  const result = await writeRows(ctx, eng.id, rows, source);
  return { ...result, state: stateOf(ctx, eng, await rowsOf(eng.id)) };
}

/** Removes profile rows (admins and managers), so those obligations go back to their default. */
export async function removeEngagementObligations(
  ctx: AuthContext,
  engagementId: string,
  obligationIds: readonly string[],
): Promise<{ removed: number; state: EngagementObligationsState }> {
  const eng = await reachableForProfileEdit(ctx, engagementId);
  let removed = 0;
  if (obligationIds.length) {
    const deleted = await db
      .delete(engagementObligations)
      .where(
        and(eq(engagementObligations.engagementId, eng.id), COMPLIANCE_KIND, inArray(engagementObligations.obligationId, [...obligationIds])),
      )
      .returning({ id: engagementObligations.obligationId });
    removed = deleted.length;
  }
  return { removed, state: stateOf(ctx, eng, await rowsOf(eng.id)) };
}

/**
 * The profile rows the registrations held imply (the onboarding page's Registrations held step).
 * For a Compliances start, each registration the client does not hold excludes the filings it
 * starts, and each one it holds includes its opt-in filings (professional tax, the IEC update, the
 * STPI reports). Rows from an earlier save that no longer follow are removed. Any other start point
 * removes the `registrations` rows, because those clients still have registrations to do.
 *
 * Runs for anyone who may edit the project's onboarding (see the header), and only touches rows
 * whose source is `registrations`. Returns whether anything changed, so the caller can rebuild the
 * calendar.
 */
export async function applyRegistrationsHeldProfile(
  ctx: AuthContext,
  engagementId: string,
  input: { startPoint: string; held: readonly string[] },
): Promise<{ changed: boolean; written: number; removed: number; keptManual: string[] }> {
  if (!isStaffRole(ctx.role) || ctx.chat) throw new Error('not_permitted');
  const eng = await reachable(ctx, engagementId);
  if (!eng) throw new Error('not_found');

  const wanted: ProfileRowInput[] = profileFromRegistrations(COMPLIANCE_OBLIGATIONS, input);
  const current = await rowsOf(eng.id);
  const byId = new Map(current.map((r) => [r.obligationId, r] as const));

  // Only write rows that are new or differ, so a repeated save changes nothing.
  const toWrite = wanted.filter((w) => {
    const row = byId.get(w.obligationId);
    return !row || (row.source === 'registrations' && row.mode !== w.mode);
  });
  const keptManual = wanted.filter((w) => byId.get(w.obligationId) && byId.get(w.obligationId)!.source !== 'registrations').map((w) => w.obligationId);
  const result = await writeRows(ctx, eng.id, toWrite, 'registrations');

  const wantedIds = new Set(wanted.map((w) => w.obligationId));
  const stale = current.filter((r) => r.source === 'registrations' && !wantedIds.has(r.obligationId)).map((r) => r.obligationId);
  let removed = 0;
  if (stale.length) {
    const deleted = await db
      .delete(engagementObligations)
      .where(
        and(
          eq(engagementObligations.engagementId, eng.id),
          COMPLIANCE_KIND,
          eq(engagementObligations.source, 'registrations'),
          inArray(engagementObligations.obligationId, stale),
        ),
      )
      .returning({ id: engagementObligations.obligationId });
    removed = deleted.length;
  }
  return { changed: result.written + removed > 0, written: result.written, removed, keptManual };
}

/**
 * SYSTEM JOB — no AuthContext. The compliance profile of every project (or of the given ones), by
 * engagement database id, for the compliance generator (`systemGenerateComplianceInstances`).
 */
export async function systemObligationProfiles(engagementDbIds?: readonly string[]): Promise<Map<string, ObligationProfileEntry[]>> {
  const ids = engagementDbIds?.filter((id) => UUID.test(id));
  if (engagementDbIds && !ids?.length) return new Map();
  const rows = await db
    .select({
      engagementId: engagementObligations.engagementId,
      obligationId: engagementObligations.obligationId,
      mode: engagementObligations.mode,
      params: engagementObligations.params,
    })
    .from(engagementObligations)
    .where(and(COMPLIANCE_KIND, ids ? inArray(engagementObligations.engagementId, ids) : undefined));
  const out = new Map<string, ObligationProfileEntry[]>();
  for (const r of rows) {
    const list = out.get(r.engagementId) ?? [];
    list.push({ obligationId: r.obligationId, mode: r.mode, params: cleanObligationParams(r.params) });
    out.set(r.engagementId, list);
  }
  return out;
}
