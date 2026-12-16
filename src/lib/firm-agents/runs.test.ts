import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthContext } from '@/auth/guards';
import type { RuntimeSecret } from '@/lib/secrets/runtime-secret';
import { readFirmAgentConfig } from './config';

/**
 * Run on portal, end to end against a fake Claude console and faked repositories. Nothing reaches
 * the network, the real portal or the CEO's console. What this checks: nothing is called without a
 * key; a run starts with the right agent, place, tags and packet and leaves an audit row; a session
 * VCFO Suite did not start reads as not found; a person's step is never allowed; the result saves
 * through the same checks as the built-in GST agent.
 */

const ENG = '11111111-1111-4111-8111-111111111111';
const ctx = { userId: 'u-lead', role: 'intern', email: 'lead@sbc.test', name: 'Lead' } as unknown as AuthContext;

const assertEngagementAccess = vi.fn();
const getAgentSettings = vi.fn();
const listAuditEvents = vi.fn();
const recordAuditEvent = vi.fn();
const getSubjectInputs = vi.fn();
const gstAssistPayload = vi.fn();
const saveGstResult = vi.fn();

vi.mock('@/db/repositories/engagements', () => ({ assertEngagementAccess: (...a: unknown[]) => assertEngagementAccess(...a) }));
vi.mock('@/db/repositories/agent-settings', () => ({ getAgentSettings: (...a: unknown[]) => getAgentSettings(...a) }));
vi.mock('@/db/repositories/audit-events', () => ({
  listAuditEvents: (...a: unknown[]) => listAuditEvents(...a),
  recordAuditEvent: (...a: unknown[]) => recordAuditEvent(...a),
}));
vi.mock('@/db/repositories/compliance-inputs', () => ({ getSubjectInputs: (...a: unknown[]) => getSubjectInputs(...a) }));
vi.mock('@/lib/registrations/gst-assist', () => ({
  gstAssistPayload: (...a: unknown[]) => gstAssistPayload(...a),
  saveGstResult: (...a: unknown[]) => saveGstResult(...a),
}));
vi.mock('@/lib/secrets/app-secrets', () => ({ claudeAgentsApiKey: {} }));
const isRegistrationScopedOff = vi.fn(async (..._a: unknown[]) => false);
vi.mock('@/db/repositories/client-scope', () => ({ isRegistrationScopedOff: (...a: unknown[]) => isRegistrationScopedOff(...a) }));
vi.mock('@/lib/projects/legacy-engagement-ids', () => ({ appEngagementId: (id: string) => id }));

const { setFirmAgentsForTests } = await import('./client');
const { actOnFirmAgentRun, firmAgentStatus, readFirmAgentRun, startFirmAgentRun, STARTED_ACTION } = await import('./runs');

const secret: RuntimeSecret = {
  envVar: 'CLAUDE_AGENTS_API_KEY',
  secretIdVar: 'CLAUDE_AGENTS_API_KEY_SECRET_ID',
  get: async () => 'sk-test',
  invalidate: () => undefined,
  source: () => 'env',
  configured: () => true,
};

async function* iter<T>(items: T[]): AsyncGenerator<T> {
  for (const i of items) yield i;
}

function fakeConsole(opts: { events?: unknown[]; metadata?: Record<string, string> } = {}) {
  const sent: unknown[] = [];
  const created: unknown[] = [];
  const client = {
    beta: {
      agents: { list: vi.fn(() => iter([{ id: 'agent_other', name: 'SBC MCA M01' }, { id: 'agent_g01', name: 'SBC GST G01 Registration' }, { id: 'agent_g05', name: 'SBC GST G05 GSTR-3B' }])) },
      environments: { list: vi.fn(() => iter([{ id: 'env_1', name: 'Live browser' }])) },
      vaults: { list: vi.fn(() => iter([{ id: 'vlt_1' }, { id: 'vlt_2' }])) },
      sessions: {
        create: vi.fn(async (p: unknown) => {
          created.push(p);
          return { id: 'sesn_1' };
        }),
        retrieve: vi.fn(async () => ({ id: 'sesn_1', metadata: opts.metadata ?? { source: 'vcfo-suite', engagement: ENG, subject: 'registration:reg-4', user: 'u-lead' } })),
        events: {
          list: vi.fn(() => iter([...(opts.events ?? [])].reverse())),
          send: vi.fn(async (_id: string, p: unknown) => {
            sent.push(p);
            return { data: [] };
          }),
        },
      },
    },
  };
  return { client, sent, created };
}

function useConsole(c: ReturnType<typeof fakeConsole>, env: Record<string, string> = { CLAUDE_AGENTS_API_KEY: 'sk-test' }) {
  const factory = vi.fn(() => c.client as never);
  setFirmAgentsForTests({ factory, config: readFirmAgentConfig(env), secret });
  return factory;
}

const userMessage = { type: 'user.message', id: 'm1', content: [{ type: 'text', text: 'packet' }] };
const idle = (stop: string) => ({ type: 'session.status_idle', id: `i-${stop}`, stop_reason: { type: stop } });

beforeEach(() => {
  vi.clearAllMocks();
  setFirmAgentsForTests(null);
  assertEngagementAccess.mockResolvedValue({ ok: true, dbId: ENG, row: { companyName: 'Orbit Labs Private Limited' } });
  getAgentSettings.mockResolvedValue({ killSwitch: false });
  listAuditEvents.mockResolvedValue([]);
  recordAuditEvent.mockResolvedValue(undefined);
  gstAssistPayload.mockResolvedValue({
    ok: true,
    payload: {
      companyName: 'Orbit Labs Private Limited',
      profile: { partA: { pan: 'AAACO1234F' } },
      fields: {},
      documents: [{ key: 'pan', label: 'PAN card', fileName: 'pan.pdf', portalLimitKb: 1024, url: 'https://s3.example/signed?x=1' }],
      missing: [{ key: 'bank', label: 'Bank account number', kind: 'value', where: 'Banking step', required: true }],
      notes: [],
    },
  });
});

describe('without the API key', () => {
  it('the card says so and nothing calls the console', async () => {
    const c = fakeConsole();
    const factory = useConsole(c, {});
    const status = await firmAgentStatus(ctx, ENG, { kind: 'registration', stepId: 'reg-4' });
    expect(status).toMatchObject({ ok: true, value: { configured: false, agentCode: 'G01', missingSettings: ['CLAUDE_AGENTS_API_KEY'] } });
    expect(status.ok && status.value.note).toMatch(/API key not set/);
    const started = await startFirmAgentRun(ctx, ENG, { kind: 'registration', stepId: 'reg-4' });
    expect(started).toMatchObject({ ok: false, status: 503, error: 'not_configured' });
    expect(factory).not.toHaveBeenCalled();
    expect(gstAssistPayload).not.toHaveBeenCalled();
  });
});

describe('starting a run', () => {
  it('refuses a registration turned off on the Scope tab and starts nothing', async () => {
    const c = fakeConsole();
    useConsole(c);
    isRegistrationScopedOff.mockResolvedValueOnce(true);
    const out = await startFirmAgentRun(ctx, ENG, { kind: 'registration', stepId: 'reg-4' });
    expect(out).toMatchObject({ ok: false, status: 409, error: 'scope_off' });
    expect(c.created).toHaveLength(0);
  });

  it('starts G01 with the place, the tags and the packet, and leaves an audit row', async () => {
    const c = fakeConsole();
    useConsole(c);
    const out = await startFirmAgentRun(ctx, ENG, { kind: 'registration', stepId: 'reg-4' });
    expect(out).toEqual({ ok: true, value: { sessionId: 'sesn_1' } });
    expect(c.created[0]).toMatchObject({
      agent: 'agent_g01',
      environment_id: 'env_1',
      vault_ids: ['vlt_1', 'vlt_2'],
      metadata: { source: 'vcfo-suite', engagement: ENG, subject: 'registration:reg-4', user: 'u-lead' },
    });
    const text = (c.sent[0] as { events: Array<{ content: Array<{ text: string }> }> }).events[0]!.content[0]!.text;
    expect(text).toContain('AAACO1234F');
    expect(text).toContain('PAN card');
    expect(text).not.toContain('s3.example');
    expect(recordAuditEvent).toHaveBeenCalledWith(ctx, expect.objectContaining({ action: STARTED_ACTION, metadata: { sessionId: 'sesn_1', agentCode: 'G01', subjectKey: 'registration:reg-4' } }));
  });

  it('uses the agent id the settings pin', async () => {
    const c = fakeConsole();
    useConsole(c, { CLAUDE_AGENTS_API_KEY: 'sk-test', CLAUDE_AGENTS_AGENT_IDS: 'G01=agent_pinned', CLAUDE_AGENTS_ENVIRONMENT_ID: 'env_9', CLAUDE_AGENTS_VAULT_IDS: 'vlt_9' });
    await startFirmAgentRun(ctx, ENG, { kind: 'registration', stepId: 'reg-4' });
    expect(c.created[0]).toMatchObject({ agent: 'agent_pinned', environment_id: 'env_9', vault_ids: ['vlt_9'] });
    expect(c.client.beta.agents.list).not.toHaveBeenCalled();
  });

  it('refuses a card with no Firm OS agent, a stopped app and a client out of scope', async () => {
    useConsole(fakeConsole());
    expect(await startFirmAgentRun(ctx, ENG, { kind: 'registration', stepId: 'reg-1' })).toMatchObject({ ok: false, status: 400 });
    getAgentSettings.mockResolvedValueOnce({ killSwitch: true });
    expect(await startFirmAgentRun(ctx, ENG, { kind: 'registration', stepId: 'reg-4' })).toMatchObject({ ok: false, status: 423 });
    assertEngagementAccess.mockResolvedValueOnce({ ok: false, dbId: ENG, forbidden: true });
    expect(await startFirmAgentRun(ctx, ENG, { kind: 'registration', stepId: 'reg-4' })).toMatchObject({ ok: false, status: 403 });
  });

  it('says so when the console has no agent for the code', async () => {
    const c = fakeConsole();
    c.client.beta.agents.list.mockImplementation(() => iter([{ id: 'a', name: 'Something else' }]));
    useConsole(c);
    expect(await startFirmAgentRun(ctx, ENG, { kind: 'obligation', obligationId: 'gst-gstr-1', instanceId: 'inst-1' })).toMatchObject({ ok: false, status: 424, error: 'no_agent' });
  });

  it('builds an obligation packet from the card inputs', async () => {
    getSubjectInputs.mockResolvedValue({
      client: [{ key: 'gstin', label: 'GSTIN', value: '29AAACO1234F1Z5' }],
      sbc: [{ key: 'turnover', label: 'Turnover', value: null }],
      docs: [{ label: 'Sales register', status: 'Accepted', files: [{ name: 'sales.xlsx' }] }],
      needs: [],
    });
    const c = fakeConsole();
    useConsole(c);
    await startFirmAgentRun(ctx, ENG, { kind: 'obligation', obligationId: 'gst-gstr-3b', instanceId: 'inst-1' });
    expect(c.created[0]).toMatchObject({ agent: 'agent_g05', metadata: { subject: 'obligation:inst-1' } });
    const text = JSON.stringify(c.sent[0]);
    expect(text).toContain('29AAACO1234F1Z5');
    expect(text).toContain('Turnover');
    expect(text).toContain('Sales register');
  });
});

describe('a run in progress', () => {
  it('finds the latest run for the card from the audit rows', async () => {
    useConsole(fakeConsole());
    listAuditEvents.mockResolvedValue([
      { metadata: { subjectKey: 'obligation:x', sessionId: 'sesn_x' } },
      { metadata: { subjectKey: 'registration:reg-4', sessionId: 'sesn_1' } },
    ]);
    const status = await firmAgentStatus(ctx, ENG, { kind: 'registration', stepId: 'reg-4' });
    expect(status.ok && status.value.latestSessionId).toBe('sesn_1');
  });

  it('reads a session VCFO Suite did not start as not found', async () => {
    useConsole(fakeConsole({ metadata: { source: 'firm-os' } }));
    expect(await readFirmAgentRun(ctx, 'sesn_1')).toMatchObject({ ok: false, status: 404 });
  });

  it("shows the person's turn when the agent hands over", async () => {
    useConsole(fakeConsole({ events: [userMessage, { type: 'agent.message', id: 'a', content: [{ type: 'text', text: 'Page 1 filled. Your turn: type the captcha.' }] }, idle('end_turn')] }));
    const out = await readFirmAgentRun(ctx, 'sesn_1');
    expect(out).toMatchObject({ ok: true, value: { state: 'completed', yourTurn: { gate: 'captcha' }, label: 'Your turn: type the captcha' } });
  });

  it('never sends allow for a submit, even when the person presses it', async () => {
    const submit = { type: 'agent.mcp_tool_use', id: 'tu_submit', name: 'click', mcp_server_name: 'live-browser', input: { text: 'Submit with EVC' }, evaluated_permission: 'ask' };
    const c = fakeConsole({ events: [userMessage, submit, idle('requires_action')] });
    useConsole(c);
    const view = await readFirmAgentRun(ctx, 'sesn_1');
    expect(view.ok && view.value.pending[0]).toMatchObject({ id: 'tu_submit', gate: 'submit', mayAllow: false });
    expect(await actOnFirmAgentRun(ctx, 'sesn_1', { action: 'allow', callId: 'tu_submit' })).toMatchObject({ ok: false, status: 403, error: 'person_step' });
    expect(c.client.beta.sessions.events.send).not.toHaveBeenCalled();
    await actOnFirmAgentRun(ctx, 'sesn_1', { action: 'deny', callId: 'tu_submit' });
    expect(c.sent[0]).toMatchObject({ events: [{ type: 'user.tool_confirmation', tool_use_id: 'tu_submit', result: 'deny' }] });
  });

  it('allows an ordinary step the agent asked about', async () => {
    const fill = { type: 'agent.mcp_tool_use', id: 'tu_fill', name: 'type', mcp_server_name: 'live-browser', input: { field: 'trade_name' }, evaluated_permission: 'ask' };
    const c = fakeConsole({ events: [userMessage, fill, idle('requires_action')] });
    useConsole(c);
    expect(await actOnFirmAgentRun(ctx, 'sesn_1', { action: 'allow', callId: 'tu_fill' })).toEqual({ ok: true, value: { done: 'allow' } });
    expect(c.sent[0]).toMatchObject({ events: [{ type: 'user.tool_confirmation', tool_use_id: 'tu_fill', result: 'allow' }] });
  });

  it('carries on after the person did their step, and stops on request', async () => {
    const c = fakeConsole();
    useConsole(c);
    await actOnFirmAgentRun(ctx, 'sesn_1', { action: 'carry_on', note: 'captcha typed' });
    expect(JSON.stringify(c.sent[0])).toMatch(/Carry on.*captcha typed/);
    await actOnFirmAgentRun(ctx, 'sesn_1', { action: 'stop' });
    expect(c.sent[1]).toEqual({ events: [{ type: 'user.interrupt' }] });
  });
});

describe('the result', () => {
  it('saves a REG-01 result through the same checks as the built-in GST agent', async () => {
    const reply = 'Submitted by the person.\n```json\n{"form":"gst-reg-01","arn":"AA2912260012345","arnDate":"2026-12-13"}\n```';
    useConsole(fakeConsole({ events: [userMessage, { type: 'agent.message', id: 'a', content: [{ type: 'text', text: reply }] }, idle('end_turn')] }));
    saveGstResult.mockResolvedValue({ ok: true, status: 200, changed: ['arn'], tracker: {} });
    expect(await actOnFirmAgentRun(ctx, 'sesn_1', { action: 'save' })).toEqual({ ok: true, value: { done: 'save', changed: ['arn'] } });
    expect(saveGstResult).toHaveBeenCalledWith(ctx, ENG, { form: 'gst-reg-01', arn: 'AA2912260012345', arnDate: '2026-12-13' });
  });

  it("passes on the tracker's own refusal", async () => {
    const reply = '```json\n{"form":"gst-reg-01","arn":"AA2912260012345"}\n```';
    useConsole(fakeConsole({ events: [userMessage, { type: 'agent.message', id: 'a', content: [{ type: 'text', text: reply }] }, idle('end_turn')] }));
    saveGstResult.mockResolvedValue({ ok: false, status: 403, error: 'tracker_lead_only' });
    expect(await actOnFirmAgentRun(ctx, 'sesn_1', { action: 'save' })).toMatchObject({ ok: false, status: 403, error: 'tracker_lead_only' });
  });

  it('records a return result as an audit row', async () => {
    const reply = '```json\n{"arn":"AA291226001234Z","challan":"26122900012345","status":"Filed"}\n```';
    useConsole(
      fakeConsole({
        metadata: { source: 'vcfo-suite', engagement: ENG, subject: 'obligation:inst-1' },
        events: [userMessage, { type: 'agent.message', id: 'a', content: [{ type: 'text', text: reply }] }, idle('end_turn')],
      }),
    );
    expect(await actOnFirmAgentRun(ctx, 'sesn_1', { action: 'save' })).toEqual({ ok: true, value: { done: 'save' } });
    expect(recordAuditEvent).toHaveBeenCalledWith(ctx, expect.objectContaining({ action: 'firm_agent.result', metadata: expect.objectContaining({ arn: 'AA291226001234Z', challan: '26122900012345' }) }));
    expect(saveGstResult).not.toHaveBeenCalled();
  });

  it('refuses to save when there is no result yet', async () => {
    useConsole(fakeConsole({ events: [userMessage, { type: 'session.status_running', id: 'r' }] }));
    expect(await actOnFirmAgentRun(ctx, 'sesn_1', { action: 'save' })).toMatchObject({ ok: false, status: 409, error: 'no_result' });
  });
});
