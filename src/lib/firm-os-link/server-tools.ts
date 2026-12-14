import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { getItem } from '@/data/checklist';
import { getAskChangesetSummary, createAskChangeset } from '@/db/repositories/ask-changesets';
import { systemActorContextByEmail } from '@/db/repositories/actor-context';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { listRegistrationFacts } from '@/db/repositories/credentials/registrations';
import { listEngagements } from '@/db/repositories/engagements';
import { listActivity } from '@/db/repositories/activity';
import { listApprovalsInbox } from '@/db/repositories/approvals-inbox';
import { searchAskChunks } from '@/db/repositories/ask-documents';
import { listMeetings } from '@/db/repositories/board-meetings/meetings';
import { listBudgets } from '@/db/repositories/budgets/budgets';
import { listStaffMessages } from '@/db/repositories/client-messages';
import { listDocuments, resolveVaultFile } from '@/db/repositories/documents';
import { listEngagementLeads } from '@/db/repositories/engagement-leads';
import { listEngagementNotes } from '@/db/repositories/engagement-notes';
import { listExpiryItems } from '@/db/repositories/expiry-items';
import { listBatches } from '@/db/repositories/labour-registers';
import { listStaffPeople } from '@/db/repositories/profiles';
import { listPersonalTodos } from '@/db/repositories/tasks';
import { ExtractError } from '@/lib/ask/ingest/extract';
import { fileText } from '@/lib/ask/tools/connectors/sharepoint';
import { ENTITIES, QueryRefused, queryRecords, repositoryDeps } from '@/lib/ask/tools/query-records';
import { getObjectBuffer } from '@/storage/s3';
import { getAction } from '@/lib/actions/registry';
import { actionInputSchema } from '@/lib/ask/agent/tools';
import { askFlags } from '@/lib/ask/config';
import { linkContext } from '@/lib/mcp-oauth/server';
import { connectorTool } from '@/lib/ask/tools/connectors';
import { MY_DAY_TOOLS } from '@/lib/ask/tools/my-day';
import { STAFF_TOOLS, type StaffData } from '@/lib/ask/tools/staff';
import { STAFF_AREA_TOOLS } from '@/lib/ask/tools/staff-areas';
import { loadStaffData } from '@/lib/ask/tools/staff-data';
import { chooseActor, type ActorChoice } from './auth';
import { LinkToolError, linkServer, type AuditCall } from './catalog';
import type { FirmOsLinkConfig } from './config';
import type { LinkDataPort } from './link-data';
import { buildLinkTools, READ_TOOL_NAMES, type ActionPort, type ChangeStatus, type LinkSources, type ReadSource } from './link-tools';
import type { ProtocolServer } from './protocol';

/**
 * The real sources for the Firm OS link: who the request acts as, the read tools bound to that
 * person, and the card port. Every read uses the person's own scope, the one the app's pages use
 * for their login (Dec 2026, owner's rule: the link shows exactly what the login shows in the app,
 * no more and no less): a manager or lead sees their own clients, a firm admin the firm, a person
 * limited to chosen clients only those, and a client login only its own portal's data.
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
  // A client login gets none of the staff tools.
  if (ctx.role === 'client') return [];
  const readCtx = ctx;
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

/** Runs at most `width` loads at a time, so notes for many clients do not open many connections at once. */
async function pooled<T, R>(items: readonly T[], width: number, load: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await load(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, worker));
  return out;
}

/**
 * The scoped reads behind the full-read tools (`link-data.ts`). Every read takes the person's own
 * scope, the same scope the curated reads use; none writes. Client messages are listed without an
 * engagement id, because the per-project read marks messages as read. A client login reaches only
 * `CLIENT_AREAS`, and each of those repositories already limits a client to its own rows.
 */
function dataPort(ctx: AuthContext, now: Date, loadStaff: () => Promise<StaffData>): LinkDataPort {
  const readCtx = ctx;
  return {
    documents: async () => (await listDocuments(readCtx)).map((d) => ({ id: d.id, engagementId: d.engagementId, companyName: d.companyName, fileName: d.fileName, category: d.category ?? null, stepId: d.stepId ?? null, sharedWithClient: d.sharedWithClient, reviewStatus: d.reviewStatus, createdAt: d.createdAt, sizeBytes: d.sizeBytes ?? null, uploadedByName: d.uploadedByName ?? null, replacedAt: d.replacedAt ?? null })),
    notes: async (dbIds) => (await pooled(dbIds, 4, (id) => listEngagementNotes(readCtx, id).catch(() => []))).flat(),
    messages: () => listStaffMessages(readCtx, { triage: 'all' }),
    expiries: () => listExpiryItems(readCtx, { includeRenewed: true }),
    meetings: () => listMeetings(readCtx),
    activity: () => listActivity(readCtx, 200),
    approvals: () => listApprovalsInbox(ctx, now),
    budgets: () => listBudgets(readCtx),
    labourRegisters: async () => (await listBatches(readCtx)).map((b) => ({ engagementId: b.engagementId, stateCode: b.stateCode, periodFrom: String(b.periodFrom), periodTo: String(b.periodTo), status: b.status })),
    todos: () => listPersonalTodos(ctx),
    people: async () => (await listStaffPeople(ctx)).map((p) => ({ name: p.name, email: p.email, role: p.role, status: p.status })),
    leads: async (dbId) => (await listEngagementLeads(readCtx, dbId)).map((l) => ({ name: l.name, email: l.email, isPrimary: l.isPrimary })),
    knowledge: async (query, limit) => (await searchAskChunks(readCtx, { query, persona: ctx.role === 'client' ? 'client' : 'staff', limit: Math.min(20, limit) })).map((h) => ({ documentTitle: h.documentTitle, sourceType: h.sourceType, text: h.text })),
    openDocument: async (documentId) => {
      const file = await resolveVaultFile(readCtx, { documentId });
      if (!file) return null;
      return { fileName: file.fileName, contentType: file.contentType, sizeBytes: file.sizeBytes, engagementId: file.engagementId, companyName: file.companyName, createdAt: file.createdAt, bytes: () => getObjectBuffer(file.storageKey) };
    },
    fileText: async (name, bytes) => {
      try {
        return { text: await fileText(name, bytes) };
      } catch (error) {
        if (error instanceof ExtractError) return { error: error.message };
        throw error;
      }
    },
    query: async (input, options) => {
      try {
        return await queryRecords({ ctx: readCtx, data: await loadStaff() }, input, repositoryDeps, options);
      } catch (error) {
        // An unknown entity or field is the caller's to fix: say so as a normal result.
        if (error instanceof QueryRefused) throw new LinkToolError(error.message);
        throw error;
      }
    },
    load: async (entity) => entity.load({ ctx: readCtx, data: await loadStaff() }, repositoryDeps),
    baseEntities: ENTITIES,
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
  const loadStaff = () => (staff ??= loadStaffData(ctx, now));
  const sources: LinkSources = {
    ctx,
    now,
    loadStaff,
    reads: boundReads(ctx, loadStaff),
    registrations: (appEngagementId) => listRegistrationFacts(ctx, appEngagementId ? { engagementId: appEngagementId } : {}),
    stepTitle: (stepId) => getItem(stepId)?.title ?? stepId,
    changeStatus: (id) => changeStatus(ctx, id),
    actions: config.writes && ctx.role !== 'client' ? actionPort(ctx) : null,
    data: dataPort(ctx, now, loadStaff),
  };
  return linkServer(await buildLinkTools(sources), auditFor(ctx, via));
}
