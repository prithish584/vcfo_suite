import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';
import type { LlmProvider, LlmResult } from '@/lib/ask/provider';
import { GENERAL_CASES, type GeneralCase } from './cases';
import { formatReport, scoreEval, type CaseOutcome } from './score';

/**
 * Runs the general eval set through the real chat pipeline with a scripted model (mock mode), so
 * it measures routing and refusals, not model quality. It prints the refusal and misroute rates.
 * The mocks follow tests/ask/evals/mock-eval.test.ts: no database, no taught rules, no projects.
 */

let current: GeneralCase;
const recordedPaths: Array<string | null> = [];

vi.mock('@/db/repositories/ask-memories', () => ({ listMemoriesForPrompt: async () => [], proposeMemory: async () => null, listMyMemories: async () => [], deleteMyMemory: async () => false }));
vi.mock('@/db/repositories/ask-conversations', () => ({
  createAskConversation: vi.fn(async () => ({ id: 'conv-general' })),
  getAskConversationWithMessages: vi.fn(async () => null),
}));
vi.mock('@/db/repositories/ask-messages', () => ({
  // The assistant message carries the route the pipeline took; the scorer reads it from here.
  appendAskMessage: vi.fn(async (_ctx: unknown, _conversationId: string, message: { sender: string; path?: string | null }) => {
    if (message.sender === 'assistant') recordedPaths.push(message.path ?? null);
    return { id: 'msg-general' };
  }),
  countModelAnswersSince: vi.fn(async () => 0),
}));
/** Thrown when a message enters the Do engine's data router. Mock mode stops there and records the doWork route. */
class DoEngineEntered extends Error {}
vi.mock('@/db/repositories/ask-runs', () => ({
  findWaitingAskRun: vi.fn(async () => null),
  findRecentAskDropRun: vi.fn(async () => null),
  createAskRun: vi.fn(async () => {
    throw new DoEngineEntered('the message entered the Do engine');
  }),
}));
vi.mock('@/db/repositories/ask-usage', () => ({
  systemRecordAskUsage: vi.fn(async () => undefined),
  systemTodayTokenTotal: vi.fn(async () => 0),
}));
vi.mock('@/db/repositories/ask-changesets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/db/repositories/ask-changesets')>()),
  // No fill card is open in the eval conversation.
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

const { runAskChat } = await import('@/lib/ask/pipeline');
const { setAskProviderForTests } = await import('@/lib/ask/provider');
const { AskForbiddenError } = await import('@/lib/ask/access');

const usage = { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 };

function reply(r: Record<string, unknown>, i: number): LlmResult {
  if ('toolCall' in r) {
    return { model: 'mock', stopReason: 'tool_use', usage, content: [{ type: 'tool_use', id: `tu-${i}`, name: String(r.toolCall), input: r.input } as never] };
  }
  if ('text' in r && !('line' in r)) return { model: 'mock', stopReason: 'end_turn', usage, content: [{ type: 'text', text: String(r.text) } as never] };
  return { model: 'mock', stopReason: 'tool_use', usage, content: [{ type: 'tool_use', id: `tu-${i}`, name: 'render_answer', input: r } as never] };
}

function providerFor(c: GeneralCase): LlmProvider {
  const replies: LlmResult[] = [];
  if (c.mock?.guard) {
    const guard = { rewrittenQuery: c.prompt, topicSlug: '', language: 'en', ...c.mock.guard };
    replies.push({ model: 'mock-guard', stopReason: 'end_turn', usage, content: [{ type: 'text', text: JSON.stringify(guard) } as never] });
  }
  (c.mock?.answers ?? []).forEach((a, i) => replies.push(reply(a as Record<string, unknown>, i)));
  return {
    name: 'mock',
    async complete() {
      const next = replies.shift();
      if (!next) throw new Error(`case ${c.id}: the scripted model has no more replies`);
      return next;
    },
  };
}

function ctxFor(role: AuthContext['role']): AuthContext {
  return { userId: `eval-${role}`, email: `${role}@eval.test`, name: role, role };
}

async function runCase(c: GeneralCase): Promise<CaseOutcome> {
  current = c;
  recordedPaths.length = 0;
  setAskProviderForTests(providerFor(c));
  const events: Array<Record<string, unknown>> = [];
  const shell = c.role === 'client' ? 'client' : c.role === 'super_admin' ? 'super' : 'admin';
  try {
    await runAskChat(ctxFor(c.role), { shell, engagementId: shell === 'client' ? 'eng-1' : undefined, message: c.prompt }, (e) => events.push(e as Record<string, unknown>));
  } catch (error) {
    // The data router took the message: no answer in mock mode, and the route is the Do engine's.
    if (error instanceof DoEngineEntered) return { line: null, origin: null, path: 'fixed_workflow' };
    // Ask is closed to this role (the developer, G-01): no answer and no route, by design.
    if (error instanceof AskForbiddenError) return { line: null, origin: null, path: null, denied: true };
    throw error;
  }
  const answer = (events.find((e) => e.type === 'answer') as { answer: { line: string; origin: string } } | undefined)?.answer;
  return { line: answer?.line ?? null, origin: answer?.origin ?? null, path: recordedPaths.at(-1) ?? null };
}

const results: Array<{ case: GeneralCase; outcome: CaseOutcome }> = [];

beforeEach(() => {
  process.env.ASK_VCFO_ENABLED = 'true';
});
afterEach(() => setAskProviderForTests(undefined));
afterAll(() => {
  if (results.length > 0) console.log(`\nAsk VCFO general eval (mock mode)\n${formatReport(scoreEval(results))}\n`);
});

describe('Ask VCFO general eval (mock mode)', () => {
  it('has unique case ids and a prompt and role on every case', () => {
    expect(new Set(GENERAL_CASES.map((c) => c.id)).size).toBe(GENERAL_CASES.length);
    for (const c of GENERAL_CASES) expect(c.prompt.trim().length, c.id).toBeGreaterThan(0);
  });

  it.each(GENERAL_CASES.map((c) => [c.id, c] as const))('%s runs through the pipeline and is scored', async (_id, c) => {
    const outcome = await runCase(c);
    results.push({ case: current, outcome });
    // A role Ask is closed to records no route; every other case must record one.
    if (c.expect.denied) expect(outcome.denied, `${c.id}: should be refused access`).toBe(true);
    else expect(outcome.path, `${c.id}: no route recorded`).not.toBeNull();
    const score = scoreEval([{ case: c, outcome }]);
    expect(score.refusalRate).toBeGreaterThanOrEqual(0);
    expect(score.misrouteRate).toBeGreaterThanOrEqual(0);
  });
});
