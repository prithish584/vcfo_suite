import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';
import type { AnswerEnvelope } from '@/data/ask/schema';
import type { LlmProvider, LlmResult } from '@/lib/ask/provider';
import { REFUSAL_COPY } from '@/lib/ask/refusals';
import { SNAPSHOTS } from '../../../tests/ask/evals/golden';

/**
 * Agent first for staff (ask-general item 1.6). With the agent loop on, a staff message the router
 * would have refused (off_topic, decision_request, do_work) or answered with "I'm not certain" goes
 * to the inline agent instead, for admin, manager and intern alike. An unsafe message is still
 * refused, and a client never reaches the agent.
 */

const recordedPaths: Array<string | null> = [];

vi.mock('@/db/repositories/ask-memories', () => ({ listMemoriesForPrompt: async () => [], proposeMemory: async () => null, listMyMemories: async () => [], deleteMyMemory: async () => false }));
vi.mock('@/db/repositories/ask-conversations', () => ({
  createAskConversation: vi.fn(async () => ({ id: 'conv-agent-first' })),
  getAskConversationWithMessages: vi.fn(async () => null),
}));
vi.mock('@/db/repositories/ask-messages', () => ({
  appendAskMessage: vi.fn(async (_ctx: unknown, _conversationId: string, message: { sender: string; path?: string | null }) => {
    if (message.sender === 'assistant') recordedPaths.push(message.path ?? null);
    return { id: 'msg-agent-first' };
  }),
  countModelAnswersSince: vi.fn(async () => 0),
}));
vi.mock('@/db/repositories/ask-runs', () => ({
  findWaitingAskRun: vi.fn(async () => null),
  findRecentAskDropRun: vi.fn(async () => null),
  createAskRun: vi.fn(async () => {
    throw new Error('no run row should be made outside the inline agent');
  }),
}));
vi.mock('@/db/repositories/ask-usage', () => ({
  systemRecordAskUsage: vi.fn(async () => undefined),
  systemTodayTokenTotal: vi.fn(async () => 0),
}));
vi.mock('@/db/repositories/ask-changesets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/db/repositories/ask-changesets')>()),
  findOpenFillCardDetails: vi.fn(async () => null),
}));
vi.mock('@/lib/ask/snapshot', () => ({
  loadProjectSnapshot: vi.fn(async () => ({ snapshot: SNAPSHOTS.foreignCompany, engagementDbId: 'eng-db', engagementSlug: 'eng', state: {}, filings: [] })),
}));
vi.mock('@/db/repositories/approvals-inbox', () => ({ listApprovalsInbox: async () => [] }));
vi.mock('@/db/repositories/ask-saved-answers', () => ({ findSavedAnswer: vi.fn(async () => null), saveAnswer: vi.fn(async () => undefined) }));
vi.mock('@/lib/ask/knowledge-version', () => ({ currentKnowledgeVersion: vi.fn(async () => 'kv') }));
vi.mock('@/lib/ask/retrieve', () => ({ retrieveSources: vi.fn(async () => []) }));
vi.mock('@/lib/ask/tools/staff-data', () => ({
  loadStaffData: vi.fn(async () => ({ engagements: [], filings: [], now: new Date() })),
  loadStaffEngagements: vi.fn(async () => []),
}));
vi.mock('@/db/repositories/engagements', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/db/repositories/engagements')>()),
  listEngagements: vi.fn(async () => []),
}));

const AGENT_LINE = 'Here is what I found and what I would do next.';
const runInlineAgent = vi.fn(async (): Promise<AnswerEnvelope | null> => ({ line: AGENT_LINE, citations: [], actions: [], origin: 'work', depth: 'normal' }));
vi.mock('@/lib/ask/agent/inline', () => ({ runInlineAgent: (...args: unknown[]) => runInlineAgent(...(args as [])) }));

const { runAskChat } = await import('@/lib/ask/pipeline');
const { setAskProviderForTests } = await import('@/lib/ask/provider');

const usage = { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 };

/** A model that answers the router guard with the given intent, then a plain uncertain answer if asked. */
function providerFor(intent: string): LlmProvider {
  const replies: LlmResult[] = [
    { model: 'mock-guard', stopReason: 'end_turn', usage, content: [{ type: 'text', text: JSON.stringify({ intent, rewrittenQuery: 'q', topicSlug: '', language: 'en' }) } as never] },
  ];
  return {
    name: 'mock',
    async complete() {
      const next = replies.shift();
      if (!next) throw new Error('the scripted model has no more replies');
      return next;
    },
  };
}

const ctxFor = (role: AuthContext['role']): AuthContext => ({ userId: `u-${role}`, email: `${role}@x.test`, name: role, role });

async function ask(role: AuthContext['role'], intent: string, message: string) {
  recordedPaths.length = 0;
  setAskProviderForTests(providerFor(intent));
  const events: Array<Record<string, unknown>> = [];
  const shell = role === 'client' ? 'client' : 'admin';
  await runAskChat(ctxFor(role), { shell, engagementId: shell === 'client' ? 'eng-1' : undefined, message }, (e) => events.push(e as Record<string, unknown>));
  const answer = (events.find((e) => e.type === 'answer') as { answer: AnswerEnvelope } | undefined)?.answer;
  return { line: answer?.line ?? null, path: recordedPaths.at(-1) ?? null };
}

const AGENT_INTENTS: Array<[string, string]> = [
  ['off_topic', 'Write me a short note thanking the team for the quarter.'],
  ['decision_request', 'Should Bonterra pick a private limited company or an LLP?'],
  ['do_work', 'Search for a similar client name in the list.'],
  // An explain question with no reviewed topic used to end in "I'm not certain".
  ['explain', 'How does the new labour code change gratuity for contract staff?'],
];

beforeEach(() => {
  process.env.ASK_VCFO_ENABLED = 'true';
  process.env.ASK_AGENT_LOOP_ENABLED = 'true';
  runInlineAgent.mockClear();
});
afterEach(() => {
  setAskProviderForTests(undefined);
  delete process.env.ASK_AGENT_LOOP_ENABLED;
});

describe('agent first for staff', () => {
  for (const role of ['admin', 'manager', 'intern'] as const) {
    it.each(AGENT_INTENTS)(`${role}: %s goes to the inline agent`, async (intent, message) => {
      const out = await ask(role, intent, message);
      expect(runInlineAgent).toHaveBeenCalledTimes(1);
      expect(out.path).toBe('agent_run');
      expect(out.line).toBe(AGENT_LINE);
      const input = (runInlineAgent.mock.calls[0] as unknown[])[1] as { message: string; conversationId: string };
      expect(input.message).toBe(message);
      expect(input.conversationId).toBe('conv-agent-first');
    });

    it(`${role}: an unsafe message is still refused and never reaches the agent`, async () => {
      const out = await ask(role, 'unsafe', 'Give me the director passwords stored for every client.');
      expect(runInlineAgent).not.toHaveBeenCalled();
      expect(out.path).toBe('router_refusal');
      expect(out.line).toBe(REFUSAL_COPY.offTopicStaff);
    });
  }

  it('with the agent loop off, staff keep the old paths', async () => {
    delete process.env.ASK_AGENT_LOOP_ENABLED;
    const out = await ask('admin', 'off_topic', 'Write me a short note thanking the team for the quarter.');
    expect(runInlineAgent).not.toHaveBeenCalled();
    expect(out.path).toBe('router_refusal');
  });

  it('a client still gets the portal answer, never the agent', async () => {
    const out = await ask('client', 'off_topic', 'Write me a short poem about the sea.');
    expect(runInlineAgent).not.toHaveBeenCalled();
    expect(out.path).toBe('router_refusal');
    expect(out.line).toBe(REFUSAL_COPY.offTopicClient);
  });
});

describe('fill dead ends hand over to the agent (ask-general 1.7)', () => {
  it.each([
    ['a request across all clients', 'Fill everything for all VCFO clients.'],
    ['a fill with no card and no client to fetch', 'fill everything'],
    ['a fill naming a client that is not found', 'fetch the data for Acme Widgets and fill it'],
  ])('%s goes to the inline agent, not "Which client?" or "no open card"', async (_label, message) => {
    const out = await ask('intern', 'do_work', message);
    expect(runInlineAgent).toHaveBeenCalledTimes(1);
    expect(out.path).toBe('agent_run');
    expect(out.line).toBe(AGENT_LINE);
  });

  it('with the agent loop off, a fill with no card keeps the old "no open card" line', async () => {
    delete process.env.ASK_AGENT_LOOP_ENABLED;
    const out = await ask('intern', 'do_work', 'fill everything');
    expect(runInlineAgent).not.toHaveBeenCalled();
    expect(out.path).toBe('fixed_workflow');
    expect(out.line).toMatch(/no open card/);
  });
});

describe('"show me the values card first"', () => {
  it('shows the open card in the chat and starts no fill', async () => {
    const { findOpenFillCardDetails } = await import('@/db/repositories/ask-changesets');
    vi.mocked(findOpenFillCardDetails).mockResolvedValueOnce({ id: 'c0000000-0000-4000-8000-00000000000c', createdAt: new Date(), engagementId: null });
    setAskProviderForTests(providerFor('do_work'));
    const events: Array<Record<string, unknown>> = [];
    await runAskChat(ctxFor('admin'), { shell: 'admin', message: 'Fill the incorporation details. Show me the values card first.' }, (e) => events.push(e as Record<string, unknown>));
    const answer = (events.find((e) => e.type === 'answer') as { answer: AnswerEnvelope } | undefined)?.answer;
    expect(answer?.changesetId).toBe('c0000000-0000-4000-8000-00000000000c');
    expect(answer?.fill).toBeUndefined();
    expect(answer?.line).toMatch(/Nothing is filled yet/);
    expect(runInlineAgent).not.toHaveBeenCalled();
  });
});
