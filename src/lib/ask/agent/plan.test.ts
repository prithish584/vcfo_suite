import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';
import type { LlmRequest } from '@/lib/ask/provider';
import type { AgentTool } from './types';

/**
 * show_plan and the plan outcome (ask-general item 1.11). A plan with only read steps runs at once;
 * a plan with a write stops the run at `waiting_approval` before any change, and the answer carries
 * the plan for the card. Run writes the person's decision into the row and sends
 * `ask/agent.plan-decided`; Edit sends the edited steps back to the model; Cancel cancels the run.
 */

vi.mock('server-only', () => ({}));

const admin: AuthContext = { userId: 'u-admin', email: 'a@x.test', name: 'Admin', role: 'admin' };
const RUN = '55555555-5555-4555-8555-555555555555';

const requests: LlmRequest[] = [];
let script: { stopReason: string; content: unknown[] }[] = [];
const complete = vi.fn(async (req: LlmRequest) => {
  requests.push(structuredClone(req));
  return { ...script[requests.length - 1], usage: { inputTokens: 1, outputTokens: 1 } };
});

const readRun = vi.fn(async () => ({ content: 'Webpt, Routeware, Trial' }));
const actionRun = vi.fn(async () => ({ content: 'should not run' }));
const tools: AgentTool[] = [
  { kind: 'read', source: 'list_clients', definition: { name: 'list_clients', description: 'Lists clients.', input_schema: { type: 'object', properties: {} } }, run: readRun },
  { kind: 'action', source: 'clients.create', definition: { name: 'clients_create', description: 'Creates a client.', input_schema: { type: 'object', properties: {} } }, run: actionRun },
];

const send = vi.fn(async (..._a: unknown[]) => undefined);
const close = vi.fn(async (status: string, _patch?: unknown) => status);
const getOwnAskRun = vi.fn();
const updateAskRun = vi.fn(async (..._a: unknown[]) => undefined);
const cancelAgentRunByPerson = vi.fn();

vi.mock('@/db/repositories/ask-messages', () => ({ appendAskMessage: vi.fn(async () => ({ id: 'msg-1' })), listRecentAskMessages: vi.fn(async () => []) }));
vi.mock('@/db/repositories/ask-runs', () => ({
  askRunActor: vi.fn(async () => ({ ctx: admin, run: { id: RUN, kind: 'agent', status: 'running' } })),
  createAskRun: vi.fn(async () => ({ id: RUN, kind: 'agent', status: 'running', conversationId: 'conv-1', engagementId: null, goal: 'Create WebPT', state: {} })),
  lockAskRun: vi.fn(async () => true),
  getOwnAskRun: (...a: unknown[]) => getOwnAskRun(...a),
  updateAskRun: (...a: unknown[]) => updateAskRun(...a),
}));
vi.mock('@/db/repositories/ask-memories', () => ({ listMemoriesForPrompt: vi.fn(async () => []) }));
vi.mock('@/db/repositories/ask-changesets', () => ({ getAskChangesetSummary: vi.fn() }));
vi.mock('@/db/repositories/ask-usage', () => ({ systemRecordAskUsage: vi.fn(async () => undefined) }));
vi.mock('@/lib/ask/do/run-context', () => ({
  RUN_OVER_BUDGET_COPY: 'over',
  createRunContext: () => ({ provider: async () => ({ name: 'scripted', complete }), metered: () => null, close }),
}));
vi.mock('@/lib/ask/tools/staff-data', () => ({ loadStaffData: vi.fn() }));
vi.mock('@/lib/ask/templates/registry', async (load) => ({ ...(await load<typeof import('@/lib/ask/templates/registry')>()), templatePrompt: () => '' }));
vi.mock('@/lib/my-day/gather', () => ({ myDayBase: () => '/app/admin' }));
vi.mock('@/jobs/client', () => ({ inngest: { send: (...a: unknown[]) => send(...a) } }));
vi.mock('./tools', () => ({ buildAgentTools: vi.fn(async () => tools) }));
vi.mock('./cancel', () => ({ expireAgentCard: vi.fn(), cancelAgentRunByPerson: (...a: unknown[]) => cancelAgentRunByPerson(...a) }));
vi.mock('@/lib/ask/config', async (load) => {
  const real = await load<typeof import('@/lib/ask/config')>();
  return { ...real, askFlags: () => ({ ...real.askFlags(), agentLoop: true }) };
});

const { runInlineAgent } = await import('./inline');
const { decidePlan } = await import('./plan');
const { newLoopState, runAgentTurns } = await import('./loop');
const { PLAN_APPROVED, PLAN_AUTO_RUN } = await import('./plan-tool');
const { ASK_AGENT_PLAN_DECIDED_EVENT } = await import('./types');

const showPlan = (id: string, steps: { text: string; kind: 'read' | 'write' }[]) => ({
  stopReason: 'tool_use',
  content: [{ type: 'tool_use', id, name: 'show_plan', input: { goal: 'Add WebPT to VCFO Suite', steps } }],
});
const WRITE_PLAN = [
  { text: 'Find WebPT in SharePoint', kind: 'read' as const },
  { text: 'Create WebPT as a client with a project', kind: 'write' as const },
];

beforeEach(() => {
  vi.clearAllMocks();
  requests.length = 0;
});

/** The run row's state as the plan outcome wrote it (through the run context's close). */
function closedState(status: string) {
  const call = close.mock.calls.find((c) => c[0] === status) as unknown as [string, { state: Record<string, unknown> }] | undefined;
  return call?.[1].state as { agent: ReturnType<typeof newLoopState> } | undefined;
}

describe('show_plan in the loop', () => {
  it('runs a read-only plan at once and carries on to the answer', async () => {
    script = [showPlan('p1', [{ text: 'List SharePoint folders', kind: 'read' }]), { stopReason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'list_clients', input: {} }] }, { stopReason: 'end_turn', content: [{ type: 'text', text: 'Three folders.' }] }];
    const provider = { name: 'mock', complete } as never;
    const { outcome } = await runAgentTurns({ state: newLoopState('List them'), tools, provider, model: 'm', system: [], maxTurns: 5, plan: true });
    expect(outcome).toEqual({ kind: 'done', text: 'Three folders.' });
    expect(JSON.stringify(requests[1]!.messages)).toContain(PLAN_AUTO_RUN);
    expect(requests[0]!.tools!.map((t) => t.name)).toContain('show_plan');
  });

  it('stops at a plan with writes before any change of the same turn runs', async () => {
    script = [{ stopReason: 'tool_use', content: [...showPlan('p1', WRITE_PLAN).content, { type: 'tool_use', id: 'w1', name: 'clients_create', input: {} }] }];
    const provider = { name: 'mock', complete } as never;
    const { state, outcome } = await runAgentTurns({ state: newLoopState('Create WebPT'), tools, provider, model: 'm', system: [], maxTurns: 5, plan: true });
    expect(outcome).toEqual({ kind: 'plan', plan: { goal: 'Add WebPT to VCFO Suite', steps: WRITE_PLAN } });
    expect(actionRun).not.toHaveBeenCalled();
    expect(state.plan?.toolUseId).toBe('p1');
    expect(state.plan?.results).toEqual([expect.objectContaining({ tool_use_id: 'w1', is_error: true })]);
    // A second call on the same state reports the plan again without asking the model.
    const again = await runAgentTurns({ state, tools, provider, model: 'm', system: [], maxTurns: 5, plan: true });
    expect(again.outcome.kind).toBe('plan');
    expect(requests).toHaveLength(1);
  });

  it('answers a malformed plan with an error the model can fix', async () => {
    script = [{ stopReason: 'tool_use', content: [{ type: 'tool_use', id: 'p1', name: 'show_plan', input: { goal: '', steps: [] } }] }, { stopReason: 'end_turn', content: [{ type: 'text', text: 'ok' }] }];
    const provider = { name: 'mock', complete } as never;
    await runAgentTurns({ state: newLoopState('x'), tools, provider, model: 'm', system: [], maxTurns: 5, plan: true });
    expect(JSON.stringify(requests[1]!.messages)).toContain('The plan was malformed');
  });
});

describe('the plan outcome on a chat run', () => {
  it('waits at waiting_approval with the plan on the answer, and queues nothing', async () => {
    script = [showPlan('p1', WRITE_PLAN)];
    const answer = await runInlineAgent(admin, { conversationId: 'conv-1', message: 'Create WebPT as a client with a project' }, () => {});
    expect(close).toHaveBeenCalledWith('waiting_approval', expect.anything());
    expect(answer).toMatchObject({ runId: RUN, plan: { goal: 'Add WebPT to VCFO Suite', steps: WRITE_PLAN } });
    expect(closedState('waiting_approval')?.agent.plan?.toolUseId).toBe('p1');
    expect(send).not.toHaveBeenCalled();
    expect(actionRun).not.toHaveBeenCalled();
  });
});

describe('decidePlan', () => {
  const waitingRun = () => {
    const agent = newLoopState('Create WebPT');
    agent.messages.push({ role: 'assistant', content: showPlan('p1', WRITE_PLAN).content as never });
    agent.plan = { toolUseId: 'p1', plan: { goal: 'Add WebPT to VCFO Suite', steps: WRITE_PLAN }, results: [] };
    return { id: RUN, kind: 'agent', status: 'waiting_approval', state: { progress: { done: 1, total: 40, label: 'Waiting' }, agent } };
  };
  const written = () => (updateAskRun.mock.calls[0] as unknown as [unknown, string, { status: string; state: { agent: ReturnType<typeof newLoopState> } }])[2];

  it('Run resumes the run and sends ask/agent.plan-decided', async () => {
    getOwnAskRun.mockResolvedValue(waitingRun());
    expect(await decidePlan(admin, RUN, { action: 'run' })).toBe('running');
    const patch = written();
    expect(patch.status).toBe('running');
    expect(patch.state.agent.plan).toBeNull();
    expect(JSON.stringify(patch.state.agent.messages.at(-1))).toContain(PLAN_APPROVED);
    expect(send).toHaveBeenCalledWith({ name: ASK_AGENT_PLAN_DECIDED_EVENT, data: { runId: RUN, profileId: 'u-admin' } });
  });

  it('Edit sends the edited steps back to the model', async () => {
    getOwnAskRun.mockResolvedValue(waitingRun());
    const plan = { goal: 'Add WebPT only', steps: [{ text: 'Create WebPT as a client, no project', kind: 'write' as const }] };
    expect(await decidePlan(admin, RUN, { action: 'edit', plan })).toBe('running');
    expect(JSON.stringify(written().state.agent.messages.at(-1))).toContain('Create WebPT as a client, no project');
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('Cancel cancels the run through the Phase 4 cancel, and sends no plan event', async () => {
    getOwnAskRun.mockResolvedValue(waitingRun());
    cancelAgentRunByPerson.mockResolvedValue('cancelled');
    expect(await decidePlan(admin, RUN, { action: 'cancel' })).toBe('cancelled');
    expect(cancelAgentRunByPerson).toHaveBeenCalledWith(admin, RUN);
    expect(updateAskRun).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('answers not_found for another person\'s run and not_waiting for a decided plan', async () => {
    getOwnAskRun.mockResolvedValue(null);
    expect(await decidePlan(admin, RUN, { action: 'run' })).toBe('not_found');
    getOwnAskRun.mockResolvedValue({ ...waitingRun(), status: 'running' });
    expect(await decidePlan(admin, RUN, { action: 'run' })).toBe('not_waiting');
    expect(send).not.toHaveBeenCalled();
  });
});
