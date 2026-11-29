import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthContext } from '@/auth/guards';

/**
 * Reading runs through the four tables' own repositories (Phase 4, A2). The repositories are faked
 * here; their own scope rules have their own tests. What this checks is that every read goes
 * through them with the person's AuthContext, that a run out of scope reads as not found, that a
 * refused role is refused before any read, and that a chat run is only ever its owner's.
 */

const ROW = '22222222-2222-4222-8222-222222222222';

const getLiveSession = vi.fn();
const getAssistAgentRun = vi.fn();
const getGstReturnRun = vi.fn();
const toRunView = vi.fn();
const getOwnAskRun = vi.fn();
const listAgentRunsOverview = vi.fn();

class LiveBrowserAccessError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
class AssistAgentAccessError extends LiveBrowserAccessError {}
class GstAgentError extends LiveBrowserAccessError {}
class AskForbiddenError extends Error {}
class AgentRunsOverviewForbiddenError extends Error {}

vi.mock('server-only', () => ({}));
vi.mock('@/db/repositories/live-browser-sessions', () => ({ getLiveSession: (...a: unknown[]) => getLiveSession(...a), LiveBrowserAccessError }));
vi.mock('@/db/repositories/assist-agent-runs', () => ({ getAgentRun: (...a: unknown[]) => getAssistAgentRun(...a), AssistAgentAccessError }));
vi.mock('@/db/repositories/gst-agent-scope', () => ({ GstAgentError }));
vi.mock('@/db/repositories/gst-returns', () => ({ getGstReturnRun: (...a: unknown[]) => getGstReturnRun(...a), toRunView: (...a: unknown[]) => toRunView(...a) }));
vi.mock('@/db/repositories/ask-runs', () => ({ getOwnAskRun: (...a: unknown[]) => getOwnAskRun(...a) }));
vi.mock('@/db/repositories/agent-runs-overview', () => ({ listAgentRunsOverview: (...a: unknown[]) => listAgentRunsOverview(...a), AgentRunsOverviewForbiddenError }));
vi.mock('@/lib/ask/access', () => ({ AskForbiddenError }));

const runs = await import('./runs');

function ctx(role: AuthContext['role'], userId = `user-${role}`): AuthContext {
  return { userId, email: `${role}@vcfo.local`, name: role, role, ...(role === 'intern' ? { internId: 'lead-1' } : {}) };
}

const session = (over: Record<string, unknown> = {}) => ({
  id: ROW,
  engagementId: '11111111-1111-1111-1111-111111111101',
  companyName: 'Kestrel Robotics',
  taskId: 'spice-a',
  runId: null,
  startedBy: 'user-intern',
  startedByName: 'Divya',
  portalHost: 'mock',
  portalLoginLabel: 'divya',
  status: 'your_turn',
  open: true,
  gate: 'CAPTCHA',
  progressText: 'Page 1 of 9',
  fieldsTotal: 40,
  fieldsDone: 3,
  node: null,
  egressIp: null,
  viewers: [],
  createdAt: '2026-11-29T09:00:00.000Z',
  readyAt: null,
  lastActivityAt: '2026-11-29T09:05:00.000Z',
  endedAt: null,
  endReason: null,
  ...over,
});

const askRow = (over: Record<string, unknown> = {}) => ({
  id: ROW,
  profileId: 'user-manager',
  kind: 'agent',
  status: 'waiting_approval',
  goal: 'Draft the reminders',
  turns: 2,
  error: null,
  engagementId: null,
  state: { progress: { done: 2, total: 12, label: 'Waiting for you to decide the card' } },
  createdAt: new Date('2026-11-29T09:00:00Z'),
  finishedAt: null,
  updatedAt: new Date('2026-11-29T09:01:00Z'),
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('one run by id', () => {
  it('a malformed id reads as not found with no read at all', async () => {
    expect(await runs.getAgentRunView(ctx('admin'), 'session:nope')).toBeNull();
    expect(await runs.getAgentRunView(ctx('admin'), `robot:${ROW}`)).toBeNull();
    expect(getLiveSession).not.toHaveBeenCalled();
  });

  it('the session owner reads it through the session repository, with their own context', async () => {
    getLiveSession.mockResolvedValue(session());
    const me = ctx('intern');
    const view = await runs.getAgentRunView(me, `session:${ROW}`);
    expect(getLiveSession).toHaveBeenCalledWith(me, ROW);
    expect(view).toMatchObject({ id: `session:${ROW}`, kind: 'session', table: 'live_browser_sessions', status: 'waiting_person', rawStatus: 'your_turn', label: 'Your turn: captcha', engagementId: 'e1' });
    expect(view!.controls).toEqual(['status', 'pause', 'cancel']);
  });

  it('a firm admin reads a run the repository lets them reach', async () => {
    getGstReturnRun.mockResolvedValue({ id: ROW });
    toRunView.mockResolvedValue({
      id: ROW,
      engagementId: 'e1',
      gstin: '29ABCDE1234F1Z5',
      form: 'gstr3b',
      period: '102026',
      periodLabel: 'October 2026',
      status: 'saved',
      summary: null,
      checks: {},
      flow: { signatoryPanMasked: null },
      arn: null,
      filedAt: null,
      error: null,
      createdAt: '2026-11-29T09:00:00.000Z',
      updatedAt: '2026-11-29T09:00:00.000Z',
    });
    const view = await runs.getAgentRunView(ctx('super_admin'), `gst:${ROW}`);
    expect(view).toMatchObject({ kind: 'gst', status: 'waiting_person', label: 'Your turn: certifier checks', result: 'Draft saved', gate: 'CHECKS' });
    expect(view!.controls).toEqual(['status', 'cancel']);
  });

  it('a run out of scope reads as not found, like one that does not exist', async () => {
    getLiveSession.mockResolvedValue(null);
    expect(await runs.getAgentRunView(ctx('manager'), `session:${ROW}`)).toBeNull();
    getGstReturnRun.mockRejectedValue(new GstAgentError('Return run not found.', 404));
    expect(await runs.getAgentRunView(ctx('intern'), `gst:${ROW}`)).toBeNull();
    getAssistAgentRun.mockResolvedValue(null);
    expect(await runs.getAgentRunView(ctx('intern'), `extension:${ROW}`)).toBeNull();
  });

  it.each(['client', 'developer', 'partner'] as const)('%s is refused before any card-agent read', async (role) => {
    for (const kind of ['session', 'extension', 'gst'] as const) {
      await expect(runs.getAgentRunView(ctx(role), `${kind}:${ROW}`)).rejects.toBeInstanceOf(runs.AgentRunForbiddenError);
    }
    expect(getLiveSession).not.toHaveBeenCalled();
    expect(getAssistAgentRun).not.toHaveBeenCalled();
    expect(getGstReturnRun).not.toHaveBeenCalled();
  });

  it('a repository refusal becomes the contract refusal', async () => {
    getAssistAgentRun.mockRejectedValue(new AssistAgentAccessError('forbidden', 403));
    await expect(runs.getAgentRunView(ctx('manager'), `extension:${ROW}`)).rejects.toBeInstanceOf(runs.AgentRunForbiddenError);
  });
});

describe('chat runs are their owner’s only', () => {
  it('the owner reads their own agent run', async () => {
    getOwnAskRun.mockResolvedValue(askRow());
    const me = ctx('manager');
    const view = await runs.getAgentRunView(me, `ask:${ROW}`);
    expect(getOwnAskRun).toHaveBeenCalledWith(me, ROW);
    expect(view).toMatchObject({ kind: 'ask', table: 'ask_runs', route: 'chat', status: 'waiting_person', gate: 'CARD', label: 'Your turn: decide the card', engagementId: null, startedBy: 'manager' });
    expect(view!.controls).toEqual(['status', 'cancel']);
  });

  it('a firm admin does not read another person’s chat run (the repository answers null)', async () => {
    getOwnAskRun.mockResolvedValue(null);
    expect(await runs.getAgentRunView(ctx('super_admin'), `ask:${ROW}`)).toBeNull();
  });

  it('a drop or a fill is not an agent run', async () => {
    getOwnAskRun.mockResolvedValue(askRow({ kind: 'fixed_workflow', status: 'running' }));
    expect(await runs.getAgentRunView(ctx('manager'), `ask:${ROW}`)).toBeNull();
  });

  it('a role Ask refuses is refused', async () => {
    getOwnAskRun.mockRejectedValue(new AskForbiddenError('no'));
    await expect(runs.getAgentRunView(ctx('developer'), `ask:${ROW}`)).rejects.toBeInstanceOf(runs.AgentRunForbiddenError);
  });
});

describe('the list', () => {
  it('reads the control room list with the person’s context and maps every item', async () => {
    listAgentRunsOverview.mockResolvedValue({
      runs: [
        { id: `ask:${ROW}`, source: 'ask', rowId: ROW, rawStatus: 'running', stateLabel: 'Working', taskId: 'ask-vcfo', agentName: 'Ask VCFO', engagementId: '', companyName: 'No client', gate: null, fieldsDone: 1, fieldsTotal: 12, progressText: 'Reading tasks', startedAt: '2026-11-29T09:00:00.000Z', endedAt: null, startedBy: 'Divya', result: null, error: null, href: null },
        { id: `session:${ROW}`, source: 'session', rowId: ROW, rawStatus: 'paused', stateLabel: 'Paused', taskId: 'spice-a', agentName: 'Incorporation', engagementId: 'e1', companyName: 'Kestrel', gate: null, fieldsDone: 3, fieldsTotal: 40, progressText: null, startedAt: '2026-11-29T09:00:00.000Z', endedAt: null, startedBy: 'Divya', result: null, error: null, href: '/x' },
      ],
      agents: [],
    });
    const me = ctx('intern');
    const filters = { state: 'open', period: 'week', agent: null, search: '' } as const;
    const out = await runs.listAgentRunViews(me, filters);
    expect(listAgentRunsOverview).toHaveBeenCalledWith(me, filters, expect.any(Date));
    expect(out.map((r) => [r.id, r.status, r.controls])).toEqual([
      [`ask:${ROW}`, 'running', ['status', 'cancel']],
      [`session:${ROW}`, 'paused', ['status', 'resume', 'cancel']],
    ]);
    expect(out[0]).toMatchObject({ taskId: null, engagementId: null, companyName: null });
  });

  it('a refused role is refused', async () => {
    listAgentRunsOverview.mockRejectedValue(new AgentRunsOverviewForbiddenError('no'));
    await expect(runs.listAgentRunViews(ctx('client'), { state: 'all', period: 'week', agent: null, search: '' })).rejects.toBeInstanceOf(runs.AgentRunForbiddenError);
  });
});
