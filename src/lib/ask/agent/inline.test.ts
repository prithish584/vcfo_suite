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
const script = [
  { stopReason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'list_clients', input: {} }] },
  { stopReason: 'end_turn', content: [{ type: 'text', text: 'Three SharePoint folders can be added: Webpt, Routeware and Trial.' }] },
];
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

beforeEach(() => {
  vi.clearAllMocks();
  requests.length = 0;
});

describe('runInlineAgent', () => {
  it('answers a read-only request in the chat stream, with no job and the earlier turns', async () => {
    const events: unknown[] = [];
    const answer = await runInlineAgent(admin, { conversationId: 'conv-1', message: 'for all' }, (e) => events.push(e));

    expect(answer?.line).toContain('Three SharePoint folders can be added');
    expect(events).toEqual([
      { type: 'progress', runId: 'run-1', label: 'Looking things up…' },
      { type: 'progress', runId: 'run-1', label: 'Writing the answer…' },
    ]);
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
    // Read-only: the action tool is not offered.
    expect(first.tools?.map((t) => t.name)).toContain('list_clients');
    expect(first.tools?.map((t) => t.name)).not.toContain('clients_create');
  });

  it('returns null for a client, so the chat keeps its other paths', async () => {
    const client: AuthContext = { ...admin, role: 'client' };
    expect(await runInlineAgent(client, { conversationId: 'conv-1', message: 'hi' }, () => {})).toBeNull();
    expect(createAskRun).not.toHaveBeenCalled();
  });
});
