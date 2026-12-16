import 'server-only';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/db/client';
import { auditEvents, engagementObligations, profiles } from '@/db/schema';
import type { EngagementScopeKind } from '@/db/schema-onboarding';
import type { AuthContext } from '@/auth/guards';
import { isAdminOrManager, isStaffRole } from '@/lib/auth';
import { appEngagementId, engagementDbId } from '@/lib/projects/legacy-engagement-ids';
import { adminProjectPath } from '@/lib/projects/project-step-path';
import {
  isScopePostStep,
  isScopeRegistration,
  isScopeService,
  linkedFilings,
  postStepOffWarning,
  postStepSuggestion,
  registrationSuggestion,
  scopePostSteps,
  scopeRegistrationSteps,
  SCOPE_SERVICES,
  type LinkedFiling,
  type RegistrationSuggestion,
  type ScopeOff,
} from '@/lib/scope/client-scope';
import { getEngagementById } from './engagements/read';
import { getEngagementObligations, type ObligationProfileViewRow } from './engagement-obligations';

/**
 * CLIENT SCOPE — the Scope tab of the client record (14 Dec 2026). What applies to one client:
 * its registrations, its post-incorporation steps, its compliances and the services the firm does for it. The rules are in
 * `src/lib/scope/client-scope.ts`; compliances keep using `engagement-obligations.ts` (the
 * compliance profile), and this file adds the `registration`, `step` and `service` rows of the same table.
 *
 * >>> ACCESS CONTROL <<<
 * A project is reachable only through `getEngagementById`: admins see every project, managers their
 * own and project leads the ones they lead. Clients never see the Scope tab; they only see its
 * effect, through `systemScopeOff` on their own engagement.
 *   read  — staff who reach the project.
 *   write — super admin, admin and manager (`isAdminOrManager`), never from a chat read copy.
 *   A project lead may only ask a manager for a change (`canRequest`; the route sends the bell).
 *
 * `systemScopeOff` is the reader every list uses (no AuthContext): the engagement list attaches it
 * as `Engagement.scopeOff`.
 */

/** A Postgres uuid, so a bad id reads as "not found", not as an SQL error. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The audit actions the Scope tab's history lists. */
export const SCOPE_HISTORY_ACTIONS = [
  'scope.set',
  'scope.request',
  'obligations.set',
  'obligations.reset',
  'obligations.registrations',
  'questionnaire.update',
] as const;

/** One registration, post-incorporation step or service on the Scope tab. */
export interface ScopeItemRow {
  id: string;
  name: string;
  /** A short line under the name (a service's area). */
  detail: string | null;
  on: boolean;
  /** The first day it is off, when a person gave one (YYYY-MM-DD). */
  offFrom: string | null;
  note: string | null;
  updatedAt: string | null;
  updatedByName: string | null;
  /** What the questionnaire (registrations) or the client's set-up (post-incorporation steps) suggests. */
  suggestion: RegistrationSuggestion | null;
  /** Registrations only: the filings it starts, for the popup. */
  linked: LinkedFiling[];
  /** Post-incorporation steps only: what else reads this step, for the popup. */
  warning?: string | null;
}

export interface ScopeHistoryRow {
  id: string;
  at: string;
  actorName: string | null;
  action: string;
  summary: string;
}

export interface ClientScopeState {
  engagementId: string;
  canEdit: boolean;
  /** A project lead: may ask a manager for a change. */
  canRequest: boolean;
  registrations: ScopeItemRow[];
  /** The 12 post-incorporation steps, in phase order (16 Dec 2026). */
  postSteps: ScopeItemRow[];
  compliances: ObligationProfileViewRow[];
  services: ScopeItemRow[];
  history: ScopeHistoryRow[];
}

/** One registration, post-incorporation step or service to switch. */
export interface ScopeItemInput {
  id: string;
  on: boolean;
  note?: string | null;
  /** The first day it is off (YYYY-MM-DD); left out means from today's month on the page. */
  from?: string | null;
}

function mayEditScope(ctx: AuthContext): boolean {
  return isAdminOrManager(ctx.role) && !ctx.chat;
}

async function reachable(ctx: AuthContext, engagementId: string) {
  if (!isStaffRole(ctx.role)) return null;
  const dbId = engagementDbId(engagementId);
  if (!UUID.test(dbId)) return null;
  return getEngagementById(ctx, dbId);
}

type ScopeRow = typeof engagementObligations.$inferSelect & { updatedByName: string | null };

async function scopeRows(engagementDbIdValue: string, kinds: EngagementScopeKind[]): Promise<ScopeRow[]> {
  const rows = await db
    .select({ row: engagementObligations, updatedByName: profiles.name })
    .from(engagementObligations)
    .leftJoin(profiles, eq(profiles.id, engagementObligations.updatedBy))
    .where(and(eq(engagementObligations.engagementId, engagementDbIdValue), inArray(engagementObligations.kind, kinds)));
  return rows.map((r) => ({ ...r.row, updatedByName: r.updatedByName ?? null }));
}

function fromOf(params: unknown): string | null {
  const from = params && typeof params === 'object' ? (params as Record<string, unknown>).from : null;
  return typeof from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : null;
}

function itemRow(base: { id: string; name: string; detail: string | null }, row: ScopeRow | undefined): Omit<ScopeItemRow, 'suggestion' | 'linked'> {
  const off = row?.mode === 'exclude';
  return {
    ...base,
    on: !off,
    offFrom: off ? fromOf(row?.params) : null,
    note: row?.note ?? null,
    updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null,
    updatedByName: row?.updatedByName ?? null,
  };
}

async function historyOf(engagementDbIdValue: string): Promise<ScopeHistoryRow[]> {
  const rows = await db
    .select({ id: auditEvents.id, at: auditEvents.createdAt, actorName: auditEvents.actorName, action: auditEvents.action, summary: auditEvents.summary })
    .from(auditEvents)
    .where(and(eq(auditEvents.engagementId, engagementDbIdValue), inArray(auditEvents.action, [...SCOPE_HISTORY_ACTIONS])))
    .orderBy(desc(auditEvents.createdAt))
    .limit(40);
  return rows.map((r) => ({ id: r.id, at: r.at.toISOString(), actorName: r.actorName ?? null, action: r.action, summary: r.summary }));
}

/** The Scope tab of one client, or null when this person may not see the project. */
export async function getClientScope(ctx: AuthContext, engagementId: string): Promise<ClientScopeState | null> {
  const eng = await reachable(ctx, engagementId);
  if (!eng) return null;
  const [rows, obligations, history] = await Promise.all([
    scopeRows(eng.id, ['registration', 'step', 'service']),
    getEngagementObligations(ctx, engagementId),
    historyOf(eng.id),
  ]);
  const byKey = new Map(rows.map((r) => [`${r.kind}:${r.obligationId}`, r] as const));
  const answers = (eng.complianceQuestionnaire && typeof eng.complianceQuestionnaire === 'object' ? eng.complianceQuestionnaire : {}) as Record<string, unknown>;
  const canEdit = mayEditScope(ctx);
  return {
    engagementId: appEngagementId(eng.id),
    canEdit,
    canRequest: !canEdit && ctx.role === 'intern' && !ctx.chat,
    registrations: scopeRegistrationSteps().map((s) => ({
      ...itemRow({ id: s.id, name: s.title, detail: null }, byKey.get(`registration:${s.id}`)),
      suggestion: registrationSuggestion(s.id, answers),
      linked: linkedFilings(s.id),
    })),
    postSteps: scopePostSteps().map((s) => ({
      ...itemRow({ id: s.id, name: s.title, detail: [`Step ${s.step}`, ...s.forms].join(' · ') }, byKey.get(`step:${s.id}`)),
      suggestion: postStepSuggestion(s.id, { ownershipType: eng.ownershipType, companyType: eng.companyType }),
      linked: [],
      warning: postStepOffWarning(s.id),
    })),
    compliances: obligations?.view ?? [],
    services: SCOPE_SERVICES.map((s) => ({
      ...itemRow({ id: s.id, name: s.name, detail: s.area }, byKey.get(`service:${s.id}`)),
      suggestion: null,
      linked: [],
    })),
    history,
  };
}

/** The kinds the Scope tab switches item by item (compliances keep their own profile). */
export type ScopeItemKind = 'registration' | 'step' | 'service';

const KNOWN: Record<ScopeItemKind, (id: string) => boolean> = {
  registration: isScopeRegistration,
  step: isScopePostStep,
  service: isScopeService,
};

/** Every id of one kind, in the order the tab shows them. */
function idsOf(kind: ScopeItemKind): string[] {
  if (kind === 'registration') return scopeRegistrationSteps().map((s) => s.id);
  if (kind === 'step') return scopePostSteps().map((s) => s.id);
  return SCOPE_SERVICES.map((s) => s.id);
}

function checkItems(kind: ScopeItemKind, items: readonly ScopeItemInput[]): void {
  const seen = new Set<string>();
  for (const item of items) {
    if (!KNOWN[kind](item.id)) throw new Error(`unknown_${kind}`);
    if (seen.has(item.id)) throw new Error('duplicate_item');
    seen.add(item.id);
    if (item.from && !/^\d{4}-\d{2}-\d{2}$/.test(item.from)) throw new Error('invalid_date');
  }
}

/**
 * Switches registrations, post-incorporation steps or services on or off for one client (admins and managers). Off writes an
 * `exclude` row with the reason and the optional "off from" date; on removes the row, because on is
 * the default. Returns the ids that changed.
 */
export async function setScopeItems(
  ctx: AuthContext,
  engagementId: string,
  kind: ScopeItemKind,
  items: readonly ScopeItemInput[],
): Promise<{ changed: string[] }> {
  if (!mayEditScope(ctx)) throw new Error('not_permitted');
  const eng = await reachable(ctx, engagementId);
  if (!eng) throw new Error('not_found');
  checkItems(kind, items);
  const current = new Map((await scopeRows(eng.id, [kind])).map((r) => [r.obligationId, r] as const));
  const changed: string[] = [];
  const now = new Date();
  for (const item of items) {
    const row = current.get(item.id);
    if (item.on) {
      if (!row) continue;
      await db
        .delete(engagementObligations)
        .where(and(eq(engagementObligations.engagementId, eng.id), eq(engagementObligations.kind, kind), eq(engagementObligations.obligationId, item.id)));
      changed.push(item.id);
      continue;
    }
    const params = item.from ? { from: item.from } : {};
    const note = item.note?.trim().slice(0, 500) || null;
    await db
      .insert(engagementObligations)
      .values({ engagementId: eng.id, obligationId: item.id, kind, mode: 'exclude', params, source: 'profile', note, updatedBy: ctx.userId, updatedAt: now })
      .onConflictDoUpdate({
        target: [engagementObligations.engagementId, engagementObligations.obligationId],
        set: { kind, mode: 'exclude', params, source: 'profile', note, updatedBy: ctx.userId, updatedAt: now },
      });
    changed.push(item.id);
  }
  return { changed };
}

/**
 * Who a lead's request goes to: the project's managers (manager pages) and its admin (admin pages),
 * each with the link to the client's Scope tab. Staff who reach the project only.
 */
export async function scopeRequestRecipients(
  ctx: AuthContext,
  engagementId: string,
): Promise<{ engagementId: string; companyName: string; recipients: Array<{ userId: string; href: string }> } | null> {
  const eng = await reachable(ctx, engagementId);
  if (!eng) return null;
  const { listManagerIdsForEngagement } = await import('./engagement-managers-membership');
  const target = { id: appEngagementId(eng.id), slug: eng.slug };
  const out = new Map<string, string>();
  const managers = new Set(await listManagerIdsForEngagement(eng.id));
  if (eng.managerId) managers.add(eng.managerId);
  for (const id of managers) out.set(id, `${adminProjectPath(target, 'manager')}?tab=scope`);
  if (eng.adminId && !out.has(eng.adminId)) out.set(eng.adminId, `${adminProjectPath(target, 'admin')}?tab=scope`);
  out.delete(ctx.userId);
  return {
    engagementId: target.id,
    companyName: eng.companyName,
    recipients: [...out].filter(([id]) => UUID.test(id)).map(([userId, href]) => ({ userId, href })),
  };
}

/**
 * SYSTEM READ — no AuthContext. The registrations, post-incorporation steps and services switched off, by engagement database
 * id, for the lists (`Engagement.scopeOff`). Projects with nothing off are left out.
 */
export async function systemScopeOff(engagementDbIds: readonly string[]): Promise<Map<string, ScopeOff>> {
  const ids = engagementDbIds.filter((id) => UUID.test(id));
  const out = new Map<string, ScopeOff>();
  if (!ids.length) return out;
  const rows = await db
    .select({ engagementId: engagementObligations.engagementId, id: engagementObligations.obligationId, kind: engagementObligations.kind })
    .from(engagementObligations)
    .where(
      and(
        inArray(engagementObligations.engagementId, ids),
        inArray(engagementObligations.kind, ['registration', 'step', 'service']),
        eq(engagementObligations.mode, 'exclude'),
      ),
    );
  for (const r of rows) {
    const entry = out.get(r.engagementId) ?? { registrations: [], services: [] };
    if (r.kind === 'registration') entry.registrations.push(r.id);
    else if (r.kind === 'step') (entry.steps ??= []).push(r.id);
    else entry.services.push(r.id);
    out.set(r.engagementId, entry);
  }
  return out;
}

/** True when the client's Scope tab turned this registration step off. Agents refuse such steps. */
export async function isRegistrationScopedOff(engagementDbId: string, stepId: string): Promise<boolean> {
  const off = await systemScopeOff([engagementDbId]);
  return off.get(engagementDbId)?.registrations.includes(stepId) ?? false;
}

/**
 * Copies the registration, post-incorporation step and service switches of another client onto this one (admins and
 * managers who reach both). Afterwards this client has the same items off; items the source has on
 * are switched back on. Compliances are not copied, because they follow this client's own
 * questionnaire. Returns what changed, by kind.
 */
export async function copyScopeFrom(
  ctx: AuthContext,
  engagementId: string,
  sourceEngagementId: string,
): Promise<{ sourceName: string; registrations: string[]; steps: string[]; services: string[] }> {
  if (!mayEditScope(ctx)) throw new Error('not_permitted');
  const [target, source] = await Promise.all([reachable(ctx, engagementId), reachable(ctx, sourceEngagementId)]);
  if (!target || !source) throw new Error('not_found');
  if (target.id === source.id) throw new Error('same_client');
  const sourceRows = await scopeRows(source.id, ['registration', 'step', 'service']);
  const note = `Copied from ${source.companyName}`.slice(0, 500);
  const out = { sourceName: source.companyName, registrations: [] as string[], steps: [] as string[], services: [] as string[] };
  for (const kind of ['registration', 'step', 'service'] as const) {
    const off = new Map(sourceRows.filter((r) => r.kind === kind && r.mode === 'exclude').map((r) => [r.obligationId, r] as const));
    const ids = idsOf(kind);
    const items: ScopeItemInput[] = ids.map((id) => {
      const row = off.get(id);
      if (!row) return { id, on: true };
      const from = (row.params as { from?: unknown } | null)?.from;
      return { id, on: false, note: row.note ? `${note}: ${row.note}` : note, from: typeof from === 'string' ? from : null };
    });
    const current = new Map((await scopeRows(target.id, [kind])).map((r) => [r.obligationId, r] as const));
    // Only items whose on/off differs: an item already off keeps its own reason and date.
    const diff = items.filter((i) => (i.on ? current.has(i.id) : !current.has(i.id)));
    if (!diff.length) continue;
    const { changed } = await setScopeItems(ctx, engagementId, kind, diff);
    if (kind === 'registration') out.registrations = changed;
    else if (kind === 'step') out.steps = changed;
    else out.services = changed;
  }
  return out;
}
