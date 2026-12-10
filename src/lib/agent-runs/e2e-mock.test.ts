import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';
import type { LlmProvider } from '@/lib/ask/provider';
import type { GstReturnRunView } from '@/lib/gstzen/types';
import type { LiveSessionView } from '@/lib/live-browser/types';

/**
 * D4 (docs/specs/ask-vcfo/phase4/fix_plan.md): one chat commands an agent run end to end, in mock
 * mode. The real action picker, the real `agents.*` actions, the real run contract and controls,
 * the real local template, block hydration, the changeset row apply and the block's control route
 * all run. Only the edges are fakes: the database repositories, the GSP calls behind
 * `startReturnRun`, the live browser behind `startLiveSession`, the broker and its socket, and the
 * small model (a scripted reply). Nothing reaches a portal.
 *
 * The guards are checked on the way: nothing submits or pays, nothing types a login, captcha or OTP,
 * a resumed session fills only while someone watches (G12), and the person names the login (G14).
 */

vi.mock('server-only', () => ({}));

const lead: AuthContext = { userId: 'u-lead', email: 'lead@x.test', name: 'Asha', role: 'intern' };
const NOW = new Date('2026-11-29T10:00:00.000Z');
const KESTREL = { id: '44444444-4444-4444-8444-444444444444', slug: 'kestrel', companyName: 'Kestrel Foods Private Limited', deletedAt: null, state: {} };

/* ------------------------------------------------------------------ the world behind the fakes */

const sessions = new Map<string, LiveSessionView>();
const gstRuns = new Map<string, GstReturnRunView>();
const cards: Array<{ id: string; draft: { rows: Array<Record<string, unknown>> } }> = [];
const outside = { liveStarts: [] as Array<Record<string, unknown>>, gstActions: [] as string[], socket: [] as Array<{ t: string }>, broker: [] as string[], audit: [] as string[] };
let seq = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

// Clients the M2 scenario creates through the real clients.createProjectWithClient action (item 2.7).
const created: Array<{ id: string; slug: string; companyName: string; deletedAt: null; state: object; stage: string; health: string; createdAt: Date }> = [];
const createProjectWithClient = vi.fn(async (_ctx: unknown, input: { companyName: string; clientEmail: string; internIds?: string[]; managerId?: string }, _opts: unknown) => {
  const slug = input.companyName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const engagement = { id: uuid(), slug, companyName: input.companyName, deletedAt: null, state: {}, stage: 'Onboarding', health: 'on_track', createdAt: NOW };
  created.push(engagement);
  return { engagement, clientId: `client-${slug}`, clientUserId: `user-${slug}` };
});

vi.mock('@/db/repositories/engagements', () => ({
  listEngagements: async () => [KESTREL, ...created],
  createProjectWithClient: (...a: Parameters<typeof createProjectWithClient>) => createProjectWithClient(...a),
  getEngagementById: async (_ctx: unknown, id: string) => (id === KESTREL.id ? KESTREL : null),
  checklistStateFromRow: () => ({}),
}));
vi.mock('@/db/repositories/ask-changesets', () => ({
  createAskChangeset: async (_ctx: unknown, input: { draft: { rows: Array<Record<string, unknown>> } }) => {
    const id = uuid();
    cards.push({ id, draft: input.draft });
    return id;
  },
  // The agent batches one turn's T2 changes onto the card that turn opened (item 2.2).
  appendAskChangesetRows: async (_ctx: unknown, id: string, rows: Array<Record<string, unknown>>, _now: Date, opts: { title: () => string; engagementId: string | null }) => {
    const card = cards.find((c) => c.id === id) as { draft: { rows: Array<Record<string, unknown>>; title?: string; engagementId?: string | null } } | undefined;
    if (!card) return false;
    card.draft.rows.push(...rows);
    card.draft.title = opts.title();
    if (card.draft.engagementId !== opts.engagementId) card.draft.engagementId = null;
    return true;
  },
  // The repository's own rule (a pure function there): a row marked needsManager waits for the manager.
  rowNeedsManager: (row: { target: Record<string, unknown> }) => row.target.needsManager === true,
  // What the card view reads; row status is kept in `rowStatus` as decideChangeset would store it.
  getAskChangesetSummary: async (_ctx: unknown, id: string) => {
    const card = cards.find((c) => c.id === id) as { id: string; draft: { title: string; engagementId: string | null; rows: Array<Record<string, unknown>> } } | undefined;
    if (!card) return null;
    return {
      owner: true,
      manager: true,
      companyName: '',
      changeset: { id, title: card.draft.title, tier: 'T2', recipients: [], engagementId: card.draft.engagementId ?? null, status: 'proposed', contentHash: 'h', expiresAt: NOW, decidedById: null },
      rows: card.draft.rows.map((row, i) => ({ ...row, id: `${id}-r${i}`, status: rowStatus.get(`${id}-r${i}`) ?? 'proposed', heldReason: row.heldReason ?? null, error: null })),
    };
  },
}));
const rowStatus = new Map<string, string>();
vi.mock('@/db/repositories/profiles', () => ({
  listInternOptions: async () => [{ id: 'u-lead', name: 'Asha', email: 'lead@x.test' }],
  listManagerOptions: async () => [{ id: 'u-mgr', name: 'Ravi', email: 'ravi@x.test' }],
  isEmailRegistered: async () => false,
}));
vi.mock('@/lib/compliance/regenerate-event', () => ({ requestComplianceRegenerate: vi.fn(async () => undefined) }));
vi.mock('@/db/repositories/ask-memories', () => ({ listMemoriesForPrompt: async () => [] }));
vi.mock('@/db/repositories/engagement-recipients', () => ({ resolveEngagementRecipients: async () => null }));
vi.mock('@/db/repositories/client-reminders', () => ({ resolveReminderTarget: vi.fn(), lastReminderWithinWindow: vi.fn() }));
vi.mock('@/db/repositories/tasks', () => ({ createTask: vi.fn(), updateTask: vi.fn(), listTasks: vi.fn(async () => []) }));
vi.mock('@/db/repositories/document-requests', () => ({ createDocumentRequest: vi.fn(), updateDocumentRequest: vi.fn(), listDocumentRequests: vi.fn(async () => []) }));
vi.mock('@/db/repositories/audit-events', () => ({ recordAuditEvent: vi.fn(), recordAuditEventOnce: vi.fn() }));
vi.mock('@/lib/email/send-after-response', () => ({ notifyEngagementEventSoon: vi.fn() }));
vi.mock('@/lib/reminders/send-client-reminder', () => ({ sendClientReminder: vi.fn() }));
vi.mock('@/storage/s3', () => ({ getObjectBuffer: vi.fn(), putObject: vi.fn(), bucketKey: (b: string, k: string) => `${b}/${k}` }));
vi.mock('@/lib/sharepoint/start-drop', () => ({ startSharepointDrop: vi.fn() }));
vi.mock('@/lib/ask/agent/cancel', () => ({ cancelAgentRunByPerson: vi.fn() }));
vi.mock('@/lib/ask/agent/run', () => ({ startAgentRun: vi.fn() }));
const requireAnyRole = vi.fn();
vi.mock('@/auth/guards', () => ({ requireAnyRole: (...a: unknown[]) => requireAnyRole(...a) }));

class GstAgentError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
vi.mock('@/db/repositories/gst-agent-scope', () => ({ GstAgentError }));
vi.mock('@/db/repositories/gstn-sessions', () => ({ getEngagementGstnSession: async () => ({ gstin: '29AAKCK1234F1Z5', session: null, companyName: KESTREL.companyName }) }));
vi.mock('@/lib/api/assist-profile', () => ({
  assistProfileFor: async () => ({ ok: true, inputs: {}, result: { schemaVersion: 1, companyName: KESTREL.companyName, profile: { company: { proposedName1: 'Kestrel Foods' } }, missing: [], notes: [] } }),
}));

// The GSP side: a return run starts waiting for the client's consent OTP; only Cancel is ever pressed here.
vi.mock('@/lib/gstzen/returns', () => ({
  startReturnRun: async (_ctx: unknown, input: { engagementId: string; form: 'gstr3b'; period: string }) => {
    const id = uuid();
    const run: GstReturnRunView = {
      id,
      engagementId: input.engagementId,
      gstin: '29AAKCK1234F1Z5',
      form: input.form,
      period: input.period,
      periodLabel: 'Oct 2026',
      status: 'consent_needed',
      summary: null,
      checks: {},
      flow: { signatoryPanMasked: null } as GstReturnRunView['flow'],
      arn: null,
      filedAt: null,
      error: null,
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    };
    gstRuns.set(id, run);
    return { run, session: null, otp: [] };
  },
  runReturnAction: async (_ctx: unknown, id: string, a: { action: string }) => {
    outside.gstActions.push(a.action);
    if (a.action !== 'cancel') throw new Error(`the chat pressed ${a.action}`);
    gstRuns.set(id, { ...gstRuns.get(id)!, status: 'cancelled' });
    return { run: gstRuns.get(id)!, session: null, otp: [] };
  },
}));

// The live browser side: the portal opens on the mock and waits for the person to log in.
vi.mock('@/lib/live-browser/start', () => ({
  startLiveSession: async (_ctx: unknown, input: Record<string, unknown>) => {
    outside.liveStarts.push(input);
    const id = uuid();
    const session: LiveSessionView = {
      id,
      engagementId: String(input.engagementId),
      companyName: KESTREL.companyName,
      taskId: String(input.taskId),
      runId: null,
      startedBy: lead.userId,
      startedByName: lead.name,
      portalHost: 'localhost',
      portalLoginLabel: String(input.portalLoginLabel),
      status: 'ready',
      open: true,
      gate: 'LOGIN',
      progressText: 'Log in on the portal.',
      fieldsTotal: 8,
      fieldsDone: 0,
      node: 'mock',
      egressIp: null,
      viewers: [],
      createdAt: NOW.toISOString(),
      readyAt: NOW.toISOString(),
      lastActivityAt: NOW.toISOString(),
      endedAt: null,
      endReason: null,
    };
    sessions.set(id, session);
    return { status: 201, body: { ok: true, session } };
  },
}));
vi.mock('@/lib/agent-runs/live-socket', () => ({
  sendLiveControl: async (sessionId: string, _userId: string, message: { t: 'pause' | 'resume' }) => {
    outside.socket.push(message);
    const s = sessions.get(sessionId)!;
    sessions.set(sessionId, { ...s, status: message.t === 'pause' ? 'paused' : 'running' });
    return { confirmed: true };
  },
}));
class LiveBrowserAccessError extends Error {
  constructor(readonly status: number) {
    super('live');
  }
}
vi.mock('@/db/repositories/live-browser-sessions', () => ({
  LiveBrowserAccessError,
  assertSessionOwner: async (ctx: AuthContext, id: string) => {
    const s = sessions.get(id);
    if (!s) throw new LiveBrowserAccessError(404);
    if (s.startedBy !== ctx.userId) throw new LiveBrowserAccessError(403);
    return { ...s, open: ['starting', 'ready', 'your_turn', 'running', 'paused'].includes(s.status) };
  },
  systemEndSession: async (id: string, reason: string) => {
    const s = sessions.get(id)!;
    const ended = { ...s, status: reason as LiveSessionView['status'], open: false, endedAt: NOW.toISOString(), endReason: reason };
    sessions.set(id, ended);
    return ended;
  },
}));
vi.mock('@/lib/live-browser/audit', () => ({
  auditLiveSession: async (_ctx: unknown, _s: unknown, kind: string) => void outside.audit.push(kind),
  auditLiveSessionChange: async () => undefined,
}));
class BrokerUnavailable extends Error {}
vi.mock('@/lib/live-browser/broker-client', () => ({
  BrokerUnavailable,
  brokerPost: async (path: string) => {
    outside.broker.push(path);
    return { status: 200, json: { ok: true } };
  },
}));

// The runs, read from the world through the real adapters, as the four tables' repositories would.
vi.mock('@/lib/agent-runs/runs', async () => {
  const { fromGstRun, fromLiveSession } = await import('./adapters');
  const { isOpenAgentRunStatus, parseAgentRunId } = await import('./contract');
  class AgentRunForbiddenError extends Error {}
  const one = async (ctx: AuthContext, kind: string, rowId: string) => {
    if (ctx.role === 'client') throw new AgentRunForbiddenError();
    if (kind === 'session') return sessions.has(rowId) ? fromLiveSession(sessions.get(rowId)!) : null;
    if (kind === 'gst') return gstRuns.has(rowId) ? fromGstRun(gstRuns.get(rowId)!, { companyName: KESTREL.companyName }) : null;
    return null;
  };
  const all = () => [...[...sessions.values()].map((s) => fromLiveSession(s)), ...[...gstRuns.values()].map((g) => fromGstRun(g, { companyName: KESTREL.companyName }))].reverse();
  return {
    AgentRunForbiddenError,
    getAgentRunByKind: one,
    getAgentRunView: async (ctx: AuthContext, id: string) => {
      const p = parseAgentRunId(id);
      return p ? one(ctx, p.kind, p.rowId) : null;
    },
    listAgentRunViews: async (ctx: AuthContext, filters: { state: string }) => {
      if (ctx.role === 'client') return [];
      return all().filter((r) => filters.state !== 'open' || isOpenAgentRunStatus(r.status));
    },
  };
});

// SharePoint for the 1 Dec chat: the Clients folder holds these, and Kestrel is already a client.
const SHAREPOINT_FOLDERS = [
  { id: 'd-web', name: 'WebPT' },
  { id: 'd-webs', name: 'Web-PT Services' },
  { id: 'd-route', name: 'Routeware' },
  { id: 'd-kes', name: 'Kestrel Foods' },
];
vi.mock('@/lib/sharepoint/client-folder', () => {
  class SharepointRefused extends Error {}
  return {
    SharepointRefused,
    SHAREPOINT_COPY: { not_connected: 'Microsoft 365 is not connected.' },
    openClientsRoot: async () => ({ access: 'tok', driveId: 'drive-1', rootId: 'clients' }),
    listClientFolders: async () => SHAREPOINT_FOLDERS,
  };
});
vi.mock('@/db/repositories/sharepoint-files-seen', () => ({ listSeenSharepointFiles: vi.fn(async () => []) }));
vi.mock('@/db/repositories/ask-runs', () => ({ lockAskRun: vi.fn(async () => true) }));

const { pickAndPrepare } = await import('@/lib/ask/do/pick-action');
const { applyRow } = await import('@/lib/ask/changeset/apply');
const { answerLocalTemplate, matchLocalTemplate } = await import('@/lib/ask/templates/local');
const { LIST_AGENT_RUNS_TOOL } = await import('@/lib/ask/tools/connectors/agents');
const { listAgentRunViews } = await import('@/lib/agent-runs/runs');
const { POST: control } = await import('../../../app/api/agent-runs/[id]/control/route');

/* ---------------------------------------------------------------------------- the chat side */

function model(reply: Record<string, unknown>): LlmProvider {
  const full = { action: 'none', company: '', step: '', title: '', status: '', dueDate: '', note: '', subject: '', body: '', assignToMe: false, ...reply };
  return { name: 'mock', complete: async () => ({ model: 'mock', content: [{ type: 'text', text: JSON.stringify(full) }] as never, stopReason: 'end_turn', usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 } }) };
}
const chat = (message: string, reply: Record<string, unknown>) => pickAndPrepare({ ctx: lead, message, onScreen: null, conversationId: 'conv-1', provider: model(reply), model: 'haiku', now: NOW });

/** The person accepts the card's one row: the same step `decideChangeset` runs for each accepted row. */
async function accept(changesetId: string) {
  const card = cards.find((c) => c.id === changesetId)!;
  const row = card.draft.rows[0]!;
  return applyRow({ auth: lead, engagementId: KESTREL.id, conversationId: 'conv-1', runId: null, now: NOW, via: 'ask' }, { id: 'row-1', status: 'proposed', ...row } as never);
}

async function whatIsRunning() {
  const question = matchLocalTemplate('What is running?')!;
  expect(question.tool).toBe('listAgentRuns');
  return answerLocalTemplate(question, (_tool, input) => LIST_AGENT_RUNS_TOOL.run({ ctx: lead, data: { now: NOW } as never }, input), { shell: 'admin', linkBase: '/app/lead' });
}

const press = async (runId: string, body: Record<string, unknown>) => {
  const res = await control(new Request('https://app.test/x', { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id: encodeURIComponent(runId) }) });
  return { status: res.status, body: (await res.json()) as { ok: boolean; summary?: string; error?: string; block?: Record<string, unknown> } };
};

beforeEach(() => {
  sessions.clear();
  gstRuns.clear();
  cards.length = 0;
  created.length = 0;
  rowStatus.clear();
  for (const list of Object.values(outside)) list.length = 0;
  requireAnyRole.mockResolvedValue({ ok: true, ctx: lead });
});

describe('mock mode: one chat commands a GST return agent', () => {
  it('start -> Before I fill card -> accept -> listed -> "what is running?" -> pause refused -> cancel from the block', async () => {
    // 1. The request puts the Before I fill list and a start card in the chat. Nothing runs yet.
    const started = await chat('start GSTR-3B for Kestrel', { action: 'agents.start', company: 'Kestrel', title: 'GSTR-3B' });
    expect(started?.changesetId).toBeDefined();
    expect(started?.blocks?.[0]).toMatchObject({ type: 'checklist', title: 'Before I fill: GSTR-3B Agent' });
    expect(started?.line).toContain('Nothing starts until you accept the card. You give every OTP and pay any cash yourself');
    expect(gstRuns.size).toBe(0);

    // 2. The person accepts: the run starts through the GST card's own path.
    expect((await accept(started!.changesetId!)).patch.status).toBe('applied');
    expect(gstRuns.size).toBe(1);
    const [run] = await listAgentRunViews(lead, { state: 'open', period: 'all', agent: null, search: '' });
    expect(run).toMatchObject({ kind: 'gst', status: 'waiting_person', label: 'Your turn: consent OTP', agentName: 'GSTR-3B Agent' });

    // 3. "What is running?" answers with no model call, the run drawn from its own view.
    const running = await whatIsRunning();
    expect(running?.line).toMatch(/^1 agent run is open/);
    expect(running?.blocks).toEqual([
      expect.objectContaining({ type: 'agentRun', agent: 'GSTR-3B Agent', status: 'Your turn: consent OTP', waitingFor: 'the OTP, typed by a person', runId: run!.id, controls: ['cancel'], href: '/app/lead/assist-runs' }),
    ]);

    // 4. Pause is refused with the reason: a GST return moves only when a person presses the next step.
    const paused = await chat('pause the GSTR-3B run', { action: 'agents.pause', title: 'GSTR-3B' });
    expect(paused?.line).toMatch(/^A GST return moves one step at a time/);

    // 5. Stop from the block: two presses, then the run is cancelled through the card's own Cancel.
    expect((await press(run!.id, { control: 'cancel' })).status).toBe(400);
    const stopped = await press(run!.id, { control: 'cancel', confirm: true });
    expect(stopped).toMatchObject({ status: 200, body: { ok: true, block: { status: 'Cancelled' } } });
    expect(await listAgentRunViews(lead, { state: 'open', period: 'all', agent: null, search: '' })).toEqual([]);

    // Guards: the chat never saved, proceeded, filed, paid or gave an OTP on the return.
    expect(outside.gstActions).toEqual(['cancel']);
  });
});

describe('mock mode: one chat commands a live portal session', () => {
  it('start with the login -> accept -> listed -> pause from the block -> resume from chat -> cancel on a card', async () => {
    // Without the login named, the card is held (G14) and nothing starts.
    const held = await chat('start SPICe+ Part A for Kestrel', { action: 'agents.start', company: 'Kestrel', title: 'SPICe+ Part A' });
    expect(held?.line).toMatch(/It cannot start yet: Say which portal login you are using/);
    expect((await accept(held!.changesetId!)).patch.status).toBe('held');
    expect(outside.liveStarts).toEqual([]);

    const started = await chat('start SPICe+ Part A for Kestrel with login kestrel-mca', { action: 'agents.start', company: 'Kestrel', title: 'SPICe+ Part A' });
    expect(started?.line).toContain('You log in and type any captcha or OTP yourself, and you press Submit.');
    expect((await accept(started!.changesetId!)).patch.status).toBe('applied');
    // The live start got only the client, the task, the login label and the card's G13 approval table (hashes only, LB-05): no password, captcha or OTP.
    expect(outside.liveStarts).toEqual([{ engagementId: KESTREL.id, taskId: 'spice-a', portalLoginLabel: 'kestrel-mca', approved: [] }]);

    const [session] = await listAgentRunViews(lead, { state: 'open', period: 'all', agent: null, search: '' });
    expect(session).toMatchObject({ kind: 'session', status: 'waiting_person', gate: 'LOGIN' });
    expect((await whatIsRunning())?.blocks?.[0]).toMatchObject({ agent: 'Name Reservation Agent', waitingFor: 'you to log in on the portal and type any captcha', controls: ['pause', 'cancel'] });

    // The person logs in on the portal themselves; the agent fills.
    sessions.set(session!.rowId, { ...sessions.get(session!.rowId)!, status: 'running', gate: null, fieldsDone: 2 });

    // Pause from the block's button: the viewer socket's own pause message.
    const paused = await press(session!.id, { control: 'pause' });
    expect(paused).toMatchObject({ status: 200, body: { ok: true, block: { status: 'Paused', controls: ['resume', 'cancel'] } } });

    // Resume from the chat, at once (T1). It fills only while someone watches (G12).
    const resumed = await chat('resume the name reservation agent', { action: 'agents.resume', title: 'name reservation' });
    expect(resumed?.line).toContain('fills only while someone watches the session');
    expect(resumed?.blocks?.[0]).toMatchObject({ status: 'Running', controls: ['pause', 'cancel'] });

    // Cancel from the chat goes on a card; only the accept stops it.
    const asked = await chat('stop the name reservation run', { action: 'agents.cancel', title: 'name reservation' });
    expect(asked?.changesetId).toBeDefined();
    expect(sessions.get(session!.rowId)!.status).toBe('running');
    expect((await accept(asked!.changesetId!)).patch.status).toBe('applied');
    expect(sessions.get(session!.rowId)).toMatchObject({ status: 'cancelled', open: false });

    // Guards: only pause and resume went down the socket, only Stop reached the broker, cancel was audited.
    expect(outside.socket).toEqual([{ t: 'pause' }, { t: 'resume' }]);
    expect(outside.broker).toEqual([`/sessions/${session!.rowId}/stop`]);
    expect(outside.audit).toEqual(['cancel']);
  });

  it('a client cannot start, list or press anything', async () => {
    const client = { ...lead, role: 'client' as const };
    expect(await pickAndPrepare({ ctx: client, message: 'start GSTR-3B for Kestrel', onScreen: null, conversationId: 'c', provider: model({ action: 'agents.start', title: 'GSTR-3B' }), model: 'haiku', now: NOW })).toBeNull();
    requireAnyRole.mockResolvedValue({ ok: false, status: 403, error: 'Forbidden' });
    expect((await press(`gst:${uuid()}`, { control: 'pause' })).status).toBe(403);
    expect(gstRuns.size + sessions.size).toBe(0);
  });
});

/* ------------------------------------------------------ the owner's chat of 1 Dec 2026 (item 1.13) */

describe("mock mode: the owner's 1 Dec chat, as the general agent", () => {
  /*
   * Each turn is one fresh inline loop seeded with the earlier turns, as `runInlineAgent` seeds it:
   * the real agent tools (`buildAgentTools`, with the real listSharePointClientFolders and findClient
   * over a fake SharePoint), the real prompt, the real loop and `show_plan`. The model is scripted,
   * but it reads what the tools and the earlier turns gave it, so "for all" can only name the
   * folders the first turn listed.
   */
  it('lists addable SharePoint clients -> "for all" plans every one -> "create webpt" plans -> "search similar name" answers', async () => {
    const { buildAgentTools } = await import('@/lib/ask/agent/tools');
    const { newLoopState, runAgentTurns } = await import('@/lib/ask/agent/loop');
    const { agentSystem } = await import('@/lib/ask/agent/prompt');
    const { isRefusal } = await import('../../../tests/ask/evals/general/score');
    type Msg = { role: string; content: unknown };
    type Turn = { sender: 'user' | 'assistant'; text: string };

    const admin: AuthContext = { userId: 'u-admin', email: 'admin@x.test', name: 'Owner', role: 'admin' };
    const staffData = { engagements: [{ dbId: KESTREL.id, engagement: { id: KESTREL.slug, slug: KESTREL.slug, companyName: KESTREL.companyName, stage: 'Incorporation' }, state: {} }], filings: [], now: NOW };
    const tools = await buildAgentTools({ ctx: admin, runId: 'run-dec1', conversationId: 'conv-dec1', engagementId: null, now: NOW, approvalHours: 24, loadStaff: async () => staffData as never });
    expect(tools.map((t) => t.definition.name)).toEqual(expect.arrayContaining(['listSharePointClientFolders', 'findClient']));
    const system = agentSystem({ firmName: 'SBC', today: '2026-12-01', memory: { stable: '', turn: '' } });

    const usage = { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 };
    const call = (name: string, input: Record<string, unknown>) => ({ model: 'mock', stopReason: 'tool_use', usage, content: [{ type: 'tool_use', id: `tu-${name}-${Math.random()}`, name, input }] as never });
    const say = (text: string) => ({ model: 'mock', stopReason: 'end_turn', usage, content: [{ type: 'text', text }] as never });
    /** The last tool result the model was sent, parsed. */
    const lastResult = (messages: Msg[]) => {
      const blocks = messages.at(-1)!.content as Array<{ type: string; content: string }>;
      return JSON.parse(blocks.find((b) => b.type === 'tool_result')!.content) as Record<string, unknown>;
    };
    const asText = (m: Msg) => (typeof m.content === 'string' ? m.content : '');

    // The scripted model: what it does depends only on the request and what it was sent.
    const seen: Msg[][] = [];
    const provider: LlmProvider = {
      name: 'scripted',
      async complete(req) {
        const messages = req.messages as Msg[];
        seen.push(structuredClone(messages));
        const request = asText(messages.findLast((m) => typeof m.content === 'string' && m.role === 'user')!);
        const toolTurn = typeof messages.at(-1)!.content !== 'string';
        if (/sharepoint that can be added/i.test(request)) {
          if (!toolTurn) return call('listSharePointClientFolders', {});
          const result = lastResult(messages) as { addable: string[] };
          return say(`${result.addable.length} SharePoint client folders can be added: ${result.addable.join(', ')}.`);
        }
        if (/for all of them/i.test(request)) {
          // "them" is the list in the previous answer, read from the earlier turns.
          const before = messages.slice(0, -1).filter((m) => m.role === 'assistant').map(asText).join('\n');
          const names = (before.match(/can be added: (.+)\./)?.[1] ?? '').split(', ').filter(Boolean);
          return call('show_plan', { goal: `Add the ${names.length} SharePoint clients to VCFO Suite`, steps: names.map((n) => ({ text: `Create ${n} as a client with a project`, kind: 'write' })) });
        }
        if (/create webpt/i.test(request)) {
          if (!toolTurn) return call('findClient', { name: 'WebPT' });
          return call('show_plan', {
            goal: 'Add WebPT to VCFO Suite and fetch its files',
            steps: [
              { text: 'Find WebPT in SharePoint', kind: 'read' },
              { text: 'Create WebPT as a client with a project', kind: 'write' },
              { text: 'Fetch its files from SharePoint', kind: 'write' },
            ],
          });
        }
        if (/similar name/i.test(request)) {
          if (!toolTurn) {
            // The name comes from the earlier turn ("create webpt ...").
            const earlier = messages.slice(0, -1).map(asText).join('\n');
            return call('findClient', { name: /webpt/i.test(earlier) ? 'WebPT' : '' });
          }
          const result = lastResult(messages) as { matches: Array<{ name: string; source: string }> };
          return say(`Similar names: ${result.matches.slice(0, 3).map((m) => `${m.name} (${m.source})`).join(', ')}.`);
        }
        return say('No script for this request.');
      },
    };

    const history: Turn[] = [];
    async function turn(message: string) {
      const run = await runAgentTurns({ state: newLoopState(message, history), tools, provider, model: 'agent', system, maxTurns: 6, plan: true });
      history.push({ sender: 'user', text: message });
      const reply = run.outcome.kind === 'done' ? run.outcome.text : run.outcome.kind === 'plan' ? 'Here is my plan.' : `(${run.outcome.kind})`;
      history.push({ sender: 'assistant', text: reply });
      expect(isRefusal({ line: reply, origin: 'generated', path: 'agent_run' }), `${message} -> ${reply}`).toBe(false);
      return run;
    }

    // 1. The list: the real tool splits the folders, so Kestrel (already a client) is not addable.
    const listed = await turn('List the clients in SharePoint that can be added to VCFO Suite.');
    expect(listed.outcome).toEqual({ kind: 'done', text: '3 SharePoint client folders can be added: WebPT, Web-PT Services, Routeware.' });

    // 2. "For all": a plan with one write per folder the first turn listed, and nothing else.
    const forAll = await turn('Do it for all of them.');
    expect(forAll.outcome.kind).toBe('plan');
    const allPlan = (forAll.outcome as { plan: { steps: Array<{ text: string; kind: string }> } }).plan;
    expect(allPlan.steps.map((s) => s.text)).toEqual(['Create WebPT as a client with a project', 'Create Web-PT Services as a client with a project', 'Create Routeware as a client with a project']);
    expect(allPlan.steps.every((s) => s.kind === 'write')).toBe(true);
    // The model was sent the first turn's list with "for all".
    expect(JSON.stringify(seen.at(-1))).toContain('can be added: WebPT, Web-PT Services, Routeware');

    // 3. "Create webpt": it looks the name up first, then shows a plan with writes and waits.
    const create = await turn('Create WebPT as a client with a project, and fetch its files from SharePoint.');
    expect(create.outcome.kind).toBe('plan');
    expect(create.state.plan?.plan.steps.map((s) => s.kind)).toEqual(['read', 'write', 'write']);
    expect(JSON.stringify(create.state.messages)).toContain('findClient');

    // 4. "Search similar name": the name comes from the turn before, and the real findClient ranks it.
    const similar = await turn('Search for a similar name.');
    expect(similar.outcome.kind).toBe('done');
    const line = (similar.outcome as { text: string }).text;
    expect(line).toMatch(/^Similar names: WebPT \(sharepoint\), Web-PT Services \(sharepoint\)/);

    // Nothing was written: every write in the chat waits on a plan or a card.
    expect(cards).toHaveLength(0);
    // The first import of the agent tools loads the action registry, which can pass 5 s under full-suite load.
  }, 30_000);
});

/* --------------------------------------------- M2: every VCFO client from SharePoint (item 2.7) */

describe('mock mode: create all VCFO clients from SharePoint, as the general agent', () => {
  /*
   * One request through the real agent tools, prompt, loop, show_plan and the real
   * clients.createProjectWithClient action: the plan waits for Run, Run gives one batch card with a
   * row per addable folder, Accept all applies every row, and the clients then exist. Only the
   * repositories, SharePoint and the model are fakes.
   */
  it('plan -> Run -> one batch card grouped by client -> Accept all -> the clients exist', async () => {
    const { buildAgentTools, actionToolName } = await import('@/lib/ask/agent/tools');
    const { newLoopState, resumeWithDecision, resumeWithPlan, runAgentTurns } = await import('@/lib/ask/agent/loop');
    const { agentSystem } = await import('@/lib/ask/agent/prompt');
    const { PLAN_APPROVED } = await import('@/lib/ask/agent/plan-tool');
    // This file mocks agent/run for the earlier scenarios; the decision line is the real one.
    const { describeDecision } = await vi.importActual<typeof import('@/lib/ask/agent/run')>('@/lib/ask/agent/run');
    const { loadChangesetView } = await import('@/lib/ask/changeset/view');
    type Msg = { role: string; content: unknown };

    const admin: AuthContext = { userId: 'u-admin', email: 'admin@x.test', name: 'Owner', role: 'admin' };
    const staffData = { engagements: [{ dbId: KESTREL.id, engagement: { id: KESTREL.slug, slug: KESTREL.slug, companyName: KESTREL.companyName, stage: 'Incorporation' }, state: {} }], filings: [], now: NOW };
    const tools = await buildAgentTools({ ctx: admin, runId: 'run-m2', conversationId: 'conv-m2', engagementId: null, now: NOW, approvalHours: 24, loadStaff: async () => staffData as never });
    const createTool = actionToolName('clients.createProjectWithClient');
    expect(tools.map((t) => t.definition.name)).toEqual(expect.arrayContaining(['listSharePointClientFolders', createTool]));
    const system = agentSystem({ firmName: 'SBC', today: '2026-12-01', memory: { stable: '', turn: '' } });

    const usage = { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 };
    let n = 0;
    const calls = (...list: Array<[string, Record<string, unknown>]>) => ({ model: 'mock', stopReason: 'tool_use', usage, content: list.map(([name, input]) => ({ type: 'tool_use', id: `tu-${++n}`, name, input })) as never });
    const say = (text: string) => ({ model: 'mock', stopReason: 'end_turn', usage, content: [{ type: 'text', text }] as never });
    const results = (messages: Msg[]) => (typeof messages.at(-1)!.content === 'string' ? [] : (messages.at(-1)!.content as Array<{ type: string; content: string }>).filter((b) => b.type === 'tool_result'));

    // The scripted model reads only the request and what the tools sent back.
    let folders: string[] = [];
    const provider: LlmProvider = {
      name: 'scripted',
      async complete(req) {
        const messages = req.messages as Msg[];
        const back = results(messages);
        if (back.length === 0) return calls(['listSharePointClientFolders', {}]);
        const first = back[0]!.content;
        if (first.startsWith('{') && 'addable' in JSON.parse(first)) {
          folders = (JSON.parse(first) as { addable: string[] }).addable;
          return calls(['show_plan', { goal: `Add the ${folders.length} SharePoint clients to VCFO Suite`, steps: [{ text: 'List the SharePoint client folders', kind: 'read' }, ...folders.map((f) => ({ text: `Create ${f} as a client with a project`, kind: 'write' }))] }]);
        }
        if (first === PLAN_APPROVED) {
          // Every change in one turn, so they land on one card.
          return calls(...folders.map((f): [string, Record<string, unknown>] => [createTool, { companyName: `${f} Private Limited`, value: `founder@${f.toLowerCase().replace(/[^a-z]/g, '')}.test`, lead: 'Asha', manager: 'Ravi' }]));
        }
        if (first.startsWith('The person decided the card')) return say(`Created ${folders.length} clients: ${folders.join(', ')}. ${first}`);
        return say('No script for this step.');
      },
    };

    // 1. The request: the real list tool, then a plan with writes. Nothing is prepared yet.
    const asked = await runAgentTurns({ state: newLoopState('Create all VCFO clients from SharePoint.'), tools, provider, model: 'agent', system, maxTurns: 8, plan: true });
    expect(asked.outcome.kind).toBe('plan');
    const plan = (asked.outcome as { plan: { steps: Array<{ text: string; kind: string }> } }).plan;
    expect(plan.steps.filter((s) => s.kind === 'write').map((s) => s.text)).toEqual(['Create WebPT as a client with a project', 'Create Web-PT Services as a client with a project', 'Create Routeware as a client with a project']);
    expect(cards).toHaveLength(0);

    // 2. Run: the plan route's text goes back as the show_plan result, and one turn prepares one card.
    const ran = await runAgentTurns({ state: resumeWithPlan(asked.state, PLAN_APPROVED), tools, provider, model: 'agent', system, maxTurns: 8, plan: true });
    expect(ran.outcome.kind).toBe('approval');
    expect(cards).toHaveLength(1);
    const card = cards[0]!;
    expect((ran.outcome as { changesetId: string }).changesetId).toBe(card.id);
    expect(card.draft.rows.map((r) => (r.target as { companyName: string }).companyName)).toEqual(['WebPT Private Limited', 'Web-PT Services Private Limited', 'Routeware Private Limited']);
    expect(card.draft.rows.every((r) => !r.heldReason)).toBe(true);
    // The run waits on that one card for all three calls.
    expect(ran.state.pending).toMatchObject({ changesetId: card.id });
    expect(ran.state.pending!.also).toHaveLength(2);
    expect(ran.state.pending!.next).toBeUndefined();
    expect(createProjectWithClient).not.toHaveBeenCalled();

    // The card the person sees: one batch, a section per client.
    const before = await loadChangesetView(admin, card.id);
    expect(before!.byClient).toBe(true);
    expect(before!.groups.map((g) => g.title)).toEqual(['WebPT Private Limited', 'Web-PT Services Private Limited', 'Routeware Private Limited']);

    // 3. Accept all: each row applies through the real action, for its own client.
    for (const [i, row] of card.draft.rows.entries()) {
      const outcome = await applyRow({ auth: admin, engagementId: null, conversationId: 'conv-m2', runId: 'run-m2', now: NOW, via: 'ask' }, { id: `${card.id}-r${i}`, status: 'proposed', ...row } as never);
      expect(outcome.patch.status).toBe('applied');
      rowStatus.set(`${card.id}-r${i}`, 'applied');
    }

    // 4. The clients exist, each led by Asha and managed by Ravi, with no welcome email.
    expect(created.map((c) => c.companyName)).toEqual(['WebPT Private Limited', 'Web-PT Services Private Limited', 'Routeware Private Limited']);
    expect(createProjectWithClient.mock.calls.every(([, input, opts]) => input.internIds?.[0] === 'u-lead' && input.managerId === 'u-mgr' && (opts as { origin: string }).origin === 'ask_card')).toBe(true);
    const after = await loadChangesetView(admin, card.id);
    expect(after!.rows.map((r) => r.link?.href)).toEqual(['/app/admin/projects/webpt-private-limited', '/app/admin/projects/web-pt-services-private-limited', '/app/admin/projects/routeware-private-limited']);

    // 5. The decision goes back to the model for every call on the card, and the run closes.
    const decided = describeDecision({ changeset: { status: 'applied' }, rows: card.draft.rows.map(() => ({ status: 'applied' })) });
    const closed = await runAgentTurns({ state: resumeWithDecision(ran.state, decided), tools, provider, model: 'agent', system, maxTurns: 8, plan: true });
    expect(closed.outcome).toEqual({ kind: 'done', text: `Created 3 clients: WebPT, Web-PT Services, Routeware. ${decided}` });
    expect(cards).toHaveLength(1);
  }, 30_000);
});

