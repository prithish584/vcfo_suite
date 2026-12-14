import type { LlmTool } from '@/lib/ask/provider';
import { companiesNamed } from '@/lib/ask/data-router/lock';
import { changesetHash } from '@/lib/ask/changeset/hash';
import type { ChangesetDraft } from '@/lib/ask/changeset/types';
import { routeKey, STAFF_TOOLS, type StaffData, type StaffEngagement } from '@/lib/ask/tools/staff';
import { agentMayExecute, type ActionContext, type AnyAction } from '@/lib/actions/types';
import type { RegistrationFactsMap } from '@/lib/registrations/registration-facts';
import { CARD_HOURS } from './config';
import { LinkToolError, type LinkTool } from './catalog';
import { fullReadTools, type LinkDataPort } from './link-data';

/**
 * The tools Firm OS gets, built from what Ask VCFO already has. No database import here: the
 * sources come in bound to the person asking (`server-tools.ts`), so the tests pass fakes.
 *
 *   reads      the same read tools Ask VCFO offers (a curated list), plus three made for Firm OS:
 *              getClientSnapshot, listRegistrations and getChangeStatus.
 *   full reads when the sources carry `data` (the real server always does): searchVcfo,
 *              getClientProfile, readDocument, and a queryRecords over every area of the app
 *              (`link-data.ts`), so a connected agent can answer anything the person could see.
 *   proposals  only when FIRM_OS_MCP_WRITES=cards: five record changes (T2) that only prepare an
 *              approval card for the person. Nothing changes until they accept it in VCFO Suite.
 *              Never an outward (T3) or legal (T4) action: no mail, no WhatsApp, no filing, no payment.
 */

/** A read tool already bound to the person (its scope is theirs, firm-wide in chat for staff). */
export interface ReadSource {
  definition: LlmTool;
  run(input: Record<string, unknown>): Promise<unknown>;
}

export interface ChangeStatus {
  title: string;
  status: string;
  tier: string;
  companyName: string;
  createdAt: string | null;
  decidedAt: string | null;
  appliedAt: string | null;
  expiresAt: string | null;
  rows: Array<{ label: string; displayNew: string | null; status: string }>;
}

/** What the proposal tools need. Bound to the person's own scope, never the firm-wide chat scope. */
export interface ActionPort {
  action(name: string): Promise<AnyAction | null>;
  /** The person's own clients (their scope, not firm-wide). */
  clients(): Promise<Array<{ id: string; slug: string | null; companyName: string }>>;
  killedTiers: ReadonlySet<string>;
  /** The action's input as a JSON schema for the model, or null when it cannot be expressed. */
  schemaOf(action: AnyAction): Record<string, unknown> | null;
  createCard(input: { draft: ChangesetDraft; contentHash: string; expiresAt: Date }): Promise<string | null>;
}

export interface LinkSources {
  ctx: ActionContext['auth'];
  now: Date;
  /** Staff data as far as the person's chat scope reaches. Loaded once per request. */
  loadStaff(): Promise<StaffData>;
  reads: readonly ReadSource[];
  /** Registration facts by app engagement id; one engagement when an id is given. */
  registrations(appEngagementId: string | null): Promise<Record<string, RegistrationFactsMap>>;
  stepTitle(stepId: string): string;
  changeStatus(id: string): Promise<ChangeStatus | null>;
  /** Null when Firm OS may not prepare cards (the default). */
  actions: ActionPort | null;
  /** The scoped reads behind the full-read tools. Without it the link offers the curated reads only. */
  data?: LinkDataPort;
}

/** The Ask VCFO reads Firm OS gets, by name. Firm OS caps all its connectors at 64 tools, so the list is kept short. */
export const READ_TOOL_NAMES = [
  // projects and checklist
  'getProjectSummary',
  'getPhaseProgress',
  'listWaitingOnClient',
  'listOverdueAndDueSoon',
  'listPendingApprovals',
  'getFirmPulse',
  'listStuck',
  'listMySteps',
  'getMyDay',
  // work, requests, board, vault
  'listTasks',
  'listDocumentRequests',
  'listBoardMeetings',
  'listBoardResolutionsPending',
  'listVaultDocuments',
  // clients, GST, records, receivables
  'findClient',
  'getGstReturnStatus',
  'listGstNotices',
  'queryRecords',
  'listReceivablesOutstanding',
  'listOverdueInvoices',
  // full reads (Dec 2026): board detail, receipts, SharePoint client folders, Tally and Zoho books
  'getBoardMeeting',
  'listBoardMinutesDue',
  'listRecentReceipts',
  'listReceivablesFollowUps',
  'listSharePointClientFolders',
  'searchClientFolder',
  'readClientFile',
  'getTallyLedgers',
  'listTallyVouchers',
  'getTallyOutstanding',
  'listZohoInvoices',
  'listZohoContacts',
] as const;

/** Record changes Firm OS may prepare as cards, and the tool name Firm OS sees for each. */
export const PROPOSALS: ReadonlyArray<readonly [tool: string, action: string]> = [
  ['propose_task', 'tasks.create'],
  ['propose_record_update', 'records.update'],
  ['propose_registration_field', 'registrations.setField'],
  ['propose_registration_expiry', 'registrations.setExpiry'],
  ['propose_step_status', 'statuses.setStep'],
];

const CLIENT_SCHEMA = (required: boolean) => ({
  type: 'object',
  properties: {
    client: { type: 'string', description: 'The client company name, project slug or id' },
    ...(required ? {} : { expiringWithinDays: { type: 'integer', description: 'Optional: only registrations that expire within this many days, 1 to 365' }, limit: { type: 'integer', description: 'Most rows, 1 to 200; default 50' } }),
  },
  required: required ? ['client'] : [],
  additionalProperties: false,
});

const DAY_MS = 86_400_000;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

/** One client in the staff data by id, slug or name. Throws a plain message when none or many match. */
export function pickClient(data: StaffData, key: unknown): StaffEngagement {
  const q = typeof key === 'string' ? key.trim() : '';
  if (!q) throw new LinkToolError('Name the client: its company name, project slug or id.');
  const lower = q.toLowerCase();
  const exact = data.engagements.find((e) => [e.engagement.id, e.engagement.slug, e.dbId].some((k) => k?.toLowerCase() === lower));
  if (exact) return exact;
  const lockable = data.engagements.map((e) => ({ id: e.dbId, slug: e.engagement.slug ?? null, companyName: e.engagement.companyName, e }));
  const named = companiesNamed(q, lockable).map((x) => x.e);
  const contains = named.length ? named : data.engagements.filter((e) => e.engagement.companyName.toLowerCase().includes(lower));
  if (contains.length === 1) return contains[0]!;
  if (contains.length > 1) {
    const names = contains.slice(0, 6).map((e) => e.engagement.companyName).join('; ');
    throw new LinkToolError(`More than one client matches "${q.slice(0, 60)}": ${names}. Ask which one.`);
  }
  throw new LinkToolError(`No client matching "${q.slice(0, 60)}" is in this person's VCFO Suite scope.`);
}

function registrationRows(facts: RegistrationFactsMap | undefined, stepTitle: (id: string) => string) {
  return Object.values(facts ?? {}).map((f) => ({
    registration: stepTitle(f.stepId),
    number: f.number,
    registeredOn: f.registeredOn,
    issuedOn: f.issuedOn,
    expiresOn: f.expiresOn,
    renewEveryMonths: f.renewEveryMonths,
    certificate: f.certificate?.name ?? null,
  }));
}

function filingsFor(data: StaffData, e: StaffEngagement) {
  const today = isoDay(data.now);
  const mine = data.filings.filter((f) => f.engagementId === e.dbId || f.engagementId === e.engagement.id);
  const open = mine.filter((f) => !f.filedOn).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const row = (f: (typeof mine)[number]) => ({ compliance: f.compliance, filing: f.particular, period: f.periodLabel ?? f.fyLabel ?? null, dueDate: f.dueDate, filedOn: f.filedOn });
  return {
    overdue: open.filter((f) => f.dueDate < today).map(row),
    dueNext: open.filter((f) => f.dueDate >= today).slice(0, 10).map(row),
    recentlyFiled: mine.filter((f) => f.filedOn).sort((a, b) => (b.filedOn ?? '').localeCompare(a.filedOn ?? '')).slice(0, 5).map(row),
  };
}

async function readNamed(sources: LinkSources, name: string, input: Record<string, unknown>): Promise<unknown> {
  const tool = sources.reads.find((r) => r.definition.name === name);
  if (!tool) return null;
  try {
    return await tool.run(input);
  } catch {
    return { error: 'not_available' };
  }
}

function readTools(sources: LinkSources): LinkTool[] {
  const wanted = new Set<string>(READ_TOOL_NAMES);
  const askReads = sources.reads
    .filter((r) => wanted.has(r.definition.name))
    .map(
      (r): LinkTool => ({
        name: r.definition.name,
        description: r.definition.description ?? r.definition.name,
        inputSchema: r.definition.input_schema as Record<string, unknown>,
        readOnly: true,
        run: (input) => r.run(input),
      }),
    );

  const snapshot: LinkTool = {
    name: 'getClientSnapshot',
    description:
      'Everything about one client in one call: project stage and progress, its registrations (GST, PAN, TAN, MSME and others, with numbers, dates and expiry), its compliances and filings (overdue, due next, recently filed), open tasks and open document requests. Use this first for any question about one client.',
    inputSchema: CLIENT_SCHEMA(true),
    readOnly: true,
    async run(input) {
      const data = await sources.loadStaff();
      const e = pickClient(data, input.client);
      const key = routeKey(e);
      const [summary, phases, regs, tasks, requests] = await Promise.all([
        STAFF_TOOLS.getProjectSummary!.run(data, { project: key }),
        STAFF_TOOLS.getPhaseProgress!.run(data, { engagementId: key }),
        sources.registrations(e.engagement.id).catch(() => ({}) as Record<string, RegistrationFactsMap>),
        readNamed(sources, 'listTasks', { company: key }),
        readNamed(sources, 'listDocumentRequests', { company: key }),
      ]);
      return {
        client: { company: e.engagement.companyName, projectId: key, stage: e.engagement.stage },
        summary,
        phases,
        registrations: registrationRows(regs[e.engagement.id], sources.stepTitle),
        compliances: filingsFor(data, e),
        openTasks: tasks,
        openDocumentRequests: requests,
      };
    },
  };

  const registrations: LinkTool = {
    name: 'listRegistrations',
    description:
      'Registrations held for clients (GST, PAN, TAN, MSME/Udyam, professional tax, shops and establishments, IEC and others): number, registered and issued dates, expiry and renewal. One client, or every client the person can see. Use expiringWithinDays for "which registrations expire soon".',
    inputSchema: CLIENT_SCHEMA(false),
    readOnly: true,
    async run(input) {
      const data = await sources.loadStaff();
      const one = typeof input.client === 'string' && input.client.trim() ? pickClient(data, input.client) : null;
      const facts = await sources.registrations(one ? one.engagement.id : null);
      const within = input.expiringWithinDays === undefined ? null : clampInt(input.expiringWithinDays, 30, 1, 365);
      const until = within === null ? null : isoDay(new Date(data.now.getTime() + within * DAY_MS));
      const rows = Object.entries(facts).flatMap(([appId, map]) => {
        const e = data.engagements.find((x) => x.engagement.id === appId || x.dbId === appId);
        return registrationRows(map, sources.stepTitle).map((r) => ({ company: e?.engagement.companyName ?? 'Unknown client', projectId: e ? routeKey(e) : appId, ...r }));
      });
      const kept = until ? rows.filter((r) => r.expiresOn && r.expiresOn.slice(0, 10) <= until).sort((a, b) => (a.expiresOn ?? '').localeCompare(b.expiresOn ?? '')) : rows;
      const limit = clampInt(input.limit, 50, 1, 200);
      return { count: kept.length, rows: kept.slice(0, limit), ...(kept.length > limit ? { more: kept.length - limit } : {}) };
    },
  };

  const changeStatus: LinkTool = {
    name: 'getChangeStatus',
    description: 'Where an approval card prepared from Firm OS stands (proposed, accepted, applied, rejected, expired), by the change id a propose_ tool returned.',
    inputSchema: { type: 'object', properties: { changeId: { type: 'string', description: 'The change id a propose_ tool returned' } }, required: ['changeId'], additionalProperties: false },
    readOnly: true,
    async run(input) {
      const id = typeof input.changeId === 'string' ? input.changeId.trim() : '';
      if (!UUID.test(id)) throw new LinkToolError('That is not a change id.');
      const found = await sources.changeStatus(id);
      if (!found) throw new LinkToolError('No card with that id is visible to this person.');
      return found;
    },
  };

  if (!sources.data) return [snapshot, registrations, ...askReads, changeStatus];
  const audience = sources.ctx.role === 'client' ? 'client' : 'staff';
  // The full-read queryRecords covers Ask VCFO's entities and every other area, so it replaces the Ask one.
  const full = fullReadTools({ audience, now: sources.now, loadStaff: sources.loadStaff, registrations: sources.registrations, stepTitle: sources.stepTitle, pickClient, data: sources.data });
  // A client gets the full reads over its own portal's areas and its registrations; never the staff tools.
  if (audience === 'client') return [...full, registrations];
  const fullNames = new Set(full.map((t) => t.name));
  return [...full, snapshot, registrations, ...askReads.filter((t) => !fullNames.has(t.name)), changeStatus];
}

/** The card line Firm OS shows the person. */
function cardLine(name: string, held: string | null): string {
  return held
    ? `Prepared, but it cannot be applied yet: ${held}`
    : `Prepared as an approval card in ${name}'s VCFO Suite Approvals inbox. Nothing changes until they accept it there.`;
}

/** True when this person may prepare this action as a card from Firm OS now. */
function mayPrepare(action: AnyAction | null, port: ActionPort, role: string): action is AnyAction {
  return Boolean(action && action.tier === 'T2' && agentMayExecute(action.tier) && !port.killedTiers.has(action.tier) && action.roles.includes(role as never));
}

async function proposalTools(sources: LinkSources): Promise<LinkTool[]> {
  const port = sources.actions;
  if (!port) return [];
  const tools: LinkTool[] = [];
  for (const [toolName, actionName] of PROPOSALS) {
    const offered = await port.action(actionName);
    if (!mayPrepare(offered, port, sources.ctx.role)) continue;
    const schema = port.schemaOf(offered);
    if (!schema) continue;
    tools.push({
      name: toolName,
      description: `Prepares an approval card: ${offered.description} It changes nothing by itself: the person accepts or rejects the card in their VCFO Suite Approvals inbox. engagementId takes the client's company name, slug or id.`,
      inputSchema: schema,
      readOnly: false,
      async run(raw) {
        // Checked again on every call: a kill switch or a role change since tools/list still holds.
        const action = await port.action(actionName);
        if (!mayPrepare(action, port, sources.ctx.role)) throw new LinkToolError('Preparing this change is switched off in VCFO Suite, or this person may not make it.');
        const input: Record<string, unknown> = { ...raw };
        let engagementId: string | null = null;
        if (typeof input.engagementId === 'string') {
          // Resolved inside the person's own clients, never the firm-wide read scope.
          const all = await port.clients();
          const q = input.engagementId.trim().toLowerCase();
          const exact = all.find((c) => c.id.toLowerCase() === q || c.slug?.toLowerCase() === q);
          const named = exact ? [exact] : companiesNamed(input.engagementId, all);
          if (named.length !== 1) throw new LinkToolError(named.length > 1 ? 'More than one of this person\'s clients matches. Ask which one.' : 'That client is not among this person\'s own clients, so they cannot change it.');
          engagementId = named[0]!.id;
          input.engagementId = engagementId;
        }
        const parsed = action.input.safeParse(input);
        if (!parsed.success) {
          throw new LinkToolError(`The input is not valid: ${parsed.error.issues.slice(0, 4).map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}`);
        }
        const actx: ActionContext = { auth: sources.ctx, engagementId, conversationId: null, runId: null, now: sources.now, via: 'ask' };
        const preview = await action.preview(actx, parsed.data);
        if (!preview || preview.rows.length === 0) return { prepared: false, message: 'There is nothing to change.' };
        if (preview.tier !== 'T2' || preview.recipients?.length) throw new LinkToolError('Only record changes can be prepared from Firm OS.');
        const client = preview.engagementId;
        const rows = client ? preview.rows.map((r) => (typeof r.target.engagementId === 'string' ? r : { ...r, target: { ...r.target, engagementId: client } })) : preview.rows;
        const draft: ChangesetDraft = { ...preview, rows };
        const contentHash = changesetHash(rows.map((r) => ({ action: r.action, target: r.target, newValue: r.newValue })));
        const changeId = await port.createCard({ draft, contentHash, expiresAt: new Date(sources.now.getTime() + CARD_HOURS * 3_600_000) });
        if (!changeId) throw new LinkToolError('That client is not available to this person.');
        const held = rows.find((r) => r.heldReason)?.heldReason ?? null;
        return {
          prepared: true,
          changeId,
          title: draft.title,
          changes: rows.map((r) => ({ label: r.label, from: r.displayOld, to: r.displayNew })),
          message: cardLine(sources.ctx.name, held),
        };
      },
    });
  }
  return tools;
}

/** The tools for one request, for this person. */
export async function buildLinkTools(sources: LinkSources): Promise<LinkTool[]> {
  // A client login only reads: it never gets the card tools, whatever the switch says.
  if (sources.ctx.role === 'client') return readTools(sources);
  return [...readTools(sources), ...(await proposalTools(sources))];
}
