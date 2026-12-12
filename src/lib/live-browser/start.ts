import 'server-only';

import { z } from 'zod';
import type { AuthContext } from '@/auth/guards';
import { getAgentSettings } from '@/db/repositories/agent-settings';
import {
  createLiveSession,
  systemApplySessionEvent,
  systemBrowserMinutesThisMonth,
  systemEndSession,
  systemOpenSessionForLogin,
  toLiveSessionView,
} from '@/db/repositories/live-browser-sessions';
import { assistProfileFor } from '@/lib/api/assist-profile';
import { assistCatalogBody } from '@/lib/assist-agents/catalog-body';
import { assistHostAllowed, findSubAgent, taskRoute } from '@/lib/assist-agents/catalog';
import { packLive } from '@/lib/assist-agents/pack';
import { getPack, getRecipe } from '@/lib/assist-agents/registry';
import { signRecipe } from '@/lib/assist-agents/signing';
import { cardAgentLevel } from '@/lib/card-agents/card-agents';
import { browserConfigured } from '@/lib/card-agents/config';
import { routeOpenFor } from '@/lib/card-agents/settings';
import type { Recipe } from '@/lib/assist-agents/recipe';
import type { PortalPack } from '@/lib/assist-agents/pack';
import type { AssistProfileResult } from '@/lib/assist-profile/types';
import { approvedListSchema } from './approval-schema';
import { approvedFieldsFor } from './approval-table';
import { auditLiveSession, auditLiveSessionChange } from './audit';
import { brokerPost, BrokerUnavailable, liveBrowserEnv } from './broker-client';
import { recipeFieldTakesKey, type ApprovedField, type SessionStartBody } from './contract';
import { cleanLoginLabel } from './login-label';

/**
 * START A LIVE SESSION (docs/specs/live-portal-browser/PLAN.md "How one run works", CARD-AGENTS.md
 * "one-click start"). The user's "Fill now" on "Before I fill" calls this. Every check runs here,
 * before any browser starts, in this order:
 *
 *   kill switch → deploy configured → route open for this user (admin switch and pilot list) →
 *   a browser task with a recipe → the task's level is ready or practice (LB-09) → the portal
 *   host allowed (G11: the mock always; a live host only for a live pack) → one open session per
 *   portal login, on the normalised label (G21, LB-10) → the monthly hours cap → the engagement
 *   in the caller's scope (through the profile and the session repositories).
 *
 * G13 (LB-05): "Fill now" sends the approval table "Before I fill" was shown with
 * (`liveApprovalFor`): each field key with the SHA-256 of its value. It is required. The broker
 * fills a page without a further click only where its own table from the profile matches it.
 *
 * Then Suite builds what the engine needs on its own side (the catalog with the kill switch, the
 * recipe signed with Suite's key, the profile) and sends it with the start. The broker never
 * calls a Suite API with a user's cookie, and it holds the profile in memory only.
 */

/**
 * A profile key path from the client: word parts joined by dots, each with an optional `[n]`.
 * Names that reach an object's prototype are never a profile key (LB-03).
 */
const PROFILE_KEY = /^[A-Za-z0-9_]+(\[\d+\])?(\.[A-Za-z0-9_]+(\[\d+\])?)*$/;
const PROTOTYPE_PART = /(^|\.)(__proto__|constructor|prototype)(\[|\.|$)/;
export const isSafeProfileKey = (key: string): boolean => PROFILE_KEY.test(key) && !PROTOTYPE_PART.test(key);
const profileKeySchema = z.string().min(1).max(160).refine(isSafeProfileKey, { message: 'bad_profile_key' });



/**
 * The "I will type it on the portal" keys to send to the broker (LB-03). A key that names the
 * prototype refuses the whole start. A key that is not one of the recipe's fields is dropped:
 * "Before I fill" also lists profile items this form does not fill, and leaving those out of the
 * profile would change nothing.
 */
export function typeOnPortalForRecipe(recipe: Pick<Recipe, 'fields'>, keys: readonly string[] | undefined): { ok: true; keys: string[] } | { ok: false } {
  if (!keys?.length) return { ok: true, keys: [] };
  if (!keys.every(isSafeProfileKey)) return { ok: false };
  return { ok: true, keys: keys.filter((key) => recipe.fields.some((f) => recipeFieldTakesKey(f.key, key))) };
}

export const startLiveSessionSchema = z
  .object({
    engagementId: z.string().trim().min(1).max(80),
    taskId: z.string().trim().min(1).max(40),
    /** G14: "Which portal login are you using?" (a user id or email label, never a password). */
    portalLoginLabel: z.string().trim().min(1).max(120),
    /** G13 (LB-05): the approval table "Before I fill" showed, sent with "Fill now". Required; empty approves nothing. */
    approved: approvedListSchema,
    /** "I will type it on the portal": the agent leaves these fields and marks them (G16). */
    typeOnPortal: z.array(profileKeySchema).max(500).optional(),
    /** `mock` runs a live-cleared task against the mock portal for practice. */
    mode: z.enum(['live', 'mock']).optional(),
  })
  .strict();

export type StartLiveSessionInput = z.infer<typeof startLiveSessionSchema>;

export type StartResult = { status: number; body: Record<string, unknown> };

/**
 * The hosts the broker lets the session show (LB-02): the start host, plus the pack's other exact
 * hosts when the start host is one of the pack's own (a live run). The mock gets its host only.
 */
export function sessionHostsFor(startHost: string, pack: Pick<PortalPack, 'hosts'> | null): string[] {
  const own = pack?.hosts.some((h) => h === startHost) ?? false;
  const extra = own ? pack!.hosts.filter((h) => !h.startsWith('*.') && h !== startHost) : [];
  return [startHost, ...extra];
}

/** The first page of the recipe: the live portal page for a live pack, else the mock page. */
export function startUrlFor(recipe: Pick<Recipe, 'pages'>, pack: Pick<PortalPack, 'id' | 'legalStatus' | 'hosts'> | null, mode: 'live' | 'mock' | undefined, env: Record<string, string | undefined> = process.env): string | null {
  const page = recipe.pages[0];
  if (!page) return null;
  const live = pack && packLive(pack, env) && mode !== 'mock';
  if (live) {
    const host = pack.hosts.find((h) => !h.startsWith('*.'));
    return host && page.urlPattern && !page.urlPattern.includes('*') ? `https://${host}${page.urlPattern}` : null;
  }
  if (!page.mockUrlPattern) return null;
  return `${liveBrowserEnv(env).mockOrigin}${page.mockUrlPattern.replace(/\*/g, '')}`;
}

const fail = (status: number, error: string, extra: Record<string, unknown> = {}): StartResult => ({ status, body: { ok: false, error, ...extra } });

/** A browser task and its recipe, or null when the task has none. */
function browserTask(taskId: string) {
  const task = findSubAgent(taskId);
  if (!task || taskRoute(task) !== 'browser' || !task.recipeId) return null;
  const recipe = getRecipe(task.recipeId);
  return recipe ? { task, recipe } : null;
}

export type LiveApprovalResult =
  | { ok: true; approved: ApprovedField[]; result: AssistProfileResult }
  | { ok: false; status: number; error: string };

/**
 * The approval table for "Before I fill" (LB-05): what the engine would type into each field of
 * the task's recipe, as SHA-256 hashes, from the profile as it is now. It comes back with that same
 * profile, so the values on screen and the hashes the person approves can never come from two reads.
 * Read as the person, so an engagement outside their scope fails as the profile read fails.
 */
export async function liveApprovalFor(ctx: AuthContext, engagementId: string, taskId: string): Promise<LiveApprovalResult> {
  const found = browserTask(taskId);
  if (!found) return { ok: false, status: 400, error: 'no_recipe' };
  const profile = await assistProfileFor(ctx, engagementId);
  if (profile.ok === false) return { ok: false, status: profile.status, error: profile.error };
  const { schemaVersion, companyName, profile: values, missing, notes } = profile.result;
  return {
    ok: true,
    approved: approvedFieldsFor(found.recipe, values as unknown as Record<string, unknown>),
    result: { schemaVersion, companyName, profile: values, missing, notes },
  };
}

export async function startLiveSession(ctx: AuthContext, input: StartLiveSessionInput): Promise<StartResult> {
  const settings = await getAgentSettings(ctx);
  if (settings.killSwitch) return fail(423, 'kill_switch');
  if (!browserConfigured()) return fail(503, 'browser_not_configured');
  if (!routeOpenFor(settings, 'browser', ctx.userId)) return fail(403, 'route_closed');

  const found = browserTask(input.taskId);
  if (!found) return fail(400, 'no_recipe');
  const { task, recipe } = found;
  if (settings.tasksOff.includes(task.id)) return fail(423, 'task_off');
  const pack = getPack(task.pack ?? recipe.pack ?? '') ?? null;
  // LB-09: the card's own level decides; a task still "coming" cannot start through the API.
  const level = cardAgentLevel(task, { packLive: pack ? packLive(pack) : false, browserOpen: true, gstzenOpen: false, killed: false });
  if (level !== 'ready' && level !== 'practice') return fail(403, 'not_ready');
  const typeOnPortal = typeOnPortalForRecipe(recipe, input.typeOnPortal);
  if (typeOnPortal.ok === false) return fail(400, 'bad_type_on_portal');
  const startUrl = startUrlFor(recipe, pack, input.mode);
  if (!startUrl) return fail(400, 'no_start_page');
  const host = new URL(startUrl).hostname;
  if (!assistHostAllowed(host, process.env, pack?.id ?? null)) return fail(403, 'live_portals_disabled');

  // LB-10: the label is saved as NFKC and trimmed; the repository compares normalised keys.
  const loginLabel = cleanLoginLabel(input.portalLoginLabel);
  if (!loginLabel) return fail(400, 'login_required');
  if (settings.onePerLogin && (await systemOpenSessionForLogin(loginLabel))) return fail(409, 'login_in_use');
  const minutes = await systemBrowserMinutesThisMonth();
  if (minutes >= settings.browserHoursCap * 60) return fail(429, 'hours_cap', { hoursUsed: Math.round(minutes / 6) / 10 });

  const profile = await assistProfileFor(ctx, input.engagementId);
  if (profile.ok === false) return fail(profile.status, profile.error);
  const created = await createLiveSession(ctx, input.engagementId, { taskId: task.id, portalHost: host, portalLoginLabel: loginLabel });
  if (!created) return fail(404, 'not_found');
  const { row, companyName } = created;
  // B1: the start is written once the session row exists, so a start the broker refuses still
  // shows as started and then ended (failed).
  await auditLiveSession(ctx, row, 'start', 'suite');

  const { schemaVersion, companyName: profileCompany, profile: values, missing, notes } = profile.result;
  const body: SessionStartBody = {
    sessionId: row.id,
    demo: Boolean(ctx.demo),
    userId: ctx.userId,
    engagementId: row.engagementId,
    engagementName: companyName,
    agentId: task.agent,
    taskId: task.id,
    recipeId: recipe.id,
    startUrl,
    allowedHosts: sessionHostsFor(host, pack),
    portalLoginLabel: loginLabel,
    catalog: await assistCatalogBody(ctx),
    signedRecipe: { ok: true, ...signRecipe(recipe) },
    profile: { ok: true, schemaVersion, companyName: profileCompany, profile: values, missing, notes },
    approved: input.approved,
    ...(typeOnPortal.keys.length ? { typeOnPortal: typeOnPortal.keys } : {}),
    limits: { idleMinutes: settings.idleMinutes, maxMinutes: settings.maxMinutes },
  };

  let reply: { status: number; json: Record<string, unknown> };
  try {
    reply = await brokerPost('/sessions', body);
  } catch (error) {
    const reason = error instanceof BrokerUnavailable ? error.message : String(error);
    console.error('[live-browser] broker unreachable', reason);
    await auditLiveSessionChange(ctx, await systemEndSession(row.id, 'error', 'The live browser did not answer.'), 'suite');
    return fail(503, 'browser_unavailable');
  }
  if (reply.status !== 201 || reply.json.ok !== true) {
    const error = typeof reply.json.error === 'string' ? reply.json.error : `broker_${reply.status}`;
    const ended = await systemEndSession(row.id, 'error', error === 'pool_full' ? 'Every live browser is busy.' : 'The live browser could not start.');
    await auditLiveSessionChange(ctx, ended, 'suite');
    return fail(error === 'pool_full' ? 503 : 502, error === 'pool_full' ? 'pool_full' : 'browser_start_failed');
  }
  const saved = await systemApplySessionEvent(row.id, {
    node: typeof reply.json.node === 'string' ? reply.json.node : undefined,
    egressIp: typeof reply.json.egressIp === 'string' ? reply.json.egressIp : null,
  });
  return { status: 201, body: { ok: true, session: toLiveSessionView(saved ?? row, companyName) } };
}
