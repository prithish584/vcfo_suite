import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';
import type { LlmRequest } from '@/lib/ask/provider';
import type { AgentTool } from './types';

/**
 * The inline agent (ask-general item 1.4): a read-only request runs the real loop inside the chat
 * request with a scripted model. It must stream a progress label per turn, return the answer to
 * the caller, never queue the ask-run job, and pass the earlier chat turns to the model.
 */

const admin: AuthContext = { userId: 'u-admin', email: 'a@x.test', name: 'Admin', role: 'admin' };

const requests: LlmRequest[] = [];
const READ_SCRIPT = [
  { stopReason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'list_clients', input: {} }] },
  { stopReason: 'end_turn', content: [{ type: 'text', text: 'Three SharePoint folders can be added: Webpt, Routeware and Trial.' }] },
];
let script: { stopReason: string; content: unknown[] }[] = READ_SCRIPT;
/** Runs before each scripted answer, so a test can move the fake clock while the model "thinks". */
let onCall: (n: number) => void = () => {};
const complete = vi.fn(async (req: LlmRequest) => {
  requests.push(structuredClone(req));
  onCall(requests.length);
  return { ...script[requests.length - 1], usage: { inputTokens: 1, outputTokens: 1 } };
});

const readRun = vi.fn(async () => ({ content: 'Webpt, Routeware, Trial' }));
const actionRun = vi.fn(async () => ({ content: 'should not run' }));
const tools: AgentTool[] = [
  { kind: 'read', source: 'list_clients', definition: { name: 'list_clients', description: 'Lists clients.', input_schema: { type: 'object', properties: {} } }, run: readRun },
  { kind: 'action', source: 'clients.create', definition: { name: 'clients_create', description: 'Creates a client.', input_schema: { type: 'object', properties: {} } }, run: actionRun },
];

const send = vi.fn(async () => undefined);
const createAskRun = vi.fn(async () => ({ id: 'run-1', kind: 'agent', status: 'running', conversationId: 'conv-1', engagementId: null, goal: 'for all', state: {} }));
const appendAskMessage = vi.fn(async () => ({ id: 'msg-1' }));
const close = vi.fn(async (status: string) => status);

vi.mock('@/db/repositories/ask-messages', () => ({
  appendAskMessage: (...a: unknown[]) => appendAskMessage(...(a as [])),
  listRecentAskMessages: vi.fn(async () => [
    { sender: 'user', text: 'List SharePoint clients that can be added', createdAt: new Date() },
    { sender: 'assistant', text: 'Webpt, Routeware and Trial have folders but no app client.', createdAt: new Date() },
    { sender: 'user', text: 'for all', createdAt: new Date() },
  ]),
}));
vi.mock('@/db/repositories/ask-runs', () => ({
  askRunActor: vi.fn(async () => ({ ctx: admin, run: { id: 'run-1', kind: 'agent', status: 'running' } })),
  createAskRun: (...a: unknown[]) => createAskRun(...(a as [])),
  lockAskRun: vi.fn(async () => true),
  updateAskRun: vi.fn(async () => undefined),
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
vi.mock('@/jobs/client', () => ({ inngest: { send: (...a: unknown[]) => send(...(a as [])) } }));
vi.mock('./tools', () => ({ buildAgentTools: vi.fn(async () => tools) }));
vi.mock('@/lib/ask/config', async (load) => {
  const real = await load<typeof import('@/lib/ask/config')>();
  return { ...real, askFlags: () => ({ ...real.askFlags(), agentLoop: true }) };
});

const { runInlineAgent } = await import('./inline');

const { ASK_AGENT_RUN_EVENT } = await import('./types');

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  requests.length = 0;
  script = READ_SCRIPT;
  onCall = () => {};
});

/** The loop state the hand-over wrote to the run row (through the run context's close). */
function handedOverState() {
  const call = close.mock.calls.find((c) => c[0] === 'running') as unknown as [string, { state: { agent: { messages: { role: string; content: unknown }[]; turns: number } } }] | undefined;
  return call?.[1].state.agent;
}

describe('runInlineAgent', () => {
  it('answers a read-only request in the chat stream, with no job and the earlier turns', async () => {
    const events: unknown[] = [];
    const answer = await runInlineAgent(admin, { conversationId: 'conv-1', message: 'for all' }, (e) => events.push(e));

    expect(answer?.line).toContain('Three SharePoint folders can be added');
    // The answer carries its agents panel, so the chat keeps it on the message after the work.
    expect(answer?.crew?.done).toBe(true);
    expect(answer?.crew?.handoffs.at(-1)?.to).toBe('vcfo');
    // Each progress event carries the crew (who holds the work and each hand-off) for the live panel.
    const plan = { from: 'vcfo', to: 'intake', label: 'the plan', turn: 1, at: expect.any(String) };
    expect(events).toEqual([
      {
        type: 'progress',
        runId: 'run-1',
        label: 'Looking things up…',
        crew: { active: 'intake', handoffs: [plan] },
        // While the read runs its step shows as reading, so the diagram's line animates.
        fetches: { steps: [{ source: 'app', action: 'listed', what: null, place: null, status: 'reading', note: null }] },
      },
      {
        type: 'progress',
        runId: 'run-1',
        label: 'Writing the answer…',
        crew: {
          active: 'vcfo',
          done: true,
          handoffs: [
            plan,
            { from: 'intake', to: 'vcfo', label: 'client details', turn: 2, at: expect.any(String) },
            { from: 'vcfo', to: 'reporter', label: 'the plan', turn: 2, at: expect.any(String) },
            { from: 'reporter', to: 'vcfo', label: 'the answer', turn: 2, at: expect.any(String) },
          ],
        },
        // The fetch diagram's trail: the read the agent made, as a count-free step (no search words).
        fetches: { steps: [{ source: 'app', action: 'listed', what: null, place: null, status: 'done', note: null }] },
      },
    ]);
    expect(answer?.fetches?.done).toBe(true);
    expect(answer?.fetches?.steps.map((s) => s.source)).toEqual(['app']);
    expect(readRun).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
    // The caller sends the answer, so the run does not append it to the chat as well.
    expect(appendAskMessage).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledWith('done', expect.anything());

    const first = requests[0];
    expect(first.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(first.messages[0].content).toBe('List SharePoint clients that can be added');
    expect(first.messages[1].content).toContain('Webpt, Routeware and Trial');
    expect(first.messages[2].content).toBe('for all');
    // The action tool is offered (so a write can be planned) but a read-only request never runs it.
    expect(first.tools?.map((t) => t.name)).toContain('list_clients');
    expect(actionRun).not.toHaveBeenCalled();
  });

  it('hands a write over to the ask-run job before it runs, keeping every turn', async () => {
    script = [
      { stopReason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'list_clients', input: {} }] },
      { stopReason: 'tool_use', content: [{ type: 'tool_use', id: 't2', name: 'clients_create', input: { name: 'Webpt' } }] },
    ];
    const answer = await runInlineAgent(admin, { conversationId: 'conv-1', message: 'for all' }, () => {});

    expect(actionRun).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith({ name: ASK_AGENT_RUN_EVENT, data: { runId: 'run-1', profileId: 'u-admin' } });
    expect(answer?.runId).toBe('run-1');
    expect(close).not.toHaveBeenCalledWith('done', expect.anything());
    const agent = handedOverState();
    expect(agent?.turns).toBe(2);
    // Both model turns and the read result are kept; the write's call is last, for the job to run.
    expect(agent?.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user', 'assistant']);
    expect(JSON.stringify(agent?.messages.at(-1))).toContain('clients_create');
  });

  it('hands over after 20 seconds with the same run id and the turns so far', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
    script = [
      { stopReason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'list_clients', input: {} }] },
      { stopReason: 'end_turn', content: [{ type: 'text', text: 'never reached inline' }] },
    ];
    onCall = () => vi.setSystemTime(new Date('2026-12-01T10:00:21Z'));
    const answer = await runInlineAgent(admin, { conversationId: 'conv-1', message: 'for all' }, () => {});

    expect(requests).toHaveLength(1);
    expect(send).toHaveBeenCalledWith({ name: ASK_AGENT_RUN_EVENT, data: { runId: 'run-1', profileId: 'u-admin' } });
    expect(answer?.runId).toBe('run-1');
    const agent = handedOverState();
    expect(agent?.turns).toBe(1);
    expect(agent?.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user']);
    expect(JSON.stringify(agent?.messages.at(-1))).toContain('Webpt, Routeware, Trial');
  });

  it('returns null for a client, so the chat keeps its other paths', async () => {
    const client: AuthContext = { ...admin, role: 'client' };
    expect(await runInlineAgent(client, { conversationId: 'conv-1', message: 'hi' }, () => {})).toBeNull();
    expect(createAskRun).not.toHaveBeenCalled();
  });
});
