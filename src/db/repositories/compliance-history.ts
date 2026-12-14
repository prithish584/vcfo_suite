import 'server-only';
import { and, asc, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import type { AuthContext } from '@/auth/guards';
import { db } from '@/db/client';
import { complianceHistory, complianceImportRows, complianceInstances } from '@/db/schema';
import type { ComplianceHistoryRow, ComplianceHistorySource } from '@/db/schema-onboarding';
import { getEngagementById } from '@/db/repositories/engagements/read';
import type { EngagementDbRow } from '@/db/repositories/engagements/scope';
import { isAdminOrManager, isStaffRole } from '@/lib/auth';
import { COMPLIANCE_OBLIGATIONS, obligationById } from '@/lib/compliance/obligations-seed';
import { periodKeyForInstance } from '@/lib/compliance/period-key';
import { endsBeforeGoLive, historyPeriodOf, historyPeriodOfKey } from '@/lib/onboarding/history/period';
import { periodShapeFor } from '@/lib/onboarding/tracker/resolve';
import { defaultTrackFrom } from '@/lib/projects/start-point';
import { engagementDbId } from '@/lib/projects/legacy-engagement-ids';
import { todayIsoInIndia } from '@/lib/statutory-calendar/fy';

/**
 * FILED BEFORE GO-LIVE — the past filings of an existing client (migration 0089).
 *
 * The live calendar of a project starts at its go-live month (`engagements.compliance_start_on`).
 * Work done before that month is recorded here as history, by hand on the onboarding page or from
 * the tracker import. A history row is a record only: it never makes a calendar row, a task, a
 * reminder or an agent run, and nothing here touches `compliance_instances`.
 *
 * Access follows the onboarding repository: the project is reachable only through
 * `getEngagementById`, so admins see every project, managers their own and project leads the ones
 * they lead. Staff who reach the project read and add rows; admins and managers remove them.
 * Clients, developers and partners never see it.
 */

export class ComplianceHistoryError extends Error {
  constructor(
    message: string,
    readonly status: number = 400,
  ) {
    super(message);
    this.name = 'ComplianceHistoryError';
  }
}

export interface ComplianceHistoryView {
  id: string;
  obligationId: string;
  particular: string;
  periodLabel: string;
  periodEnd: string | null;
  filedOn: string | null;
  reference: string | null;
  proofUrl: string | null;
  note: string | null;
  source: ComplianceHistorySource;
  createdAt: string;
}

export interface HistoryFilingOption {
  id: string;
  particular: string;
  area: string;
}

export interface ComplianceHistoryState {
  /** The first day of the go-live month. Rows must cover periods that end before it. */
  goLive: string;
  rows: ComplianceHistoryView[];
  /** The filings a person can pick: every catalogue filing whose period can be worked out. */
  options: HistoryFilingOption[];
  canAdd: boolean;
  canRemove: boolean;
}

export interface AddComplianceHistoryInput {
  obligationId: string;
  /** Any month of the period the filing covers, "2026-03". */
  month: string;
  filedOn?: string | null;
  reference?: string | null;
  proofUrl?: string | null;
  note?: string | null;
}

/** Every catalogue filing with a period shape, grouped by area and then by name. */
export function historyFilingOptions(): HistoryFilingOption[] {
  return COMPLIANCE_OBLIGATIONS.filter((o) => periodShapeFor(o.id) !== null)
    .map((o) => ({ id: o.id, particular: o.particular, area: o.complianceArea }))
    .sort((a, b) => a.area.localeCompare(b.area) || a.particular.localeCompare(b.particular));
}

/** Staff working on their own behalf; a chat read copy never writes. */
const mayAdd = (ctx: AuthContext) => isStaffRole(ctx.role) && !ctx.chat;
const mayRemove = (ctx: AuthContext) => isAdminOrManager(ctx.role) && !ctx.chat;

async function reachable(ctx: AuthContext, engagementId: string): Promise<EngagementDbRow | null> {
  if (!isStaffRole(ctx.role)) return null;
  return getEngagementById(ctx, engagementDbId(engagementId));
}

/** The go-live day of a project: its track-from month, or 1 April of this financial year. */
export function goLiveOf(eng: Pick<EngagementDbRow, 'complianceStartOn'>, today: string = todayIsoInIndia()): string {
  const start = eng.complianceStartOn ? String(eng.complianceStartOn) : defaultTrackFrom(today);
  return `${start.slice(0, 7)}-01`;
}

function viewOf(row: ComplianceHistoryRow): ComplianceHistoryView {
  return {
    id: row.id,
    obligationId: row.obligationId,
    particular: obligationById(row.obligationId)?.particular ?? row.obligationId,
    periodLabel: row.periodLabel,
    periodEnd: row.periodEnd ?? null,
    filedOn: row.filedOn ?? null,
    reference: row.reference,
    proofUrl: row.proofUrl,
    note: row.note,
    source: row.source,
    createdAt: row.createdAt.toISOString(),
  };
}

/** A proof link must be a plain https address; anything else is refused. */
function cleanProofUrl(value: string | null | undefined): string | null {
  const text = value?.trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new ComplianceHistoryError('The proof link is not a web address.');
  }
  if (url.protocol !== 'https:') throw new ComplianceHistoryError('The proof link must start with https://.');
  return url.toString().slice(0, 2000);
}

const clip = (value: string | null | undefined, max: number) => {
  const text = value?.trim();
  return text ? text.slice(0, max) : null;
};

/** The period keys the live calendar holds for one obligation of a project. */
async function calendarKeys(engagementDbIdValue: string, obligationId: string): Promise<Set<string>> {
  const rows = await db
    .select({
      obligationId: complianceInstances.obligationId,
      dueDate: complianceInstances.dueDate,
      periodStart: complianceInstances.periodStart,
      periodEnd: complianceInstances.periodEnd,
    })
    .from(complianceInstances)
    .where(and(eq(complianceInstances.engagementId, engagementDbIdValue), eq(complianceInstances.obligationId, obligationId)));
  const keys = new Set<string>();
  for (const r of rows) {
    try {
      keys.add(periodKeyForInstance({ obligationId: r.obligationId, dueDate: String(r.dueDate), periodStart: r.periodStart, periodEnd: r.periodEnd }));
    } catch {
      // A row whose period cannot be keyed is not a match for anything.
    }
  }
  return keys;
}

/** The project's past filings, oldest period first, or null when it is not reachable. */
export async function listComplianceHistory(ctx: AuthContext, engagementId: string): Promise<ComplianceHistoryState | null> {
  const eng = await reachable(ctx, engagementId);
  if (!eng) return null;
  const rows = await db
    .select()
    .from(complianceHistory)
    .where(eq(complianceHistory.engagementId, eng.id))
    .orderBy(asc(complianceHistory.periodEnd), asc(complianceHistory.obligationId), desc(complianceHistory.createdAt));
  return { goLive: goLiveOf(eng), rows: rows.map(viewOf), options: historyFilingOptions(), canAdd: mayAdd(ctx), canRemove: mayRemove(ctx) };
}

/**
 * Records one past filing by hand. The period must end before the go-live month, the filing must
 * not be in the live calendar, and one filing and period is recorded once.
 */
export async function addComplianceHistory(ctx: AuthContext, engagementId: string, input: AddComplianceHistoryInput): Promise<ComplianceHistoryView> {
  if (!mayAdd(ctx)) throw new ComplianceHistoryError('not_permitted', 403);
  const eng = await reachable(ctx, engagementId);
  if (!eng) throw new ComplianceHistoryError('not_found', 404);

  const obligation = obligationById(input.obligationId);
  if (!obligation) throw new ComplianceHistoryError('Choose a filing from the list.');
  const period = historyPeriodOf(input.obligationId, input.month);
  if (!period) throw new ComplianceHistoryError('The period of this filing could not be worked out. Choose a month.');

  const goLive = goLiveOf(eng);
  if (!endsBeforeGoLive(period, goLive)) {
    throw new ComplianceHistoryError(`${period.periodLabel} does not end before the go-live month. Record it in the live calendar instead.`);
  }
  const filedOn = input.filedOn?.trim() || null;
  if (filedOn) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(filedOn)) throw new ComplianceHistoryError('The filed date is not a date.');
    if (filedOn > todayIsoInIndia()) throw new ComplianceHistoryError('The filed date is in the future.');
    if (filedOn < period.periodStart) throw new ComplianceHistoryError(`The filed date is before the period began (${period.periodStart}).`);
  }
  if ((await calendarKeys(eng.id, input.obligationId)).has(period.periodKey)) {
    throw new ComplianceHistoryError(`${obligation.particular} for ${period.periodLabel} is in the live calendar. Mark it filed there.`, 409);
  }

  const [row] = await db
    .insert(complianceHistory)
    .values({
      engagementId: eng.id,
      obligationId: input.obligationId,
      periodKey: period.periodKey,
      periodLabel: period.periodLabel,
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
      filedOn,
      reference: clip(input.reference, 120),
      proofUrl: cleanProofUrl(input.proofUrl),
      note: clip(input.note, 500),
      source: 'manual',
      createdBy: ctx.userId,
    })
    .onConflictDoNothing({ target: [complianceHistory.engagementId, complianceHistory.periodKey] })
    .returning();
  if (!row) throw new ComplianceHistoryError(`${obligation.particular} for ${period.periodLabel} is already recorded.`, 409);
  return viewOf(row);
}

/** Removes one history row. Admins and managers only. */
export async function removeComplianceHistory(ctx: AuthContext, engagementId: string, historyId: string): Promise<ComplianceHistoryView> {
  if (!mayRemove(ctx)) throw new ComplianceHistoryError('not_permitted', 403);
  const eng = await reachable(ctx, engagementId);
  if (!eng) throw new ComplianceHistoryError('not_found', 404);
  if (!/^[0-9a-f-]{36}$/i.test(historyId)) throw new ComplianceHistoryError('not_found', 404);
  const [row] = await db
    .delete(complianceHistory)
    .where(and(eq(complianceHistory.id, historyId), eq(complianceHistory.engagementId, eng.id)))
    .returning();
  if (!row) throw new ComplianceHistoryError('not_found', 404);
  return viewOf(row);
}

export interface TrackerHistoryResult {
  saved: number;
  already: number;
  differs: number;
}

/**
 * Called once a tracker publish finishes (`compliance-imports.ts`): every row before go-live that
 * names a filing, a period and a filed date is saved as history. A period already in history with
 * the same date is left as it is; with another date it is never overwritten. Rows whose repeats
 * disagree on the date, or whose date is before the period began, are skipped. Safe to run again.
 */
export async function saveTrackerHistory(
  ctx: AuthContext,
  input: { engagementDbId: string; importId: string },
): Promise<TrackerHistoryResult> {
  const rows = await db
    .select()
    .from(complianceImportRows)
    .where(
      and(
        eq(complianceImportRows.importId, input.importId),
        eq(complianceImportRows.outcome, 'before_start'),
        isNotNull(complianceImportRows.obligationId),
        isNotNull(complianceImportRows.periodKey),
        isNotNull(complianceImportRows.filedOn),
      ),
    )
    .orderBy(asc(complianceImportRows.sheetIndex), asc(complianceImportRows.rowNumber));
  const result: TrackerHistoryResult = { saved: 0, already: 0, differs: 0 };
  if (!rows.length) return result;

  const today = todayIsoInIndia();
  const byKey = new Map<string, typeof rows>();
  for (const r of rows) {
    if (!obligationById(r.obligationId!)) continue;
    const filed = String(r.filedOn);
    if (filed > today) continue;
    const list = byKey.get(r.periodKey!) ?? [];
    list.push(r);
    byKey.set(r.periodKey!, list);
  }
  const keys = [...byKey.keys()];
  if (!keys.length) return result;
  const existing = await db
    .select()
    .from(complianceHistory)
    .where(and(eq(complianceHistory.engagementId, input.engagementDbId), inArray(complianceHistory.periodKey, keys)));
  const stored = new Map(existing.map((e) => [e.periodKey, e] as const));

  const mark = async (ids: string[], outcome: 'history' | 'before_start', message: string) => {
    if (ids.length) await db.update(complianceImportRows).set({ outcome, message }).where(inArray(complianceImportRows.id, ids));
  };

  for (const [key, members] of byKey) {
    const ids = members.map((m) => m.id);
    const dates = [...new Set(members.map((m) => String(m.filedOn)))];
    if (dates.length > 1) {
      await mark(ids, 'before_start', `Before go-live, but the rows give different filed dates (${dates.join(', ')}). Not saved to history.`);
      continue;
    }
    const filedOn = dates[0]!;
    const period = historyPeriodOfKey(key);
    // The tracker resolve already found the row outside the live window, so it is not re-checked.
    if (!period) continue;
    if (period.periodStart && filedOn < period.periodStart) {
      await mark(ids, 'before_start', `Before go-live, but the filed date ${filedOn} is before the period began. Not saved to history.`);
      continue;
    }
    const have = stored.get(key);
    if (have) {
      if ((have.filedOn ?? null) === filedOn) {
        result.already += 1;
        await mark(ids, 'history', 'Already in the filed-before-go-live history.');
      } else {
        result.differs += 1;
        await mark(ids, 'before_start', `History already has this filed on ${have.filedOn ?? 'no date'}, and the tracker says ${filedOn}. Nothing is overwritten.`);
      }
      continue;
    }
    const first = members[0]!;
    const remarks = first.remarks?.trim() || null;
    const [saved] = await db
      .insert(complianceHistory)
      .values({
        engagementId: input.engagementDbId,
        obligationId: first.obligationId!,
        periodKey: key,
        periodLabel: period.periodLabel,
        periodStart: period.periodStart,
        periodEnd: period.periodEnd,
        filedOn,
        note: remarks ? `Tracker remarks: ${remarks}`.slice(0, 500) : null,
        source: 'tracker',
        importId: input.importId,
        createdBy: ctx.userId,
      })
      .onConflictDoNothing({ target: [complianceHistory.engagementId, complianceHistory.periodKey] })
      .returning({ id: complianceHistory.id });
    if (saved) {
      result.saved += 1;
      await mark(ids, 'history', 'Saved as filed before go-live.');
    } else {
      result.already += 1;
      await mark(ids, 'history', 'Already in the filed-before-go-live history.');
    }
  }
  return result;
}
