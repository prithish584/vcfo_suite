import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { getItem } from '@/data/checklist';
import { getAskChangesetSummary, createAskChangeset } from '@/db/repositories/ask-changesets';
import { systemActorContextByEmail } from '@/db/repositories/actor-context';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { listRegistrationFacts } from '@/db/repositories/credentials/registrations';
import { listEngagements } from '@/db/repositories/engagements';
import { getAction } from '@/lib/actions/registry';
import { actionInputSchema } from '@/lib/ask/agent/tools';
import { askFlags } from '@/lib/ask/config';
import { chatScope } from '@/lib/auth';
import { linkContext } from '@/lib/mcp-oauth/server';
import { connectorTool } from '@/lib/ask/tools/connectors';
import { MY_DAY_TOOLS } from '@/lib/ask/tools/my-day';
import { STAFF_TOOLS, type StaffData } from '@/lib/ask/tools/staff';
import { STAFF_AREA_TOOLS } from '@/lib/ask/tools/staff-areas';
import { loadStaffData } from '@/lib/ask/tools/staff-data';
import { chooseActor, type ActorChoice } from './auth';
import { linkServer, type AuditCall } from './catalog';
import type { FirmOsLinkConfig } from './config';
import { buildLinkTools, READ_TOOL_NAMES, type ActionPort, type ChangeStatus, type LinkSources, type ReadSource } from './link-tools';
import type { ProtocolServer } from './protocol';

/**
 * The real sources for the Firm OS link: who the request acts as, the read tools bound to that
 * person, and the card port. Reads use the person's chat scope (firm-wide for staff, as in Ask
 * VCFO); proposals use their own scope, so a card is only ever prepared on their own clients.
 */

/** How a request names its person: the shared key with a named person, the service login, or a sign-in token. */
export type LinkVia = 'person' | 'service' | 'oauth';

export type ResolvedActor = { ok: true; ctx: AuthContext; via: 'person' | 'service' } | { ok: false; reason: 'no_actor' | 'not_staff' };

/**
 * The VCFO Suite person a shared-key request acts as. Only an active staff login with Ask VCFO; never a
 * client, partner or developer. The context is built as the request guard builds it (module keys and
 * the roles-plus client limit included), so a person limited to chosen clients stays limited here.
 */
export async function resolveActor(acting: string | null, config: FirmOsLinkConfig): Promise<ResolvedActor> {
  const choice: ActorChoice = chooseActor(acting, config.serviceEmail);
  if (choice.kind === 'none') return { ok: false, reason: 'no_actor' };
  const found = await systemActorContextByEmail(choice.email);
  const ctx = found ? await linkContext(found.userId) : null;
  if (!ctx) return { ok: false, reason: 'not_staff' };
  return { ok: true, ctx, via: choice.kind };
}

function boundReads(ctx: AuthContext, loadStaff: () => Promise<StaffData>): ReadSource[] {
  const readCtx = chatScope(ctx);
  const out: ReadSource[] = [];
  for (const name of READ_TOOL_NAMES) {
    const staff = STAFF_TOOLS[name];
    if (staff) {
      out.push({ definition: staff.definition, run: async (input) => staff.run(await loadStaff(), input) });
      continue;
    }
    const area = STAFF_AREA_TOOLS[name] ?? MY_DAY_TOOLS[name] ?? connectorTool(name, { forAgent: true, mailRead: false });
    if (area) out.push({ definition: area.definition, run: async (input) => area.run({ ctx: readCtx, data: await loadStaff() }, input) });
  }
  return out;
}

async function changeStatus(ctx: AuthContext, id: string): Promise<ChangeStatus | null> {
  const found = await getAskChangesetSummary(ctx, id).catch(() => null);
  if (!found) return null;
  const c = found.changeset;
  const iso = (d: Date | null) => (d ? d.toISOString() : null);
  return {
    title: c.title,
    status: c.status,
    tier: c.tier,
    companyName: found.companyName,
    createdAt: iso(c.createdAt),
    decidedAt: iso(c.decidedAt),
    appliedAt: iso(c.appliedAt),
    expiresAt: iso(c.expiresAt),
    rows: found.rows.map((r) => ({ label: r.label, displayNew: r.displayNew ?? null, status: r.status })),
  };
}

function actionPort(ctx: AuthContext): ActionPort {
  let clients: Awaited<ReturnType<ActionPort['clients']>> | null = null;
  return {
    action: (name) => getAction(name),
    clients: async () => (clients ??= (await listEngagements(ctx)).filter((r) => !r.deletedAt).map((r) => ({ id: r.id, slug: r.slug ?? null, companyName: r.companyName }))),
    killedTiers: askFlags().killedTiers,
    schemaOf: (action) => actionInputSchema(action) as Record<string, unknown> | null,
    createCard: ({ draft, contentHash, expiresAt }) => createAskChangeset(ctx, { draft, contentHash, conversationId: null, runId: null, expiresAt }),
  };
}

/** Audit by tool name and argument keys only: no values, no results. */
function auditFor(ctx: AuthContext, via: LinkVia): AuditCall {
  return ({ tool, readOnly, argKeys, result }) =>
    recordAuditEvent(ctx, {
      action: readOnly ? 'firm_os.mcp.read' : 'firm_os.mcp.propose',
      summary: `Firm OS ${readOnly ? 'read' : 'prepared a card with'} ${tool}`,
      metadata: { tool, argKeys, via },
      result,
    });
}

/** The protocol server for one request, acting as this person. */
export async function linkServerFor(ctx: AuthContext, via: LinkVia, config: FirmOsLinkConfig, now: Date = new Date()): Promise<ProtocolServer> {
  let staff: Promise<StaffData> | null = null;
  const loadStaff = () => (staff ??= loadStaffData(chatScope(ctx), now));
  const sources: LinkSources = {
    ctx,
    now,
    loadStaff,
    reads: boundReads(ctx, loadStaff),
    registrations: (appEngagementId) => listRegistrationFacts(chatScope(ctx), appEngagementId ? { engagementId: appEngagementId } : {}),
    stepTitle: (stepId) => getItem(stepId)?.title ?? stepId,
    changeStatus: (id) => changeStatus(ctx, id),
    actions: config.writes ? actionPort(ctx) : null,
  };
  return linkServer(await buildLinkTools(sources), auditFor(ctx, via));
}
