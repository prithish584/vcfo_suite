import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';
import type { LlmSystemBlock } from '@/lib/ask/provider';

/**
 * Specialist playbooks (Phase 4 D3): a run that works as a catalog agent reads that agent's
 * approved rules into its prompt, and never another agent's. The repository is stubbed to answer
 * as the database would (rows scoped by the agent id it is asked for); the run, the memory recall
 * and the prompt are real.
 */

const lead: AuthContext = { userId: 'u-lead', email: 'l@x.test', name: 'Lead', role: 'intern' };
const PLAYBOOKS: Record<string, string> = { 'gstr-3b': 'Check the ITC ledger before the 3B.', 'gstr-1': 'Match the e-invoices before GSTR-1.' };

const listMemoriesForPrompt = vi.fn(async (_ctx: AuthContext, where: { engagementId?: string | null; agentId?: string | null } = {}) => [
  { id: 'f', kind: 'rule', scope: 'firm', text: 'Say lakh, not hundred thousand.' },
  ...(where.agentId && PLAYBOOKS[where.agentId] ? [{ id: where.agentId, kind: 'rule', scope: 'agent', text: PLAYBOOKS[where.agentId] }] : []),
]);
const createAskRun = vi.fn();
const askRunActor = vi.fn();
const buildAgentTools = vi.fn(async (_deps: { agentId?: string | null }) => []);
const runAgentTurns = vi.fn();
const send = vi.fn(async () => undefined);

vi.mock('@/db/repositories/ask-memories', () => ({ listMemoriesForPrompt: (...a: Parameters<typeof listMemoriesForPrompt>) => listMemoriesForPrompt(...a) }));
vi.mock('@/db/repositories/ask-runs', () => ({
  askRunActor: (...a: unknown[]) => askRunActor(...a),
  createAskRun: (...a: unknown[]) => createAskRun(...a),
  lockAskRun: vi.fn(async () => true),
  updateAskRun: vi.fn(async () => undefined),
}));
vi.mock('@/db/repositories/ask-messages', () => ({ appendAskMessage: vi.fn(async () => ({ id: 'msg-1' })), listRecentAskMessages: vi.fn(async () => []) }));
vi.mock('@/db/repositories/ask-changesets', () => ({ getAskChangesetSummary: vi.fn() }));
vi.mock('@/db/repositories/ask-usage', () => ({ systemRecordAskUsage: vi.fn(async () => undefined) }));
vi.mock('@/lib/ask/do/run-context', () => ({
  RUN_OVER_BUDGET_COPY: 'over',
  createRunContext: () => ({ provider: vi.fn(), metered: () => null, close: vi.fn(async (status: string) => status) }),
}));
vi.mock('@/lib/ask/tools/staff-data', () => ({ loadStaffData: vi.fn() }));
vi.mock('@/lib/ask/templates/registry', async (load) => ({ ...(await load<typeof import('@/lib/ask/templates/registry')>()), templatePrompt: () => '' }));
vi.mock('@/lib/my-day/gather', () => ({ myDayBase: () => '/app/lead' }));
vi.mock('@/jobs/client', () => ({ inngest: { send: (...a: unknown[]) => send(...(a as [])) } }));
vi.mock('./tools', () => ({ buildAgentTools: (deps: { agentId?: string | null }) => buildAgentTools(deps) }));
vi.mock('./loop', async (load) => ({ ...(await load<typeof import('./loop')>()), runAgentTurns: (...a: unknown[]) => runAgentTurns(...a) }));
vi.mock('@/lib/ask/config', async (load) => {
  const real = await load<typeof import('@/lib/ask/config')>();
  return { ...real, askFlags: () => ({ ...real.askFlags(), agentLoop: true }) };
});

const { agentSegment, startAgentRun } = await import('./run');

const systemText = (): string => {
  const input = runAgentTurns.mock.calls.at(-1)![0] as { system: LlmSystemBlock[] };
  return input.system.map((b) => b.text).join('\n');
};

/** Starts a run for the message, then runs one segment from the state the start wrote. */
async function runFor(message: string, agentId?: string) {
  createAskRun.mockImplementationOnce(async (_ctx: AuthContext, row: { state: unknown; goal: string }) => {
    askRunActor.mockResolvedValue({ ctx: lead, run: { id: 'run-1', kind: 'agent', status: 'running', conversationId: 'conv-1', engagementId: null, goal: row.goal, state: row.state } });
    return { id: 'run-1' };
  });
  await startAgentRun(lead, { conversationId: 'conv-1', message, agentId });
  await agentSegment('run-1');
  return systemText();
}

beforeEach(() => {
  vi.clearAllMocks();
  runAgentTurns.mockImplementation(async (input: { state: unknown }) => ({ state: { ...(input.state as object), turns: 1 }, outcome: { kind: 'failed', error: 'stop' } }));
});

describe('specialist playbooks in the agent run', () => {
  it('puts the named agent’s rule in its prompt and not another agent’s', async () => {
    const prompt = await runFor('Prepare the GSTR-3B for Routeware for October');
    expect(prompt).toContain('Your playbook as the GSTR-3B Agent');
    expect(prompt).toContain(PLAYBOOKS['gstr-3b']);
    expect(prompt).not.toContain(PLAYBOOKS['gstr-1']);
    expect(prompt).toContain('Say lakh');
    expect(buildAgentTools).toHaveBeenCalledWith(expect.objectContaining({ agentId: 'gstr-3b' }));
  });

  it('takes the specialist a caller names over the words of the request', async () => {
    const prompt = await runFor('Do the monthly return for Routeware', 'gstr-1');
    expect(prompt).toContain(PLAYBOOKS['gstr-1']);
    expect(prompt).not.toContain(PLAYBOOKS['gstr-3b']);
  });

  it('reads no playbook for a run that is not a specialist, or names an unknown one', async () => {
    for (const prompt of [await runFor('What is due this week?'), await runFor('Do the monthly return', 'made-up')]) {
      expect(prompt).not.toContain(PLAYBOOKS['gstr-3b']);
      expect(prompt).not.toContain(PLAYBOOKS['gstr-1']);
      expect(prompt).not.toContain('Your playbook');
    }
    expect(listMemoriesForPrompt).not.toHaveBeenCalledWith(lead, expect.objectContaining({ agentId: expect.anything() }));
  });
});
