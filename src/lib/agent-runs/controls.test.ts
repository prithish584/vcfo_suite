import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthContext } from '@/auth/guards';
import type { AgentRunKind, AgentRunStatus, AgentRunView } from './contract';
import { allowedControls, KIND_TABLE } from './contract';

/**
 * Controls (Phase 4, A3): every kind and every control. The kinds' own paths are fakes; what this
 * checks is which path each control takes, that a kind's refusal is a clear reason and calls no
 * path, and that an ended or missing run is refused before anything acts.
 */

vi.mock('server-only', () => ({}));
vi.mock('@/db/repositories/live-browser-sessions', () => {
  class LiveBrowserAccessError extends Error {
    constructor(
      message: string,
      readonly status: number,
    ) {
      super(message);
    }
  }
  return { LiveBrowserAccessError, assertSessionOwner: vi.fn(), systemEndSession: vi.fn() };
});
vi.mock('@/db/repositories/gst-agent-scope', () => {
  class GstAgentError extends Error {
    constructor(
      message: string,
      readonly status: number,
    ) {
      super(message);
    }
  }
  return { GstAgentError };
});
vi.mock('@/lib/ask/agent/cancel', () => ({ cancelAgentRunByPerson: vi.fn() }));
vi.mock('@/lib/ask/agent/run', () => ({ startAgentRun: vi.fn() }));
vi.mock('@/lib/gstzen/returns', () => ({ runReturnAction: vi.fn(), startReturnRun: vi.fn() }));
vi.mock('@/lib/live-browser/audit', () => ({ auditLiveSession: vi.fn(), auditLiveSessionChange: vi.fn() }));
vi.mock('@/lib/live-browser/broker-client', () => {
  class BrokerUnavailable extends Error {}
  return { BrokerUnavailable, brokerPost: vi.fn(), liveBrowserEnv: vi.fn() };
});
vi.mock('@/lib/live-browser/start', () => ({ startLiveSession: vi.fn() }));
vi.mock('./runs', () => {
  class AgentRunForbiddenError extends Error {}
  return { AgentRunForbiddenError, getAgentRunByKind: vi.fn() };
});

const { createAgentRunControls } = await import('./controls');
const { LiveBrowserAccessError } = await import('@/db/repositories/live-browser-sessions');
const { GstAgentError } = await import('@/db/repositories/gst-agent-scope');
const { BrokerUnavailable } = await import('@/lib/live-browser/broker-client');
const { AgentRunForbiddenError } = await import('./runs');

const ROW = '33333333-3333-4333-8333-333333333333';
const me: AuthContext = { userId: 'u-lead', email: 'lead@vcfo.local', name: 'Divya', role: 'intern', internId: 'lead-1' };

function view(kind: AgentRunKind, status: AgentRunStatus, over: Partial<AgentRunView> = {}): AgentRunView {
  return {
    id: `${kind}:${ROW}`,
    kind,
    table: KIND_TABLE[kind],
    rowId: ROW,
    route: kind === 'gst' ? 'api' : kind === 'ask' ? 'chat' : 'browser',
    status,
    rawStatus: status,
    label: status,
    taskId: null,
    agentName: 'x',
    engagementId: 'e1',
    companyName: 'Kestrel',
    gate: null,
    progress: { done: 0, total: 0, text: null },
    startedAt: '2026-11-29T09:00:00.000Z',
    endedAt: null,
    startedBy: 'Divya',
    result: null,
    error: null,
    href: null,
    controls: allowedControls(kind, status),
    ...over,
  };
}

const liveSession: Record<string, unknown> = { id: ROW, open: true, status: 'running', engagementId: 'db-1', taskId: 'spice-a', runId: null };

function setup(run: AgentRunView | null) {
  const deps = {
    readRun: vi.fn(async () => run),
    startLive: vi.fn(),
    startGst: vi.fn(),
    cancelGst: vi.fn(async () => ({})),
    startAsk: vi.fn(),
    cancelAsk: vi.fn(async () => 'cancelled' as const),
    liveOwner: vi.fn(async (..._a: unknown[]) => liveSession as never),
    liveStop: vi.fn(async () => undefined),
    liveSend: vi.fn(async () => ({ confirmed: true })),
  };
  return { deps, c: createAgentRunControls(deps as never) };
}

const acting = (deps: ReturnType<typeof setup>['deps']) =>
  [deps.startLive, deps.startGst, deps.cancelGst, deps.startAsk, deps.cancelAsk, deps.liveStop, deps.liveSend].filter((f) => f.mock.calls.length > 0).length;

beforeEach(() => vi.clearAllMocks());

describe('status', () => {
  it.each(['session', 'extension', 'gst', 'ask'] as const)('%s: reads the run through its own repository with the person’s context', async (kind) => {
    const { deps, c } = setup(view(kind, 'running'));
    const out = await c.status(me, `${kind}:${ROW}`);
    expect(out).toMatchObject({ ok: true, control: 'status', run: { kind } });
    expect(deps.readRun).toHaveBeenCalledWith(me, kind, ROW);
  });

  it('a missing run, a run out of scope and a malformed id read as not found', async () => {
    const { deps, c } = setup(null);
    expect(await c.status(me, `gst:${ROW}`)).toMatchObject({ ok: false, code: 'not_found', status: 404 });
    expect(await c.status(me, 'gst:nope')).toMatchObject({ ok: false, code: 'not_found' });
    expect(deps.readRun).toHaveBeenCalledTimes(1);
  });

  it('a refused role is refused', async () => {
    const { deps, c } = setup(null);
    deps.readRun.mockRejectedValue(new AgentRunForbiddenError());
    expect(await c.status(me, `session:${ROW}`)).toMatchObject({ ok: false, code: 'forbidden', status: 403 });
  });
});

describe('session (live browser)', () => {
  it('start runs startLiveSession with the person’s answers and keeps every guard there', async () => {
    const { deps, c } = setup(null);
    deps.startLive.mockResolvedValue({ status: 201, body: { ok: true, session: { ...liveSession, status: 'starting', companyName: 'Kestrel', gate: null, fieldsDone: 0, fieldsTotal: 0, progressText: null, createdAt: '2026-11-29T09:00:00.000Z', endedAt: null, startedByName: 'Divya' } } });
    const out = await c.start(me, { kind: 'session', engagementId: 'e1', taskId: 'spice-a', portalLoginLabel: 'divya@sbc', approved: [], mode: 'mock' });
    expect(deps.startLive).toHaveBeenCalledWith(me, { engagementId: 'e1', taskId: 'spice-a', portalLoginLabel: 'divya@sbc', approved: [], mode: 'mock' });
    expect(out).toMatchObject({ ok: true, run: { kind: 'session', status: 'queued' } });
    expect((out as { note?: string }).note).toMatch(/Log in and type any captcha or OTP yourself/);
  });

  it('a start refusal carries the start route’s own words', async () => {
    const { deps, c } = setup(null);
    deps.startLive.mockResolvedValue({ status: 423, body: { ok: false, error: 'kill_switch' } });
    expect(await c.start(me, { kind: 'session', engagementId: 'e1', taskId: 'spice-a', portalLoginLabel: 'x', approved: [] })).toMatchObject({ ok: false, code: 'forbidden', reason: 'Agents are switched off in Settings > Agents.', status: 423 });
  });

  it('pause checks the owner, then sends the viewer socket’s pause message', async () => {
    const { deps, c } = setup(view('session', 'running'));
    const out = await c.pause(me, `session:${ROW}`);
    expect(deps.liveOwner).toHaveBeenCalledWith(me, ROW);
    expect(deps.liveSend).toHaveBeenCalledWith(me, ROW, { t: 'pause' });
    expect(out).toMatchObject({ ok: true, control: 'pause' });
  });

  it('resume sends resume and says the run carries on only while someone watches (G12)', async () => {
    const { deps, c } = setup(view('session', 'paused'));
    const out = await c.resume(me, `session:${ROW}`);
    expect(deps.liveSend).toHaveBeenCalledWith(me, ROW, { t: 'resume' });
    expect((out as { note?: string }).note).toMatch(/only while someone watches/);
  });

  it('pause on a paused run and resume on a running one are refused without a message', async () => {
    let { deps, c } = setup(view('session', 'paused'));
    expect(await c.pause(me, `session:${ROW}`)).toMatchObject({ ok: false, code: 'blocked', reason: 'This run is already paused.' });
    expect(deps.liveSend).not.toHaveBeenCalled();
    ({ deps, c } = setup(view('session', 'running')));
    expect(await c.resume(me, `session:${ROW}`)).toMatchObject({ ok: false, code: 'blocked', reason: 'This run is not paused.' });
    expect(deps.liveSend).not.toHaveBeenCalled();
  });

  it('a person who may not stop the session is refused, and nothing is sent', async () => {
    const { deps, c } = setup(view('session', 'running'));
    deps.liveOwner.mockRejectedValue(new LiveBrowserAccessError('forbidden', 403));
    expect(await c.pause(me, `session:${ROW}`)).toMatchObject({ ok: false, code: 'forbidden' });
    expect(await c.cancel(me, `session:${ROW}`)).toMatchObject({ ok: false, code: 'forbidden' });
    expect(deps.liveSend).not.toHaveBeenCalled();
    expect(deps.liveStop).not.toHaveBeenCalled();
  });

  it('a broker that does not answer is a clear refusal', async () => {
    const { deps, c } = setup(view('session', 'running'));
    deps.liveSend.mockRejectedValue(new BrokerUnavailable('down'));
    expect(await c.pause(me, `session:${ROW}`)).toMatchObject({ ok: false, code: 'unavailable', status: 503 });
  });

  it('cancel takes the Stop route’s steps for an open session', async () => {
    const { deps, c } = setup(view('session', 'waiting_person'));
    expect(await c.cancel(me, `session:${ROW}`)).toMatchObject({ ok: true, control: 'cancel' });
    expect(deps.liveStop).toHaveBeenCalledWith(me, liveSession);
  });
});

describe('extension (VCFO Assist in the person’s browser)', () => {
  it.each(['pause', 'resume', 'cancel'] as const)('%s is refused with the reason, and nothing acts', async (control) => {
    const { deps, c } = setup(view('extension', control === 'resume' ? 'paused' : 'running'));
    const out = await c.control(me, `extension:${ROW}`, control);
    expect(out).toMatchObject({ ok: false, code: 'unsupported' });
    expect((out as { reason?: string }).reason).toMatch(/your own browser through VCFO Assist/);
    expect(acting(deps)).toBe(0);
  });

  it('start is refused', async () => {
    const { deps, c } = setup(null);
    expect(await c.start(me, { kind: 'extension' })).toMatchObject({ ok: false, code: 'unsupported' });
    expect(acting(deps)).toBe(0);
  });
});

describe('gst (GSP API)', () => {
  it('start runs startReturnRun', async () => {
    const { deps, c } = setup(null);
    deps.startGst.mockResolvedValue({ run: { id: ROW, engagementId: 'e1', form: 'gstr3b', period: '102026', periodLabel: 'October 2026', status: 'consent_needed', arn: null, filedAt: null, error: null, createdAt: '2026-11-29T09:00:00.000Z', updatedAt: '2026-11-29T09:00:00.000Z' } });
    const out = await c.start(me, { kind: 'gst', engagementId: 'e1', form: 'gstr3b', period: '102026' });
    expect(deps.startGst).toHaveBeenCalledWith(me, { engagementId: 'e1', form: 'gstr3b', period: '102026' });
    expect(out).toMatchObject({ ok: true, run: { kind: 'gst', status: 'waiting_person', gate: 'OTP' } });
    expect((out as { note?: string }).note).toMatch(/You give every OTP/);
  });

  it('start refused by the GSP gate says so', async () => {
    const { deps, c } = setup(null);
    deps.startGst.mockRejectedValue(new GstAgentError('The GSTZen route is closed.', 503));
    expect(await c.start(me, { kind: 'gst', engagementId: 'e1', form: 'gstr1', period: '102026' })).toMatchObject({ ok: false, code: 'unavailable', reason: 'The GSTZen route is closed.' });
  });

  it.each(['pause', 'resume'] as const)('%s is refused: a return moves one button press at a time', async (control) => {
    const { deps, c } = setup(view('gst', 'running'));
    const out = await c.control(me, `gst:${ROW}`, control);
    expect(out).toMatchObject({ ok: false, code: 'unsupported' });
    expect(acting(deps)).toBe(0);
  });

  it('cancel goes through the card’s own cancel action', async () => {
    const { deps, c } = setup(view('gst', 'waiting_person'));
    expect(await c.cancel(me, `gst:${ROW}`)).toMatchObject({ ok: true });
    expect(deps.cancelGst).toHaveBeenCalledWith(me, ROW);
  });

  it('a filed return cannot be cancelled', async () => {
    const { deps, c } = setup(view('gst', 'done'));
    expect(await c.cancel(me, `gst:${ROW}`)).toMatchObject({ ok: false, code: 'blocked' });
    expect(deps.cancelGst).not.toHaveBeenCalled();
  });
});

describe('ask (the chat’s agent run)', () => {
  it('start runs the chat’s own start and answers the new run', async () => {
    const { deps, c } = setup(view('ask', 'running'));
    deps.startAsk.mockResolvedValue({ line: 'I am working on this.', runId: ROW });
    const out = await c.start(me, { kind: 'ask', conversationId: 'conv-1', message: 'Check the tasks' });
    expect(deps.startAsk).toHaveBeenCalledWith(me, { conversationId: 'conv-1', message: 'Check the tasks', engagementId: null, onScreen: null, agentId: null });
    expect(out).toMatchObject({ ok: true, run: { kind: 'ask' }, note: 'I am working on this.' });
  });

  it('start passes the specialist the caller named', async () => {
    const { deps, c } = setup(view('ask', 'running'));
    deps.startAsk.mockResolvedValue({ line: 'I am working on this.', runId: ROW });
    await c.start(me, { kind: 'ask', conversationId: 'conv-1', message: 'Prepare GSTR-9', agentId: 'gstr-9' });
    expect(deps.startAsk).toHaveBeenCalledWith(me, expect.objectContaining({ agentId: 'gstr-9' }));
  });

  it('start with the loop off is refused', async () => {
    const { deps, c } = setup(null);
    deps.startAsk.mockResolvedValue(null);
    expect(await c.start(me, { kind: 'ask', conversationId: 'conv-1', message: 'x' })).toMatchObject({ ok: false, code: 'unsupported' });
  });

  it.each(['pause', 'resume'] as const)('%s is refused with the reason', async (control) => {
    const { deps, c } = setup(view('ask', control === 'resume' ? 'paused' : 'waiting_person'));
    const out = await c.control(me, `ask:${ROW}`, control);
    expect(out).toMatchObject({ ok: false, code: 'unsupported' });
    expect((out as { reason?: string }).reason).toMatch(/chat run/);
    expect(acting(deps)).toBe(0);
  });

  it('cancel goes through the run’s own cancel path', async () => {
    const { deps, c } = setup(view('ask', 'waiting_person'));
    expect(await c.cancel(me, `ask:${ROW}`)).toMatchObject({ ok: true, control: 'cancel' });
    expect(deps.cancelAsk).toHaveBeenCalledWith(me, ROW);
  });

  it('a run that ended in the meantime is refused', async () => {
    const { deps, c } = setup(view('ask', 'running'));
    deps.cancelAsk.mockResolvedValue('not_open' as never);
    expect(await c.cancel(me, `ask:${ROW}`)).toMatchObject({ ok: false, code: 'blocked' });
  });
});

describe('ended runs', () => {
  it.each(['session', 'gst', 'ask'] as const)('%s: no control acts on a run that has ended', async (kind) => {
    for (const status of ['done', 'failed', 'cancelled'] as const) {
      const { deps, c } = setup(view(kind, status));
      expect(await c.cancel(me, `${kind}:${ROW}`)).toMatchObject({ ok: false });
      expect(acting(deps)).toBe(0);
    }
  });
});
