import { beforeEach, describe, expect, it, vi } from 'vitest';

/** D2: the agent run block's buttons, `POST /api/agent-runs/[id]/control`, run the `agents.*` actions. */

vi.mock('server-only', () => ({}));
const requireAnyRole = vi.fn();
vi.mock('@/auth/guards', () => ({ requireAnyRole: (...a: unknown[]) => requireAnyRole(...a) }));
const execute = vi.fn();
const getAction = vi.fn();
vi.mock('@/lib/actions/registry', () => ({ getAction: (...a: unknown[]) => getAction(...a) }));
const getAgentRunView = vi.fn();
vi.mock('@/lib/agent-runs/runs', () => ({ getAgentRunView: (...a: unknown[]) => getAgentRunView(...a) }));

const { z } = await import('zod');
const { POST } = await import('../../../app/api/agent-runs/[id]/control/route');

const RUN = 'session:00000000-0000-4000-8000-0000000000bb';
const lead = { userId: 'u-lead', role: 'intern', name: 'Lead', email: 'l@x.test' };
const post = (body: unknown, id = RUN) =>
  POST(new Request('https://app.test/x', { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id: encodeURIComponent(id) }) });

const view = { id: RUN, kind: 'session', status: 'paused', label: 'Paused', agentName: 'Name Reservation Agent', companyName: 'Kestrel Foods', gate: null, progress: { done: 1, total: 4, text: null }, href: null, controls: ['status', 'resume', 'cancel'] };

beforeEach(() => {
  vi.clearAllMocks();
  requireAnyRole.mockResolvedValue({ ok: true, ctx: lead });
  getAction.mockImplementation(async (name: string) => ({ name, tier: name === 'agents.cancel' ? 'T2' : 'T1', input: z.object({ runId: z.string() }), execute }));
  getAgentRunView.mockResolvedValue(view);
});

describe('POST /api/agent-runs/[id]/control', () => {
  it('pauses through agents.pause as the person and answers the run as it is now', async () => {
    execute.mockResolvedValue({ ok: true, summary: 'Name Reservation Agent for Kestrel Foods: Paused.' });
    const res = await post({ control: 'pause' });
    expect(res.status).toBe(200);
    expect(getAction).toHaveBeenCalledWith('agents.pause');
    expect(execute).toHaveBeenCalledWith(expect.objectContaining({ auth: lead, via: 'route' }), { runId: RUN });
    expect(await res.json()).toMatchObject({ ok: true, block: { type: 'agentRun', status: 'Paused', runId: RUN, controls: ['resume', 'cancel'], href: '/app/lead/assist-runs' } });
  });

  it('refuses a stop without the second press, and a malformed id', async () => {
    expect((await post({ control: 'cancel' })).status).toBe(400);
    expect((await post({ control: 'pause' }, 'session:1')).status).toBe(400);
    expect(execute).not.toHaveBeenCalled();
    execute.mockResolvedValue({ ok: true, summary: 'Stopped.' });
    expect((await post({ control: 'cancel', confirm: true })).status).toBe(200);
    expect(getAction).toHaveBeenCalledWith('agents.cancel');
  });

  it('passes the refusal reason through', async () => {
    execute.mockResolvedValue({ ok: false, error: 'This run has already ended (done).' });
    const res = await post({ control: 'resume' });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ ok: false, error: 'This run has already ended (done).' });
  });

  it('turns a client away at the guard', async () => {
    requireAnyRole.mockResolvedValue({ ok: false, status: 403, error: 'Forbidden' });
    expect((await post({ control: 'pause' })).status).toBe(403);
    expect(getAction).not.toHaveBeenCalled();
  });
});
