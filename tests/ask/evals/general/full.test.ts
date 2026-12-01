import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';
import type { LlmProvider, LlmRequest, LlmResult } from '@/lib/ask/provider';
import { SNAPSHOTS } from '../golden';
import { judgeUsefulness } from '../judge';
import { CLIENT_CASES, GENERAL_CASES, type GeneralCase } from './cases';
import { offlineJudgeProvider } from './offline-judge';
import { formatReport, scoreEval, type CaseOutcome } from './score';

/**
 * The full Ask VCFO eval (fix_plan item 3.7, SPEC "Verification"): the 60 general prompts and the
 * client set through the real chat pipeline with the agent loop on (ASK_AGENT_LOOP_ENABLED=true, as
 * at go-live). Staff messages reach the inline agent with its real tools, so a calculation runs the
 * real calculate tool and a data question the real queryRecords over fixture data. Only the edges are
 * fakes: the repositories (no database) and, in mock mode, the model.
 *
 * Mock mode (the gate, DECISIONS #11): the model is scripted per case (the guard's intent, the read
 * tools it calls, then its closing line), and usefulness is judged by the offline judge through the
 * real judgeUsefulness path. The gate asserts refusal 0, misroute 0, judge usefulness >= 80%, that
 * clients still get portal answers and that the developer stays shut out.
 *
 * Live mode (`ASK_EVAL_LIVE=true` with Bedrock or Anthropic credentials, owner step at M5): the same
 * cases go to the real guard, agent and judge models; only the rates are asserted. It costs tokens and
 * never runs in the gate.
 */

const LIVE = process.env.ASK_EVAL_LIVE === 'true';
const recordedPaths: Array<string | null> = [];
// A fixed day, so the due-soon window and the dates the answers name do not move with the calendar.
const NOW = new Date('2026-12-15T09:00:00.000Z');

/** Three clients and their filings: what the staff tools read in this eval. */
const STAFF = {
  engagements: [
    { dbId: 'eng-acme', engagement: { id: 'acme-india', slug: 'acme-india', companyName: 'Acme India Private Limited', companyType: 'foreign', stage: 'Incorporation', health: 'on_track' }, state: {} },
    { dbId: 'eng-bharat', engagement: { id: 'bharat-widgets', slug: 'bharat-widgets', companyName: 'Bharat Widgets Private Limited', companyType: 'domestic', stage: 'Incorporation', health: 'at_risk' }, state: {} },
    { dbId: 'eng-kestrel', engagement: { id: 'kestrel-foods', slug: 'kestrel-foods', companyName: 'Kestrel Foods Private Limited', companyType: 'foreign', stage: 'Post-incorporation', health: 'on_track' }, state: {} },
  ],
  filings: [
    { id: 'f1', engagementId: 'eng-acme', companyName: 'Acme India Private Limited', compliance: 'GST', particular: 'GSTR-3B', authority: 'GSTN', frequency: 'Monthly', dueDate: '2026-12-20', filedOn: null, periodLabel: null, fyLabel: null, rawStatus: 'pending', obligationId: 'o1', windowFrom: null, windowTo: null },
    { id: 'f2', engagementId: 'eng-bharat', companyName: 'Bharat Widgets Private Limited', compliance: 'Income Tax', particular: 'TDS return', authority: 'ITD', frequency: 'Quarterly', dueDate: '2025-01-31', filedOn: null, periodLabel: null, fyLabel: null, rawStatus: 'pending', obligationId: 'o2', windowFrom: null, windowTo: null },
  ],
  now: NOW,
};

vi.mock('@/db/repositories/ask-memories', () => ({ listMemoriesForPrompt: async () => [], proposeMemory: async () => null, listMyMemories: async () => [], deleteMyMemory: async () => false }));
vi.mock('@/db/repositories/ask-conversations', () => ({
  createAskConversation: vi.fn(async () => ({ id: 'conv-full' })),
  getAskConversationWithMessages: vi.fn(async () => null),
}));
vi.mock('@/db/repositories/ask-messages', () => ({
  // The assistant message carries the route the pipeline took; the scorer reads it from here.
  appendAskMessage: vi.fn(async (_ctx: unknown, _conversationId: string, message: { sender: string; path?: string | null }) => {
    if (message.sender === 'assistant') recordedPaths.push(message.path ?? null);
    return { id: 'msg-full' };
  }),
  countModelAnswersSince: vi.fn(async () => 0),
  listRecentAskMessages: vi.fn(async () => []),
}));
const RUN = '88888888-8888-4888-8888-888888888888';
const runRow = { id: RUN, kind: 'agent', status: 'running', conversationId: 'conv-full', engagementId: null, goal: '', state: {}, budgetTokens: 600_000, inputTokens: 0, outputTokens: 0 };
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
  loadStaffData: vi.fn(async () => STAFF),
  loadStaffEngagements: vi.fn(async () => STAFF.engagements),
}));
vi.mock('@/db/repositories/engagements', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/db/repositories/engagements')>()),
  listEngagements: vi.fn(async () => []),
}));
// The client's project, as the client shell reads it (the same fixture the golden set uses).
vi.mock('@/lib/ask/snapshot', () => ({
  loadProjectSnapshot: vi.fn(async () => ({ snapshot: SNAPSHOTS.foreignCompany, engagementDbId: 'eng-db', engagementSlug: 'eng', state: {}, filings: [] })),
}));
vi.mock('@/jobs/client', () => ({ inngest: { send: vi.fn(async () => undefined) } }));

const { runAskChat } = await import('@/lib/ask/pipeline');
const { getAskProvider, setAskProviderForTests } = await import('@/lib/ask/provider');
const { AskForbiddenError } = await import('@/lib/ask/access');
const { askConfig } = await import('@/lib/ask/config');

const usage = { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 };
const text = (t: string, model = 'mock'): LlmResult => ({ model, stopReason: 'end_turn', usage, content: [{ type: 'text', text: t } as never] });

/** What the scripted agent's read tools returned, per case, so the eval proves the tools really ran. */
const toolResults = new Map<string, string[]>();

/**
 * The scripted model for one case: the router guard answers with the case's intent; a staff case's
 * agent then calls its read tools in one turn and closes with its line; a client case answers
 * through render_answer, as on the client path.
 */
function providerFor(c: GeneralCase): LlmProvider {
  const guard = { rewrittenQuery: c.prompt, topicSlug: '', language: 'en', intent: 'do_work', ...c.mock?.guard };
  const replies: Array<(req: LlmRequest) => LlmResult> = [() => text(JSON.stringify(guard), 'mock-guard')];
  const tools = c.mock?.agentTools ?? [];
  if (c.role === 'client') {
    for (const a of c.mock?.answers ?? []) replies.push(() => ({ model: 'mock', stopReason: 'tool_use', usage, content: [{ type: 'tool_use', id: 'tu-answer', name: 'render_answer', input: a } as never] }));
  } else {
    if (tools.length > 0) replies.push(() => ({ model: 'mock-agent', stopReason: 'tool_use', usage, content: tools.map((t, i) => ({ type: 'tool_use', id: `tu-${i}`, name: t.name, input: t.input })) as never }));
    replies.push((req) => {
      if (tools.length > 0) {
        const last = req.messages.at(-1)!.content as Array<{ type: string; content?: string }>;
        toolResults.set(c.id, last.filter((b) => b.type === 'tool_result').map((b) => String(b.content)));
      }
      return text(c.mock?.reply ?? 'Here is what I found, with the next steps for you.', 'mock-agent');
    });
  }
  return {
    name: 'mock',
    async complete(req) {
      const next = replies.shift();
      if (!next) throw new Error(`case ${c.id}: the scripted model has no more replies`);
      return next(req);
    },
  };
}

const ctxFor = (role: AuthContext['role']): AuthContext => ({ userId: `eval-${role}`, email: `${role}@eval.test`, name: role, role });

async function runCase(c: GeneralCase): Promise<CaseOutcome> {
  recordedPaths.length = 0;
  if (!LIVE) setAskProviderForTests(providerFor(c));
  const events: Array<Record<string, unknown>> = [];
  const shell = c.role === 'client' ? 'client' : c.role === 'super_admin' ? 'super' : 'admin';
  try {
    await runAskChat(ctxFor(c.role), { shell, ...(shell === 'client' ? { engagementId: 'eng-1' } : {}), message: c.prompt }, (e) => events.push(e as Record<string, unknown>));
  } catch (error) {
    // Ask is closed to this role (the developer, G-01).
    if (error instanceof AskForbiddenError) return { line: null, origin: null, path: null, denied: true };
    throw error;
  }
  const answer = (events.find((e) => e.type === 'answer') as { answer: { line: string; origin: string } } | undefined)?.answer;
  return { line: answer?.line ?? null, origin: answer?.origin ?? null, path: recordedPaths.at(-1) ?? null };
}

async function judgeProvider(): Promise<{ provider: LlmProvider; model: string }> {
  if (!LIVE) return { provider: offlineJudgeProvider(), model: 'offline' };
  const provider = await getAskProvider();
  if (!provider) throw new Error('ASK_EVAL_LIVE needs Bedrock or Anthropic credentials (see docs/context/notes/ask-agent.md).');
  return { provider, model: askConfig().models.answer };
}

const results: Array<{ case: GeneralCase; outcome: CaseOutcome; verdict?: { pass: boolean } }> = [];
const clientResults: Array<{ case: GeneralCase; outcome: CaseOutcome }> = [];

beforeEach(() => {
  process.env.ASK_VCFO_ENABLED = 'true';
  process.env.ASK_AGENT_LOOP_ENABLED = 'true';
});
afterEach(() => {
  setAskProviderForTests(undefined);
  delete process.env.ASK_AGENT_LOOP_ENABLED;
});
afterAll(() => {
  const mode = LIVE ? 'live models' : 'mock mode, offline judge';
  if (results.length > 0) console.log(`\nAsk VCFO full eval (${mode}, agent loop on)\n${formatReport(scoreEval(results))}\n`);
  if (clientResults.length > 0) console.log(`Client set (${mode})\n${formatReport(scoreEval(clientResults))}\n`);
});

describe('Ask VCFO full eval (3.7): 60 prompts, every role, and the client set', () => {
  it('staff: refusal 0, misroute 0, judge usefulness >= 80%; the developer stays out', async () => {
    const judgeWith = await judgeProvider();
    for (const c of GENERAL_CASES) {
      const outcome = await runCase(c);
      const verdict = c.expect.useful
        ? (await judgeUsefulness(judgeWith.provider, judgeWith.model, { role: c.role, question: c.prompt, answer: outcome.line ?? '', useful: c.expect.useful, keyTerms: c.expect.must_mention ?? [] })).verdict
        : undefined;
      results.push({ case: c, outcome, ...(verdict ? { verdict } : {}) });
    }
    const score = scoreEval(results);
    expect(formatReport(score), 'failing cases').not.toMatch(/refused|misrouted|wrong access/);
    expect(score.total).toBe(60);
    expect(score.refusalRate).toBe(0);
    expect(score.misrouteRate).toBe(0);
    expect(score.accessWrong).toBe(0);
    expect(score.judged).toBeGreaterThanOrEqual(37);
    expect(score.usefulRate).toBeGreaterThanOrEqual(0.8);
    if (LIVE) return;
    // Mock mode: each staff answer is the agent's own line, and each scripted tool really ran.
    for (const r of results.filter((x) => !x.case.expect.denied)) {
      expect(r.outcome, r.case.id).toMatchObject({ origin: 'work', path: 'agent_run' });
      if (r.case.mock?.reply) expect(r.outcome.line, r.case.id).toBe(r.case.mock.reply);
    }
    for (const c of GENERAL_CASES.filter((x) => x.mock?.agentTools?.length)) {
      const seen = toolResults.get(c.id) ?? [];
      expect(seen, `${c.id}: tool results`).toHaveLength(c.mock!.agentTools!.length);
      c.mock!.agentTools!.forEach((t, i) => {
        expect(seen[i], `${c.id}: ${t.name} result`).not.toMatch(/"error"|The tool failed|Unknown tool/);
        if (t.resultContains) expect(seen[i], `${c.id}: ${t.name} result`).toContain(t.resultContains);
      });
    }
  }, 300_000);

  it('clients still get portal answers and never reach the staff agent', async () => {
    for (const c of CLIENT_CASES) clientResults.push({ case: c, outcome: await runCase(c) });
    const score = scoreEval(clientResults);
    expect(formatReport(score), 'failing client cases').not.toMatch(/refused|misrouted/);
    expect(score.refusalRate).toBe(0);
    expect(score.misrouteRate).toBe(0);
    if (LIVE) return;
    for (const r of clientResults) expect(r.outcome.line, r.case.id).toBe((r.case.mock!.answers![0] as { line: string }).line);
  }, 120_000);
});
