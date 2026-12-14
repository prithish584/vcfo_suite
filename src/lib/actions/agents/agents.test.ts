import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';
import type { AgentRunView } from '@/lib/agent-runs/contract';

vi.mock('server-only', () => ({}));

const loadEngagement = vi.fn();
vi.mock('../shared', async (orig) => ({ ...(await orig<typeof import('../shared')>()), loadEngagement: (...a: unknown[]) => loadEngagement(...a) }));

class GstAgentError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
vi.mock('@/db/repositories/gst-agent-scope', () => ({ GstAgentError }));
const gstn = vi.fn();
vi.mock('@/db/repositories/gstn-sessions', () => ({ getEngagementGstnSession: (...a: unknown[]) => gstn(...a) }));
const profile = vi.fn();
vi.mock('@/lib/api/assist-profile', () => ({ assistProfileFor: (...a: unknown[]) => profile(...a) }));

const controls = { start: vi.fn(), status: vi.fn(), pause: vi.fn(), resume: vi.fn(), cancel: vi.fn() };
vi.mock('@/lib/agent-runs/controls', () => ({ agentRunControls: controls }));
// The console-first try (GST_AGENTS_SOURCE) is off by default (null), so the built-in path runs.
vi.mock('@/lib/firm-agents/prefer', () => ({ tryConsoleAgent: async () => null }));
const getAgentRunView = vi.fn();
const listAgentRunViews = vi.fn();
vi.mock('@/lib/agent-runs/runs', () => ({ getAgentRunView: (...a: unknown[]) => getAgentRunView(...a), listAgentRunViews: (...a: unknown[]) => listAgentRunViews(...a) }));

const { actions } = await import('./index');
const { indexActions } = await import('../registry');
const { agentMayExecute, needsApproval } = await import('../types');
const { beforeStart, startKindOf } = await import('./before-start');
const { findSubAgent } = await import('@/lib/assist-agents/catalog');

const lead: AuthContext = { userId: 'lead-1', role: 'intern', name: 'Asha', email: 'a@x.test' } as AuthContext;
const NOW = new Date('2026-11-29T10:00:00.000Z');
const actx = (auth: AuthContext = lead, conversationId: string | null = 'conv-1') => ({ auth, engagementId: null, conversationId, runId: null, now: NOW, via: 'ask' as const });
const byName = (name: string) => actions.find((a) => a.name === name)!;
const ROW = '00000000-0000-4000-8000-0000000000aa';

function run(over: Partial<AgentRunView> = {}): AgentRunView {
  return {
    id: `gst:${ROW}`,
    kind: 'gst',
    table: 'gst_return_runs',
    rowId: ROW,
    route: 'api',
    status: 'waiting_person',
    rawStatus: 'consent_needed',
    label: 'Your turn: consent OTP',
    taskId: 'gstr-3b',
    agentName: 'GSTR-3B Agent',
    engagementId: 'eng-k',
    companyName: 'Kestrel Foods',
    gate: 'OTP',
    progress: { done: 0, total: 0, text: 'Oct 2026' },
    startedAt: NOW.toISOString(),
    endedAt: null,
    startedBy: 'Asha',
    result: null,
    error: null,
    href: null,
    controls: ['status', 'cancel'],
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  loadEngagement.mockResolvedValue({ row: { id: 'eng-k' }, state: {}, companyName: 'Kestrel Foods' });
  gstn.mockResolvedValue({ gstin: '29AAKCK1234F1Z5', session: null, companyName: 'Kestrel Foods' });
});

describe('the agents action area', () => {
  it('registers six actions under agents., each a staff action the agent may run', () => {
    const index = indexActions([['agents', actions]]);
    expect([...index.keys()]).toEqual(['agents.list', 'agents.status', 'agents.start', 'agents.pause', 'agents.resume', 'agents.cancel']);
    for (const a of actions) {
      expect(a.roles).not.toContain('client');
      expect(a.roles).toEqual(expect.arrayContaining(['super_admin', 'admin', 'manager', 'intern']));
      expect(agentMayExecute(a.tier)).toBe(true);
    }
  });

  it('reads at T0, pauses at T1, and puts start and cancel on a card a person accepts', () => {
    const tiers = Object.fromEntries(actions.map((a) => [a.name, a.tier]));
    expect(tiers).toEqual({ 'agents.list': 'T0', 'agents.status': 'T0', 'agents.pause': 'T1', 'agents.resume': 'T1', 'agents.start': 'T2', 'agents.cancel': 'T2' });
    expect(needsApproval(byName('agents.start').tier)).toBe(true);
    expect(needsApproval(byName('agents.cancel').tier)).toBe(true);
  });

  it('refuses a run id that is not one', () => {
    expect(byName('agents.cancel').input.safeParse({ runId: 'gst:1' }).success).toBe(false);
    expect(byName('agents.cancel').input.safeParse({ runId: `gst:${ROW}` }).success).toBe(true);
  });
});

describe('agents.start', () => {
  it('starts each task the way its card does', () => {
    expect(startKindOf(findSubAgent('spice-a')!)).toBe('session');
    expect(startKindOf(findSubAgent('gstr-3b')!)).toBe('gst');
    expect(startKindOf(findSubAgent('inc-20a')!)).toBe('ask');
  });

  it('shows a GST return’s Before I fill on the card and starts it through the controls on execute', async () => {
    const start = byName('agents.start');
    const input = { engagementId: 'eng-k', taskId: 'gstr-3b' };
    const draft = await start.preview(actx(), input);
    expect(draft).toMatchObject({ tier: 'T2', title: 'Start GSTR-3B Agent for Kestrel Foods', engagementId: 'eng-k' });
    expect(draft!.rows[0]).toMatchObject({ action: 'agents.start', target: { engagementId: 'eng-k', taskId: 'gstr-3b', period: '102026' }, displayNew: 'GSTR-3B Oct 2026 · 3 of 3 ready' });
    expect(draft!.rows[0]!.heldReason).toBeUndefined();
    expect(controls.start).not.toHaveBeenCalled();

    controls.start.mockResolvedValue({ ok: true, control: 'start', run: run(), note: 'You give every OTP.' });
    expect(await start.execute(actx(), { ...input, period: '102026' })).toMatchObject({ ok: true, summary: 'Started GSTR-3B Agent for Kestrel Foods. You give every OTP.' });
    expect(controls.start).toHaveBeenCalledWith(lead, { kind: 'gst', engagementId: 'eng-k', form: 'gstr3b', period: '102026' });
  });

  it('holds the card while a required item is missing, and never starts', async () => {
    gstn.mockResolvedValue({ gstin: null, session: null, companyName: 'Kestrel Foods' });
    const start = byName('agents.start');
    const draft = await start.preview(actx(), { engagementId: 'eng-k', taskId: 'gstr-3b' });
    expect(draft!.rows[0]!.heldReason).toBe('GSTIN is missing: Record it on the GST registration first.');
    expect(await start.execute(actx(), { engagementId: 'eng-k', taskId: 'gstr-3b' })).toEqual({ ok: false, error: 'GSTIN is missing: Record it on the GST registration first.' });
    expect(controls.start).not.toHaveBeenCalled();
  });

  it('a lead outside the client’s scope gets an unavailable card and no start', async () => {
    loadEngagement.mockResolvedValue(null);
    const start = byName('agents.start');
    const draft = await start.preview(actx(), { engagementId: 'eng-other', taskId: 'gstr-3b' });
    expect(draft!.rows[0]!.heldReason).toBe('This project is not available.');
    expect(gstn).not.toHaveBeenCalled();
    expect((await start.execute(actx(), { engagementId: 'eng-other', taskId: 'gstr-3b' })).ok).toBe(false);
    expect(controls.start).not.toHaveBeenCalled();
  });

  it('passes the start path’s own refusal through word for word', async () => {
    controls.start.mockResolvedValue({ ok: false, control: 'start', code: 'unavailable', reason: 'The GSTZen route is switched off for you in Settings > Agents.', status: 503 });
    expect(await byName('agents.start').execute(actx(), { engagementId: 'eng-k', taskId: 'gstr-3b' })).toEqual({ ok: false, error: 'The GSTZen route is switched off for you in Settings > Agents.' });
  });

  it('a live session needs the portal login named (G14), and leaves portal-only fields to the person (G16)', async () => {
    profile.mockResolvedValue({
      ok: true,
      inputs: {},
      result: { profile: { company: { proposedName1: 'Kestrel Foods' } }, missing: [{ key: 'company.nicCode', label: 'NIC code', reason: null }, { key: 'company.portalOnly', label: 'Portal field', reason: 'Typed on the portal' }] },
    });
    const start = byName('agents.start');
    const held = await start.preview(actx(), { engagementId: 'eng-k', taskId: 'spice-a' });
    expect(held!.rows[0]!.checks.filter((c) => !c.ok).map((c) => c.rule)).toEqual(['before_fill', 'login']);

    profile.mockResolvedValue({ ok: true, inputs: {}, result: { profile: { company: { proposedName1: 'Kestrel Foods' } }, missing: [{ key: 'company.portalOnly', label: 'Portal field', reason: 'Typed on the portal' }] } });
    controls.start.mockResolvedValue({ ok: true, control: 'start', run: run({ kind: 'session' }), note: 'The portal is opening.' });
    const out = await start.execute(actx(), { engagementId: 'eng-k', taskId: 'spice-a', portalLoginLabel: 'kestrel-mca' });
    expect(out.ok).toBe(true);
    // Run without a card (no approval in the input): nothing is approved, every page waits for a confirm (LB-05).
    expect(controls.start).toHaveBeenCalledWith(lead, { kind: 'session', engagementId: 'eng-k', taskId: 'spice-a', portalLoginLabel: 'kestrel-mca', approved: [], typeOnPortal: ['company.portalOnly'] });
  });

  it('puts the G13 approval table on the card and starts with it (LB-05)', async () => {
    const values = { company: { proposedNames: ['Kestrel Foods Private Limited'], type: 'New Company (Others)', class: 'Private' } };
    profile.mockResolvedValue({ ok: true, inputs: {}, result: { profile: values, missing: [] } });
    const start = byName('agents.start');
    const draft = await start.preview(actx(), { engagementId: 'eng-k', taskId: 'spice-a', portalLoginLabel: 'kestrel-mca' });
    const target = draft!.rows[0]!.target as { approved: Array<{ key: string; valueSha256: string }> };
    const { createHash } = await import('node:crypto');
    expect(target.approved).toContainEqual({ key: 'company.class', valueSha256: createHash('sha256').update('Private').digest('hex') });
    // A hash the model makes up in its own input is replaced by the card's own table.
    const forged = await start.preview(actx(), { engagementId: 'eng-k', taskId: 'spice-a', portalLoginLabel: 'kestrel-mca', approved: [{ key: 'company.class', valueSha256: 'f'.repeat(64) }] });
    expect((forged!.rows[0]!.target as typeof target).approved).toEqual(target.approved);

    controls.start.mockResolvedValue({ ok: true, control: 'start', run: run({ kind: 'session' }), note: 'The portal is opening.' });
    await start.execute(actx(), start.input.parse(target));
    expect(controls.start).toHaveBeenCalledWith(lead, expect.objectContaining({ kind: 'session', approved: target.approved }));
  });

  it('a task with no recipe starts the chat’s agent run with that task as its specialist', async () => {
    controls.start.mockResolvedValue({ ok: true, control: 'start', run: run({ kind: 'ask' }), note: 'I am working on this.' });
    const start = byName('agents.start');
    await start.execute(actx(), { engagementId: 'eng-k', taskId: 'inc-20a' });
    expect(controls.start).toHaveBeenCalledWith(lead, { kind: 'ask', conversationId: 'conv-1', message: 'Prepare INC-20A for Kestrel Foods.', engagementId: 'eng-k', agentId: 'inc-20a' });
    expect(await start.execute(actx(lead, null), { engagementId: 'eng-k', taskId: 'inc-20a' })).toMatchObject({ ok: false });
  });
});

describe('agents.cancel, pause, resume and status', () => {
  it('puts a stop on a card and refuses one for a run that has ended', async () => {
    const cancel = byName('agents.cancel');
    getAgentRunView.mockResolvedValue(run());
    const draft = await cancel.preview(actx(), { runId: `gst:${ROW}` });
    expect(draft).toMatchObject({ tier: 'T2', title: 'Stop GSTR-3B Agent for Kestrel Foods', engagementId: 'eng-k', rows: [{ action: 'agents.cancel', displayOld: 'Your turn: consent OTP', displayNew: 'Stopped' }] });
    expect(draft!.rows[0]!.heldReason).toBeUndefined();

    getAgentRunView.mockResolvedValue(run({ status: 'done', label: 'Filed', controls: ['status'] }));
    expect((await cancel.recheck!(actx(), { runId: `gst:${ROW}` }, {})).heldReason).toBe('This run has already ended (done).');
    getAgentRunView.mockResolvedValue(null);
    expect((await cancel.recheck!(actx(), { runId: `gst:${ROW}` }, {})).heldReason).toBe('That run is not in your list.');
  });

  it('runs each control through the one set of controls and passes refusals through', async () => {
    controls.cancel.mockResolvedValue({ ok: true, control: 'cancel', run: run({ status: 'cancelled', label: 'Cancelled' }) });
    expect(await byName('agents.cancel').execute(actx(), { runId: `gst:${ROW}` })).toMatchObject({ ok: true, summary: 'Stopped GSTR-3B Agent for Kestrel Foods.' });
    controls.pause.mockResolvedValue({ ok: false, control: 'pause', code: 'unsupported', reason: 'A GST return moves one step at a time.', status: 409 });
    expect(await byName('agents.pause').execute(actx(), { runId: `gst:${ROW}` })).toEqual({ ok: false, error: 'A GST return moves one step at a time.' });
    controls.resume.mockResolvedValue({ ok: false, control: 'resume', code: 'forbidden', reason: 'Only the person who started this session, or an admin or manager, can do that.', status: 403 });
    expect(await byName('agents.resume').execute(actx(), { runId: `session:${ROW}` })).toMatchObject({ ok: false, error: expect.stringMatching(/^Only the person/) });
    controls.status.mockResolvedValue({ ok: true, control: 'status', run: run() });
    expect(await byName('agents.status').execute(actx(), { runId: `gst:${ROW}` })).toMatchObject({ ok: true, summary: 'GSTR-3B Agent for Kestrel Foods: your turn: consent OTP.' });
    expect(controls.pause).toHaveBeenCalledWith(lead, `gst:${ROW}`);
  });

  it('lists the open runs in scope', async () => {
    listAgentRunViews.mockResolvedValue([run()]);
    expect(await byName('agents.list').execute(actx(), {})).toMatchObject({ ok: true, summary: '1 open run: GSTR-3B Agent for Kestrel Foods: your turn: consent OTP.' });
    expect(listAgentRunViews).toHaveBeenCalledWith(lead, { state: 'open', period: 'all', agent: null, search: '' }, NOW);
  });
});

describe('beforeStart', () => {
  it('reads an out-of-scope GST client as unavailable', async () => {
    gstn.mockRejectedValue(new GstAgentError('Engagement not found.', 404));
    expect(await beforeStart(lead, { engagementId: 'x', taskId: 'gstr-3b', companyName: 'X', today: '2026-11-29' })).toEqual({ ok: false, reason: 'This client is not available to you.' });
  });

  it('lists the GSTIN, the period and the consent, and an active session as ready', async () => {
    gstn.mockResolvedValue({ gstin: '29AAKCK1234F1Z5', session: { status: 'active', expiresAt: '2026-12-10T00:00:00.000Z' }, companyName: 'K' });
    const out = await beforeStart(lead, { engagementId: 'eng-k', taskId: 'gstr-1', period: '092026', companyName: 'K', today: '2026-11-29' });
    expect(out.ok && out.before.items.map((i) => [i.key, i.status])).toEqual([
      ['gstin', 'ready'],
      ['period', 'ready'],
      ['gstn-session', 'ready'],
    ]);
    expect(out.ok && out.before.period).toBe('092026');
  });
});
