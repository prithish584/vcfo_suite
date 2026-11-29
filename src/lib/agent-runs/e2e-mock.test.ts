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

vi.mock('@/db/repositories/engagements', () => ({
  listEngagements: async () => [KESTREL],
  getEngagementById: async (_ctx: unknown, id: string) => (id === KESTREL.id ? KESTREL : null),
  checklistStateFromRow: () => ({}),
}));
vi.mock('@/db/repositories/ask-changesets', () => ({
  createAskChangeset: async (_ctx: unknown, input: { draft: { rows: Array<Record<string, unknown>> } }) => {
    const id = uuid();
    cards.push({ id, draft: input.draft });
    return id;
  },
}));
vi.mock('@/db/repositories/ask-memories', () => ({ listMemoriesForPrompt: async () => [] }));
vi.mock('@/db/repositories/engagement-recipients', () => ({ resolveEngagementRecipients: async () => null }));
vi.mock('@/db/repositories/client-reminders', () => ({ resolveReminderTarget: vi.fn(), lastReminderWithinWindow: vi.fn() }));
vi.mock('@/db/repositories/tasks', () => ({ createTask: vi.fn(), updateTask: vi.fn() }));
vi.mock('@/db/repositories/document-requests', () => ({ createDocumentRequest: vi.fn() }));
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
    // The live start got only the client, the task and the login label: no password, captcha or OTP.
    expect(outside.liveStarts).toEqual([{ engagementId: KESTREL.id, taskId: 'spice-a', portalLoginLabel: 'kestrel-mca' }]);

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
