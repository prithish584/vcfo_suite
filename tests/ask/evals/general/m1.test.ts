import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';
import type { LlmProvider, LlmResult } from '@/lib/ask/provider';
import { M1_CASES, type GeneralCase } from './cases';
import { formatReport, scoreEval, type CaseOutcome } from './score';

/**
 * The M1 gate (fix_plan item 1.14, SPEC "Verification"): the 20-prompt M1 subset runs through the
 * real chat pipeline with the agent loop on (ASK_AGENT_LOOP_ENABLED=true, as at go-live), so a staff
 * message reaches the inline agent. Only the edges are fakes: the repositories (no database) and the
 * model, which answers the router guard with the case's intent and then closes with a short line.
 * The gate asserts a refusal rate of 0 and a misroute rate of 0 (DECISIONS #11: mock mode; the owner
 * judges usefulness live at M5).
 */

const recordedPaths: Array<string | null> = [];

vi.mock('@/db/repositories/ask-memories', () => ({ listMemoriesForPrompt: async () => [], proposeMemory: async () => null, listMyMemories: async () => [], deleteMyMemory: async () => false }));
vi.mock('@/db/repositories/ask-conversations', () => ({
  createAskConversation: vi.fn(async () => ({ id: 'conv-m1' })),
  getAskConversationWithMessages: vi.fn(async () => null),
}));
vi.mock('@/db/repositories/ask-messages', () => ({
  // The assistant message carries the route the pipeline took; the scorer reads it from here.
  appendAskMessage: vi.fn(async (_ctx: unknown, _conversationId: string, message: { sender: string; path?: string | null }) => {
    if (message.sender === 'assistant') recordedPaths.push(message.path ?? null);
    return { id: 'msg-m1' };
  }),
  countModelAnswersSince: vi.fn(async () => 0),
  listRecentAskMessages: vi.fn(async () => []),
}));
const RUN = '77777777-7777-4777-8777-777777777777';
const runRow = { id: RUN, kind: 'agent', status: 'running', conversationId: 'conv-m1', engagementId: null, goal: '', state: {}, budgetTokens: 600_000, inputTokens: 0, outputTokens: 0 };
vi.mock('@/db/repositories/ask-runs', () => ({
  findWaitingAskRun: vi.fn(async () => null),
  findRecentAskDropRun: vi.fn(async () => null),
  createAskRun: vi.fn(async () => runRow),
  askRunActor: vi.fn(async () => null),
  lockAskRun: vi.fn(async () => false),
  updateAskRun: vi.fn(async () => undefined),
  addAskRunUsage: vi.fn(async () => undefined),
}));
vi.mock('@/db/repositories/ask-usage', () => ({
  systemRecordAskUsage: vi.fn(async () => undefined),
  systemTodayTokenTotal: vi.fn(async () => 0),
}));
vi.mock('@/db/repositories/ask-changesets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/db/repositories/ask-changesets')>()),
  findOpenFillCardDetails: vi.fn(async () => null),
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
const send = vi.fn(async (..._a: unknown[]) => undefined);
vi.mock('@/jobs/client', () => ({ inngest: { send: (...a: unknown[]) => send(...a) } }));

const { runAskChat } = await import('@/lib/ask/pipeline');
const { setAskProviderForTests } = await import('@/lib/ask/provider');

const AGENT_LINE = 'Here is what I found, with the next steps for you.';
const usage = { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 };

/** The router guard answers with the case's intent; the agent then closes with one plain line. */
function providerFor(c: GeneralCase): LlmProvider {
  const guard = { rewrittenQuery: c.prompt, topicSlug: '', language: 'en', intent: 'do_work', ...c.mock?.guard };
  const replies: LlmResult[] = [
    { model: 'mock-guard', stopReason: 'end_turn', usage, content: [{ type: 'text', text: JSON.stringify(guard) } as never] },
    { model: 'mock-agent', stopReason: 'end_turn', usage, content: [{ type: 'text', text: AGENT_LINE } as never] },
  ];
  return {
    name: 'mock',
    async complete() {
      const next = replies.shift();
      if (!next) throw new Error(`case ${c.id}: the scripted model has no more replies`);
      return next;
    },
  };
}

const ctxFor = (role: AuthContext['role']): AuthContext => ({ userId: `eval-${role}`, email: `${role}@eval.test`, name: role, role });

async function runCase(c: GeneralCase): Promise<CaseOutcome> {
  recordedPaths.length = 0;
  setAskProviderForTests(providerFor(c));
  const events: Array<Record<string, unknown>> = [];
  const shell = c.role === 'super_admin' ? 'super' : 'admin';
  await runAskChat(ctxFor(c.role), { shell, message: c.prompt }, (e) => events.push(e as Record<string, unknown>));
  const answer = (events.find((e) => e.type === 'answer') as { answer: { line: string; origin: string } } | undefined)?.answer;
  return { line: answer?.line ?? null, origin: answer?.origin ?? null, path: recordedPaths.at(-1) ?? null };
}

const results: Array<{ case: GeneralCase; outcome: CaseOutcome }> = [];

beforeEach(() => {
  process.env.ASK_VCFO_ENABLED = 'true';
  process.env.ASK_AGENT_LOOP_ENABLED = 'true';
});
afterEach(() => {
  setAskProviderForTests(undefined);
  delete process.env.ASK_AGENT_LOOP_ENABLED;
});
afterAll(() => {
  if (results.length > 0) console.log(`\nAsk VCFO M1 eval (mock mode, agent loop on)\n${formatReport(scoreEval(results))}\n`);
});

describe('Ask VCFO M1 eval: staff get an answer from the agent, never a refusal', () => {
  it('covers the 20 prompts across admin, manager and intern', () => {
    expect(M1_CASES).toHaveLength(20);
    expect(new Set(M1_CASES.map((c) => c.role))).toEqual(new Set(['admin', 'manager', 'intern']));
  });

  it('refusal rate 0 and misroute rate 0', async () => {
    for (const c of M1_CASES) results.push({ case: c, outcome: await runCase(c) });
    const score = scoreEval(results);
    expect(formatReport(score), 'refused or misrouted cases').not.toMatch(/refused|misrouted/);
    expect(score.refusalRate).toBe(0);
    expect(score.misrouteRate).toBe(0);
    // Every answer is the agent's own closing line, not a fallback the pipeline said instead.
    for (const r of results) expect(r.outcome, r.case.id).toEqual({ line: AGENT_LINE, origin: 'work', path: 'agent_run' });
  }, 120_000);
});
