import 'server-only';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import {
  branchRegistrations,
  branchScope,
  complianceInstances,
  complianceInstanceWorkflow,
  complianceObligations,
  engagementBranches,
} from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { isAdminOrManager } from '@/lib/auth';
import type { ObligationProfile } from '@/lib/compliance/obligation-profile';
import { questionnaireExclusion } from '@/lib/compliance/questionnaire-applicability';
import type { EntityLegalForm } from '@/lib/compliance/types';
import {
  branchRollups,
  branchScopeUnits,
  companyObligationsOn,
  branchSuggestions,
  gstModeFor,
  headOffice,
  isScopeKey,
  obligationLevel,
  parseKey,
  validateBranches,
  type BranchLike,
  type BranchRegistrationRow,
  type BranchRollup,
  type BranchScopeRow,
  type BranchSuggestion,
  type GstMode,
  type RollupInstance,
  type ScopeUnit,
} from '@/lib/branches';
import { REGISTRATION_ITEMS, REGISTRATION_STATUSES, BRANCH_KINDS } from '@/lib/branches/types';
import { todayIST } from '@/lib/compliance/filings';
import { assertEngagementAccess } from './engagements/read';
import { systemObligationProfiles } from './engagement-obligations';

/**
 * BRANCHES — the places a client works from, and the state-wise filings each one owes (Dec 2026).
 * The rules are pure, in `src/lib/branches/`; this file reads and writes the three tables in
 * `src/db/schema-branches.ts` and the branch columns of `compliance_instances`.
 *
 * >>> ACCESS CONTROL <<<
 * Every call goes through `assertEngagementAccess`, which scopes by role: admins reach every
 * client, managers their own and co-managed ones, project leads the ones they lead, and a person
 * limited to chosen clients only those.
 *   read  — staff who reach the client. Clients do not reach this file in phase 1.
 *   write — super admin, admin and manager (`isAdminOrManager`), never from a chat read copy.
 * A write that leaves the set of branches broken (two head offices, a duplicate name) is refused
 * with the first problem, so the database never holds a set the rules reject.
 *
 * `systemBranchData` is the reader the compliance generator uses (no AuthContext).
 */

export type BranchRow = typeof engagementBranches.$inferSelect;

export interface BranchView extends BranchLike {
  id: string;
  city: string | null;
  address: string | null;
  notes: string | null;
  openedOn: string | null;
  closedOn: string | null;
  staffCount: number | null;
  contractStaffCount: number | null;
  gstin: string | null;
  gstMode: GstMode | 'head_office';
  rollup: BranchRollup;
  suggestions: BranchSuggestion[];
}

export interface BranchesPage {
  engagementId: string;
  canEdit: boolean;
  branches: BranchView[];
  /** The head office's state code, or null until a head office is marked. */
  homeState: string | null;
  scope: ScopeUnit[];
  registrations: BranchRegistrationRow[];
  /** Open and filed periods by branch key, for the filings filter. */
  keyCounts: Record<string, { open: number; overdue: number; filed: number }>;
}

/** Refusals the routes map to status codes. */
export class BranchError extends Error {
  constructor(
    public readonly code: 'not_found' | 'not_permitted' | 'invalid',
    message: string,
  ) {
    super(message);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mayEdit(ctx: AuthContext): boolean {
  return isAdminOrManager(ctx.role) && !ctx.chat;
}

async function reach(ctx: AuthContext, engagementId: string) {
  const access = await assertEngagementAccess(ctx, engagementId);
  if (!access.ok) throw new BranchError('forbidden' in access ? 'not_permitted' : 'not_found', 'Client not found.');
  return access;
}

async function reachForWrite(ctx: AuthContext, engagementId: string) {
  if (!mayEdit(ctx)) throw new BranchError('not_permitted', 'Only an admin or a manager can change branches.');
  return reach(ctx, engagementId);
}

const toLike = (r: BranchRow): BranchLike => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  stateCode: r.stateCode,
  city: r.city,
  openedOn: r.openedOn,
  closedOn: r.closedOn,
  staffCount: r.staffCount,
  contractStaffCount: r.contractStaffCount,
  isHeadOffice: r.isHeadOffice,
  gstin: r.gstin,
});

async function branchRowsFor(engagementId: string): Promise<BranchRow[]> {
  return db
    .select()
    .from(engagementBranches)
    .where(eq(engagementBranches.engagementId, engagementId))
    .orderBy(asc(engagementBranches.stateCode), asc(engagementBranches.name));
}

async function scopeRowsFor(engagementIds: readonly string[]): Promise<Array<BranchScopeRow & { engagementId: string }>> {
  if (engagementIds.length === 0) return [];
  const rows = await db
    .select({
      engagementId: branchScope.engagementId,
      scopeKey: branchScope.scopeKey,
      obligationId: branchScope.obligationId,
      mode: branchScope.mode,
      params: branchScope.params,
    })
    .from(branchScope)
    .where(inArray(branchScope.engagementId, [...engagementIds]));
  return rows.map((r) => ({ ...r, mode: r.mode === 'include' ? 'include' : 'exclude', params: (r.params ?? null) as Record<string, unknown> | null }));
}

async function registrationRowsFor(engagementIds: readonly string[]): Promise<Array<BranchRegistrationRow & { engagementId: string; note: string | null }>> {
  if (engagementIds.length === 0) return [];
  return db
    .select({
      engagementId: branchRegistrations.engagementId,
      scopeKey: branchRegistrations.scopeKey,
      item: branchRegistrations.item,
      number: branchRegistrations.number,
      registeredOn: branchRegistrations.registeredOn,
      status: branchRegistrations.status,
      note: branchRegistrations.note,
    })
    .from(branchRegistrations)
    .where(inArray(branchRegistrations.engagementId, [...engagementIds]));
}

/** The obligations the company itself generates, which set the branch defaults. */
function companyOn(row: { entityLegalForm: string | null; complianceQuestionnaire: unknown }, profile: ObligationProfile | null): Set<string> {
  return companyObligationsOn({
    entityLegalForm: (row.entityLegalForm || 'company') as EntityLegalForm,
    profile,
    exclude: questionnaireExclusion((row.complianceQuestionnaire ?? null) as Record<string, unknown> | null),
  });
}

// ---------- Read ----------

/** Everything the Branches tab shows for one client. */
export async function getBranchesPage(ctx: AuthContext, engagementId: string): Promise<BranchesPage> {
  const access = await reach(ctx, engagementId);
  const id = access.dbId;
  const [rows, scope, registrations, profiles, instances] = await Promise.all([
    branchRowsFor(id),
    scopeRowsFor([id]),
    registrationRowsFor([id]),
    systemObligationProfiles([id]),
    db
      .select({
        branchKey: complianceInstances.branchKey,
        obligationId: complianceInstances.obligationId,
        filing: complianceObligations.particular,
        dueDate: complianceInstances.dueDate,
        status: complianceInstances.status,
        filedOn: complianceInstances.filedOn,
        stage: complianceInstanceWorkflow.stage,
      })
      .from(complianceInstances)
      .innerJoin(complianceObligations, eq(complianceObligations.id, complianceInstances.obligationId))
      .leftJoin(complianceInstanceWorkflow, eq(complianceInstanceWorkflow.instanceId, complianceInstances.id))
      .where(eq(complianceInstances.engagementId, id)),
  ]);

  const likes = rows.map(toLike);
  const today = todayIST(new Date());
  const rollups = new Map(branchRollups(likes, instances as RollupInstance[], today).map((r) => [r.branchId, r]));
  const head = headOffice(likes);
  const companyOnSet = companyOn(access.row, profiles.get(id) ?? null);

  const keyCounts: BranchesPage['keyCounts'] = {};
  for (const r of instances) {
    if (r.stage === 'not-applicable') continue;
    const k = (keyCounts[r.branchKey] ??= { open: 0, overdue: 0, filed: 0 });
    if (r.status === 'filed' || r.filedOn) k.filed += 1;
    else {
      k.open += 1;
      if (r.dueDate < today) k.overdue += 1;
    }
  }

  return {
    engagementId: id,
    canEdit: mayEdit(ctx),
    homeState: head?.stateCode ?? null,
    branches: rows.map((r) => {
      const like = toLike(r);
      return {
        ...like,
        city: r.city,
        address: r.address,
        notes: r.notes,
        openedOn: r.openedOn,
        closedOn: r.closedOn,
        staffCount: r.staffCount,
        contractStaffCount: r.contractStaffCount,
        gstin: r.gstin,
        gstMode: r.isHeadOffice ? 'head_office' : gstModeFor(likes, r.stateCode, r.id),
        rollup: rollups.get(r.id)!,
        suggestions: branchSuggestions(like, likes),
      };
    }),
    scope: branchScopeUnits({ branches: likes, scope, companyOn: companyOnSet }),
    registrations: registrations.map(({ engagementId: _e, ...r }) => r),
    keyCounts,
  };
}

// ---------- Write ----------

export interface BranchInput {
  name: string;
  kind?: string;
  stateCode: string;
  city?: string | null;
  address?: string | null;
  openedOn?: string | null;
  closedOn?: string | null;
  staffCount?: number | null;
  contractStaffCount?: number | null;
  isHeadOffice?: boolean;
  gstin?: string | null;
  notes?: string | null;
}

function clean(input: Partial<BranchInput>): Partial<BranchInput> {
  const out: Partial<BranchInput> = {};
  if (input.name !== undefined) out.name = input.name.trim().replace(/\s+/g, ' ').slice(0, 120);
  if (input.kind !== undefined) out.kind = (BRANCH_KINDS as readonly string[]).includes(input.kind) ? input.kind : 'other';
  if (input.stateCode !== undefined) out.stateCode = input.stateCode.trim().toUpperCase();
  for (const key of ['city', 'address', 'notes'] as const) {
    if (input[key] !== undefined) out[key] = input[key]?.trim() ? input[key]!.trim().slice(0, key === 'notes' ? 2000 : 300) : null;
  }
  for (const key of ['openedOn', 'closedOn'] as const) {
    if (input[key] !== undefined) out[key] = input[key] && /^\d{4}-\d{2}-\d{2}$/.test(input[key]!) ? input[key]! : null;
  }
  for (const key of ['staffCount', 'contractStaffCount'] as const) {
    if (input[key] !== undefined) out[key] = input[key] ?? null;
  }
  if (input.gstin !== undefined) out.gstin = input.gstin?.trim() ? input.gstin.trim().toUpperCase() : null;
  if (input.isHeadOffice !== undefined) out.isHeadOffice = Boolean(input.isHeadOffice);
  return out;
}

function check(next: BranchLike[]): void {
  const problem = validateBranches(next)[0];
  if (problem) throw new BranchError('invalid', problem.message);
}

/** Adds a branch. The first branch of a client is its head office whatever the form said. */
export async function createBranch(ctx: AuthContext, engagementId: string, input: BranchInput): Promise<{ id: string; engagementDbId: string }> {
  const access = await reachForWrite(ctx, engagementId);
  const rows = await branchRowsFor(access.dbId);
  const values = clean(input) as BranchInput;
  const isHeadOffice = rows.length === 0 ? true : Boolean(values.isHeadOffice);
  const draft: BranchLike = { id: 'new', name: values.name, kind: values.kind ?? 'office', stateCode: values.stateCode, isHeadOffice, ...values };
  // Making the new branch the head office moves the mark off the old one in the same write.
  const others = rows.map(toLike).map((b) => (isHeadOffice ? { ...b, isHeadOffice: false } : b));
  check([...others, { ...draft, isHeadOffice }]);
  const id = await db.transaction(async (tx) => {
    if (isHeadOffice && rows.length) {
      await tx.update(engagementBranches).set({ isHeadOffice: false, updatedBy: ctx.userId, updatedAt: new Date() }).where(eq(engagementBranches.engagementId, access.dbId));
    }
    const [row] = await tx
      .insert(engagementBranches)
      .values({ ...values, kind: values.kind ?? 'office', isHeadOffice, engagementId: access.dbId, createdBy: ctx.userId, updatedBy: ctx.userId })
      .returning({ id: engagementBranches.id });
    return row!.id;
  });
  return { id, engagementDbId: access.dbId };
}

/**
 * Changes a branch: its details, its closing day (close and reopen), or the head office mark.
 * Making a branch the head office takes the mark off the old one.
 */
export async function updateBranch(ctx: AuthContext, engagementId: string, branchId: string, patch: Partial<BranchInput>): Promise<{ engagementDbId: string; before: BranchRow }> {
  const access = await reachForWrite(ctx, engagementId);
  if (!UUID.test(branchId)) throw new BranchError('not_found', 'Branch not found.');
  const rows = await branchRowsFor(access.dbId);
  const before = rows.find((r) => r.id === branchId);
  if (!before) throw new BranchError('not_found', 'Branch not found.');
  const values = clean(patch);
  const moveHead = values.isHeadOffice === true && !before.isHeadOffice;
  if (values.isHeadOffice === false && before.isHeadOffice) throw new BranchError('invalid', 'Make another branch the head office instead.');
  const next = rows.map(toLike).map((b) => (b.id === branchId ? { ...b, ...values } : moveHead ? { ...b, isHeadOffice: false } : b)) as BranchLike[];
  check(next);
  await db.transaction(async (tx) => {
    if (moveHead) {
      await tx.update(engagementBranches).set({ isHeadOffice: false, updatedBy: ctx.userId, updatedAt: new Date() }).where(eq(engagementBranches.engagementId, access.dbId));
    }
    await tx
      .update(engagementBranches)
      .set({ ...values, updatedBy: ctx.userId, updatedAt: new Date() })
      .where(and(eq(engagementBranches.engagementId, access.dbId), eq(engagementBranches.id, branchId)));
  });
  return { engagementDbId: access.dbId, before };
}

/**
 * Removes a branch added by mistake, with its scope and registration rows. Its filings leave the
 * calendar on the next run: untouched periods go, worked ones are marked not applicable. A branch
 * with a filed period cannot be removed; close it instead, so its history stays.
 */
export async function deleteBranch(ctx: AuthContext, engagementId: string, branchId: string): Promise<{ engagementDbId: string; name: string }> {
  const access = await reachForWrite(ctx, engagementId);
  if (!UUID.test(branchId)) throw new BranchError('not_found', 'Branch not found.');
  const rows = await branchRowsFor(access.dbId);
  const target = rows.find((r) => r.id === branchId);
  if (!target) throw new BranchError('not_found', 'Branch not found.');
  if (target.isHeadOffice && rows.length > 1) throw new BranchError('invalid', 'Make another branch the head office before you remove this one.');
  const [filed] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(complianceInstances)
    .where(and(eq(complianceInstances.engagementId, access.dbId), eq(complianceInstances.branchKey, `br:${branchId}`), sql`(${complianceInstances.status} = 'filed' or ${complianceInstances.filedOn} is not null)`));
  if ((filed?.n ?? 0) > 0) throw new BranchError('invalid', 'This branch has filed periods. Close it instead, so its history stays.');
  await db.transaction(async (tx) => {
    await tx.delete(branchScope).where(and(eq(branchScope.engagementId, access.dbId), eq(branchScope.scopeKey, `br:${branchId}`)));
    await tx.delete(branchRegistrations).where(and(eq(branchRegistrations.engagementId, access.dbId), eq(branchRegistrations.scopeKey, `br:${branchId}`)));
    await tx.delete(engagementBranches).where(and(eq(engagementBranches.engagementId, access.dbId), eq(engagementBranches.id, branchId)));
  });
  return { engagementDbId: access.dbId, name: target.name };
}

/** Switches one state-wise filing on or off for a state or a branch, or (mode null) back to the default. */
export async function setBranchScope(
  ctx: AuthContext,
  engagementId: string,
  change: { scopeKey: string; obligationId: string; mode: 'include' | 'exclude' | null; params?: Record<string, unknown> | null },
): Promise<{ engagementDbId: string }> {
  const access = await reachForWrite(ctx, engagementId);
  if (!isScopeKey(change.scopeKey)) throw new BranchError('invalid', 'Pick a state or a branch.');
  const parsed = parseKey(change.scopeKey)!;
  const level = obligationLevel(change.obligationId);
  if (level === 'company' || level !== parsed.kind) throw new BranchError('invalid', 'That filing is not set per state or per branch.');
  await assertKeyBelongs(access.dbId, change.scopeKey);
  if (change.mode === null) {
    await db.delete(branchScope).where(and(eq(branchScope.engagementId, access.dbId), eq(branchScope.scopeKey, change.scopeKey), eq(branchScope.obligationId, change.obligationId)));
    return { engagementDbId: access.dbId };
  }
  await db
    .insert(branchScope)
    .values({ engagementId: access.dbId, scopeKey: change.scopeKey, obligationId: change.obligationId, mode: change.mode, params: change.params ?? null, updatedBy: ctx.userId })
    .onConflictDoUpdate({
      target: [branchScope.engagementId, branchScope.scopeKey, branchScope.obligationId],
      set: { mode: change.mode, params: change.params ?? null, updatedBy: ctx.userId, updatedAt: new Date() },
    });
  return { engagementDbId: access.dbId };
}

/** Records a registration held, applied for or needed for a state or a branch. */
export async function setBranchRegistration(
  ctx: AuthContext,
  engagementId: string,
  input: { scopeKey: string; item: string; status: string; number?: string | null; registeredOn?: string | null; note?: string | null },
): Promise<{ engagementDbId: string }> {
  const access = await reachForWrite(ctx, engagementId);
  if (!isScopeKey(input.scopeKey)) throw new BranchError('invalid', 'Pick a state or a branch.');
  if (!(REGISTRATION_ITEMS as readonly string[]).includes(input.item)) throw new BranchError('invalid', 'Unknown registration.');
  if (!(REGISTRATION_STATUSES as readonly string[]).includes(input.status)) throw new BranchError('invalid', 'Unknown status.');
  await assertKeyBelongs(access.dbId, input.scopeKey);
  const values = {
    number: input.number?.trim() || null,
    registeredOn: input.registeredOn && /^\d{4}-\d{2}-\d{2}$/.test(input.registeredOn) ? input.registeredOn : null,
    status: input.status,
    note: input.note?.trim() || null,
    updatedBy: ctx.userId,
    updatedAt: new Date(),
  };
  await db
    .insert(branchRegistrations)
    .values({ engagementId: access.dbId, scopeKey: input.scopeKey, item: input.item, ...values })
    .onConflictDoUpdate({ target: [branchRegistrations.engagementId, branchRegistrations.scopeKey, branchRegistrations.item], set: values });
  return { engagementDbId: access.dbId };
}

/** A key must name a state one of the client's branches is in, or one of its branches. */
async function assertKeyBelongs(engagementDbId: string, key: string): Promise<void> {
  const parsed = parseKey(key);
  const rows = await branchRowsFor(engagementDbId);
  const ok =
    parsed?.kind === 'state'
      ? rows.some((r) => r.stateCode.toUpperCase() === parsed.stateCode)
      : parsed?.kind === 'branch'
        ? rows.some((r) => r.id === parsed.branchId)
        : false;
  if (!ok) throw new BranchError('not_found', 'That state or branch is not on this client.');
}

// ---------- System ----------

export interface EngagementBranchData {
  branches: BranchLike[];
  scope: BranchScopeRow[];
  registrations: BranchRegistrationRow[];
}

/**
 * SYSTEM (no AuthContext): every client's branches, scope rows and registrations, for the
 * compliance generator. With ids, only those clients. Clients with no branches are left out.
 */
export async function systemBranchData(engagementDbIds?: readonly string[]): Promise<Map<string, EngagementBranchData>> {
  const ids = engagementDbIds?.filter((id) => UUID.test(id));
  if (engagementDbIds && !ids?.length) return new Map();
  const rows = await db.select().from(engagementBranches).where(ids ? inArray(engagementBranches.engagementId, ids) : undefined);
  const out = new Map<string, EngagementBranchData>();
  if (rows.length === 0) return out;
  for (const r of rows) {
    const entry = out.get(r.engagementId) ?? { branches: [], scope: [], registrations: [] };
    entry.branches.push(toLike(r));
    out.set(r.engagementId, entry);
  }
  const withBranches = [...out.keys()];
  const [scope, registrations] = await Promise.all([scopeRowsFor(withBranches), registrationRowsFor(withBranches)]);
  for (const { engagementId, ...row } of scope) out.get(engagementId)?.scope.push(row);
  for (const { engagementId, note: _note, ...row } of registrations) out.get(engagementId)?.registrations.push(row);
  return out;
}

