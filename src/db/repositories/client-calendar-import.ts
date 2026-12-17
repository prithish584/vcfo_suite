import 'server-only';

import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { AuthContext } from '@/auth/guards';
import { db } from '@/db/client';
import { complianceImportAliases, complianceInstances, profiles } from '@/db/schema';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { systemBranchData } from '@/db/repositories/branches';
import { systemGenerateComplianceInstances } from '@/db/repositories/compliance';
import { upsertEngagementObligations } from '@/db/repositories/engagement-obligations';
import { getEngagementById } from '@/db/repositories/engagements/read';
import type { EngagementDbRow } from '@/db/repositories/engagements/scope';
import { isAdminOrManager, isStaffRole } from '@/lib/auth';
export { matchClient, type ClientMatch } from '@/lib/client-calendar/match';
import { matchClient, type ClientMatch } from '@/lib/client-calendar/match';
import { parseClientCalendarWorkbook, type ClientCalendarClient } from '@/lib/client-calendar/parse';
import {
  resolveClientCalendarRows,
  type CalendarPeriod,
  type ClientCalendarSummary,
  type ResolvedClientCalendarRow,
  type TeamMember,
  type TeamRole,
} from '@/lib/client-calendar/resolve';
import { periodKeyForInstance } from '@/lib/compliance/period-key';
import type { AliasRecord } from '@/lib/onboarding/tracker/types';
import { appEngagementId, engagementDbId } from '@/lib/projects/legacy-engagement-ids';
import type { ImportIssue } from '@/lib/statutory-calendar/parse';

/**
 * CLIENT CALENDAR IMPORT — one client's calendar input workbook checked against that client's
 * filing calendar, on the project's Onboarding page (Dec 2026). The rules are pure, in
 * `src/lib/client-calendar/`; this file reads the calendar, branches and team, and makes the two
 * writes an apply makes. Nothing is stored about the file itself: it is read again on apply.
 *
 *   check  The workbook is parsed and each row compared with the calendar. The client is matched by
 *          CIN or LLPIN, else PAN, else name, against the project's certificate details. Nothing changes.
 *   apply  1. Every catalogue filing the workbook names that has no period on the calendar is
 *             switched on in the compliance profile (`include`, source `tracker`), and the calendar
 *             is rebuilt once. Filings a person set by hand keep that setting.
 *          2. Every period the workbook names that has no owner and is not filed gets the owner its
 *             Owner column names (Partner, Manager, Lead or Client on the client's team).
 *          A due date is never moved, and no period is added except by the generator. The Reviewer
 *          column is shown, not stored: periods have no reviewer field yet.
 *
 * >>> ACCESS CONTROL <<<
 * A project is reachable only through `getEngagementById`, so admins see every project, managers
 * their own and project leads the ones they lead. Clients never reach this file.
 *   check  staff who reach the project (`isStaffRole`), never from a chat read copy.
 *   apply  admins and managers (`isAdminOrManager`) who reach the project; the profile write goes
 *          through `upsertEngagementObligations`, which checks it again.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MAX_CLIENT_CALENDAR_BYTES = 10 * 1024 * 1024;

export class ClientCalendarImportError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ClientCalendarImportError';
  }
}

export interface ClientCalendarFile {
  fileName: string;
  bytes: Uint8Array;
}


export interface ClientCalendarCheck {
  engagementId: string;
  fileName: string;
  client: ClientCalendarClient | null;
  clientMatch: ClientMatch;
  /** What the client match is based on, in plain words. */
  clientNote: string;
  errors: ImportIssue[];
  warnings: ImportIssue[];
  summary: ClientCalendarSummary | null;
  rows: ResolvedClientCalendarRow[];
  /** Whether this person may apply the file, and the file can be applied. */
  canApply: boolean;
}

export interface ClientCalendarApplied extends ClientCalendarCheck {
  applied: {
    switchedOn: string[];
    keptManual: string[];
    ownersSet: number;
    /** Filings still with no period after the rebuild, such as ones that do not apply to this entity. */
    stillMissing: string[];
  };
}

function mayCheck(ctx: AuthContext): boolean {
  return isStaffRole(ctx.role) && !ctx.chat;
}

function mayApply(ctx: AuthContext): boolean {
  return isAdminOrManager(ctx.role) && !ctx.chat;
}

async function reachableFor(ctx: AuthContext, engagementId: string, allowed: (ctx: AuthContext) => boolean): Promise<EngagementDbRow> {
  if (!allowed(ctx)) throw new ClientCalendarImportError('You cannot do this for the project.', 403);
  const dbId = engagementDbId(engagementId);
  const eng = UUID.test(dbId) ? await getEngagementById(ctx, dbId) : null;
  if (!eng) throw new ClientCalendarImportError('This project is not available.', 404);
  return eng;
}

const idNumber = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, '').toUpperCase() : '');

/** The project's CIN or LLPIN and PAN, from the certificate step (and the PAN/TAN step), when known. */
function projectIdentity(eng: EngagementDbRow): { cin: string; pan: string } {
  const state = (eng.checklistState ?? {}) as Record<string, { responses?: Record<string, unknown> } | undefined>;
  const certificate = state['pre-12']?.responses ?? {};
  const panTan = state['reg-2']?.responses ?? {};
  return {
    cin: idNumber(certificate.cin) || idNumber(certificate.llpin),
    pan: idNumber(certificate.pan) || idNumber(panTan.panNumber),
  };
}

/** The firm's own alias rules, saved from the tracker import. */
async function firmAliases(): Promise<AliasRecord[]> {
  const rows = await db.select().from(complianceImportAliases);
  return rows.map((r) => ({ actKey: r.actKey, formKey: r.formKey, target: r.target, obligationId: r.obligationId, activityKey: r.activityKey }));
}

async function calendarPeriods(engagementDbIdValue: string): Promise<CalendarPeriod[]> {
  const rows = await db
    .select({
      id: complianceInstances.id,
      obligationId: complianceInstances.obligationId,
      dueDate: complianceInstances.dueDate,
      periodStart: complianceInstances.periodStart,
      periodEnd: complianceInstances.periodEnd,
      branchKey: complianceInstances.branchKey,
      ownerId: complianceInstances.ownerId,
      status: complianceInstances.status,
      filedOn: complianceInstances.filedOn,
    })
    .from(complianceInstances)
    .where(eq(complianceInstances.engagementId, engagementDbIdValue));
  const out: CalendarPeriod[] = [];
  for (const r of rows) {
    try {
      const dueDate = String(r.dueDate).slice(0, 10);
      out.push({
        id: r.id,
        key: periodKeyForInstance({ obligationId: r.obligationId, dueDate, periodStart: r.periodStart, periodEnd: r.periodEnd }),
        branchKey: r.branchKey ?? '',
        dueDate,
        ownerId: r.ownerId,
        status: r.filedOn ? 'filed' : r.status,
      });
    } catch {
      continue;
    }
  }
  return out;
}

/** The client team by role: Partner is the project's admin, Manager its manager, Lead its project lead, Client its client login. */
async function teamOf(eng: EngagementDbRow): Promise<Partial<Record<TeamRole, TeamMember | null>>> {
  const ids: Record<TeamRole, string | null> = {
    partner: eng.adminId,
    manager: eng.managerId,
    lead: eng.internId && UUID.test(eng.internId) ? eng.internId : null,
    client: eng.clientUserId,
  };
  const wanted = [...new Set(Object.values(ids).filter((id): id is string => !!id))];
  const rows = wanted.length
    ? await db.select({ id: profiles.id, name: profiles.name, email: profiles.email }).from(profiles).where(inArray(profiles.id, wanted))
    : [];
  const names = new Map<string, string>(rows.map((r) => [r.id, String(r.name ?? '').trim() || String(r.email ?? '')]));
  const team: Partial<Record<TeamRole, TeamMember | null>> = {};
  for (const role of Object.keys(ids) as TeamRole[]) {
    const id = ids[role];
    team[role] = id && names.has(id) ? { id, name: names.get(id)! } : null;
  }
  return team;
}

async function checkFor(ctx: AuthContext, eng: EngagementDbRow, file: ClientCalendarFile): Promise<ClientCalendarCheck> {
  const parsed = await parseClientCalendarWorkbook(file.bytes);
  const identity = projectIdentity(eng);
  const { match, note } = matchClient(parsed.client, { ...identity, companyName: eng.companyName });
  const errors = [...parsed.errors];
  if (parsed.client && match === 'mismatch') errors.unshift({ row: 0, message: `${note} Upload the workbook made for this client.` });

  const base: ClientCalendarCheck = {
    engagementId: appEngagementId(eng.id),
    fileName: file.fileName,
    client: parsed.client,
    clientMatch: match,
    clientNote: note,
    errors,
    warnings: parsed.warnings,
    summary: null,
    rows: [],
    canApply: false,
  };
  if (errors.length) return base;

  const [aliases, periods, team, branchData] = await Promise.all([firmAliases(), calendarPeriods(eng.id), teamOf(eng), systemBranchData([eng.id])]);
  const branches = branchData.get(eng.id)?.branches ?? [];
  const resolved = resolveClientCalendarRows(parsed.rows, {
    firmAliases: aliases,
    branches,
    homeState: branches.find((b) => b.isHeadOffice)?.stateCode ?? null,
    team,
    periods,
  });
  const actionable = resolved.summary.missingObligations.length > 0 || resolved.summary.ownersToSet > 0;
  return {
    ...base,
    warnings: [...resolved.warnings, ...parsed.warnings],
    summary: resolved.summary,
    rows: resolved.rows,
    canApply: mayApply(ctx) && actionable,
  };
}

function checkFile(file: ClientCalendarFile): void {
  if (!/\.xlsx$/i.test(file.fileName)) throw new ClientCalendarImportError('Upload the calendar workbook as an .xlsx file.', 400);
  if (file.bytes.byteLength > MAX_CLIENT_CALENDAR_BYTES) throw new ClientCalendarImportError('The file is larger than 10 MB, so it is not a calendar workbook.', 400);
}

/** Reads the workbook and compares it with the client's calendar. Changes nothing. */
export async function checkClientCalendar(ctx: AuthContext, engagementId: string, file: ClientCalendarFile): Promise<ClientCalendarCheck> {
  checkFile(file);
  const eng = await reachableFor(ctx, engagementId, mayCheck);
  return checkFor(ctx, eng, file);
}

/** Switches on the filings the calendar is missing, rebuilds it, and sets the owners the workbook names. */
export async function applyClientCalendar(ctx: AuthContext, engagementId: string, file: ClientCalendarFile): Promise<ClientCalendarApplied> {
  checkFile(file);
  const eng = await reachableFor(ctx, engagementId, mayApply);
  const before = await checkFor(ctx, eng, file);
  if (before.errors.length || !before.summary) throw new ClientCalendarImportError(before.errors[0]?.message ?? 'The workbook cannot be applied.', 422);

  const wanted = before.summary.missingObligations.map((m) => m.obligationId);
  let switchedOn: string[] = [];
  let keptManual: string[] = [];
  if (wanted.length) {
    const note = `Named in the client calendar workbook ${file.fileName}`.slice(0, 500);
    const result = await upsertEngagementObligations(
      ctx,
      appEngagementId(eng.id),
      wanted.map((obligationId) => ({ obligationId, mode: 'include' as const, note })),
      'tracker',
    );
    keptManual = result.keptManual;
    switchedOn = wanted.filter((id) => !keptManual.includes(id));
    if (result.written > 0) await systemGenerateComplianceInstances(new Date(), { engagementDbId: eng.id });
  }

  // Read the calendar again, so periods the rebuild just added get their owners too.
  const after = await checkFor(ctx, eng, file);
  const owners = new Map<string, string[]>();
  for (const row of after.rows) {
    if (!row.setsOwner || !row.instanceId || !row.owner) continue;
    owners.set(row.owner.id, [...(owners.get(row.owner.id) ?? []), row.instanceId]);
  }
  let ownersSet = 0;
  for (const [ownerId, ids] of owners) {
    const updated = await db
      .update(complianceInstances)
      .set({ ownerId })
      .where(and(eq(complianceInstances.engagementId, eng.id), inArray(complianceInstances.id, ids), isNull(complianceInstances.ownerId), isNull(complianceInstances.filedOn)))
      .returning({ id: complianceInstances.id });
    ownersSet += updated.length;
  }

  const stillMissing = (after.summary?.missingObligations ?? []).map((m) => m.obligationId);
  await recordAuditEvent(ctx, {
    engagementId: eng.id,
    action: 'onboarding.calendar_workbook.apply',
    summary: `Applied the client calendar workbook ${file.fileName}: ${switchedOn.length} filings switched on, ${ownersSet} owners set`,
    metadata: { fileName: file.fileName, switchedOn, keptManual, ownersSet, stillMissing, clientMatch: before.clientMatch },
  });
  const final = ownersSet > 0 ? await checkFor(ctx, eng, file) : after;
  return { ...final, applied: { switchedOn, keptManual, ownersSet, stillMissing } };
}
