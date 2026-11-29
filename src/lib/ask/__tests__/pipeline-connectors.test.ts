import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';
import type { LlmProvider, LlmRequest, LlmResult } from '@/lib/ask/provider';

/**
 * The Phase 3 connector reads on the answer path, one question per family, with a scripted model:
 * the model calls the connector tool, and the answer carries the card code drew from the tool's
 * own result. The tools' executors are stubbed (their own tests cover the reads), so this checks
 * the wiring: offered to staff, run as the person, drawn by the right template, never in the client
 * shell, and the mail reads only behind OUTLOOK_MAIL_READ_ENABLED.
 */

const appendAskMessage = vi.fn();
vi.mock('@/db/repositories/ask-memories', () => ({ listMemoriesForPrompt: async () => [], proposeMemory: async () => null, listMyMemories: async () => [], deleteMyMemory: async () => false }));
vi.mock('@/db/repositories/ask-conversations', () => ({
  createAskConversation: vi.fn(async () => ({ id: 'conv-1' })),
  getAskConversationWithMessages: vi.fn(async () => null),
}));
vi.mock('@/db/repositories/ask-messages', () => ({
  appendAskMessage: (...a: unknown[]) => appendAskMessage(...a),
  countModelAnswersSince: vi.fn(async () => 0),
}));
vi.mock('@/db/repositories/ask-runs', () => ({ findWaitingAskRun: vi.fn(async () => null), findRecentAskDropRun: vi.fn(async () => null) }));
vi.mock('@/db/repositories/ask-usage', () => ({ systemRecordAskUsage: vi.fn(async () => undefined), systemTodayTokenTotal: vi.fn(async () => 0) }));
vi.mock('@/lib/ask/snapshot', () => ({
  loadProjectSnapshot: vi.fn(async () => ({
    snapshot: { companyName: 'Beta Pvt Ltd', legalForm: 'company', residency: 'domestic', hasForeignParent: false, currentPhase: 'x', completedStepCount: 1, totalActiveSteps: 2, incorporated: true },
    engagementDbId: 'b',
    engagementSlug: 'b',
    state: {},
    filings: [],
  })),
}));
vi.mock('@/db/repositories/ask-saved-answers', () => ({ findSavedAnswer: vi.fn(async () => null), saveAnswer: vi.fn(async () => undefined) }));
vi.mock('@/lib/ask/knowledge-version', () => ({ currentKnowledgeVersion: vi.fn(async () => 'kv') }));
vi.mock('@/lib/ask/retrieve', () => ({ retrieveSources: vi.fn(async () => []) }));
vi.mock('@/lib/ask/tools/staff-data', () => ({
  loadStaffData: vi.fn(async () => ({ engagements: [], filings: [], now: new Date('2026-11-29T04:00:00Z') })),
  loadStaffEngagements: vi.fn(async () => []),
}));
vi.mock('@/db/repositories/engagements', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/db/repositories/engagements')>()),
  listEngagements: vi.fn(async () => []),
}));

const { runAskChat } = await import('@/lib/ask/pipeline');
const { setAskProviderForTests } = await import('@/lib/ask/provider');
const { CONNECTOR_TOOLS } = await import('@/lib/ask/tools/connectors');

const ctx = (role: AuthContext['role']): AuthContext => ({ userId: `user-${role}`, email: `${role}@x.test`, name: role, role });
const usage = { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 };
const toolUse = (name: string, input: unknown): LlmResult => ({ model: 'mock', stopReason: 'tool_use', usage, content: [{ type: 'tool_use', id: `tu-${name}`, name, input } as never] });
const guard = (intent: string): LlmResult => ({
  model: 'mock-guard',
  stopReason: 'end_turn',
  usage,
  content: [{ type: 'text', text: JSON.stringify({ intent, rewrittenQuery: 'q', topicSlug: '', language: 'en' }) } as never],
});

function mockProvider(replies: LlmResult[]): LlmProvider & { calls: LlmRequest[] } {
  const calls: LlmRequest[] = [];
  return {
    name: 'mock',
    calls,
    async complete(req) {
      calls.push({ ...req, messages: [...req.messages] });
      const next = replies.shift();
      if (!next) throw new Error('unexpected provider call');
      return next;
    },
  };
}

type Block = { type: string; title?: string; items?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>> };

/** One question: the model calls `tool`, then writes a line with no blocks of its own. */
async function ask(message: string, tool: string, input: Record<string, unknown>, result: unknown, role: AuthContext['role'] = 'manager') {
  const run = vi.spyOn(CONNECTOR_TOOLS[tool]!, 'run').mockResolvedValue(result);
  const provider = mockProvider([guard('ops_query'), toolUse(tool, input), toolUse('render_answer', { line: 'Here it is.', citations: [], actions: [] })]);
  setAskProviderForTests(provider);
  const events: Array<Record<string, unknown>> = [];
  await runAskChat(ctx(role), { shell: 'admin', message, depth: 'normal' } as never, (e) => events.push(e as Record<string, unknown>));
  const answer = (events.find((e) => e.type === 'answer') as { answer: Record<string, unknown> } | undefined)?.answer;
  return { answer, blocks: (answer?.blocks ?? []) as Block[], run, provider };
}

const offeredTools = (provider: { calls: LlmRequest[] }) => provider.calls.flatMap((c) => c.tools ?? []).map((t) => t.name);

beforeEach(() => {
  vi.clearAllMocks();
  process.env.ASK_VCFO_ENABLED = 'true';
  appendAskMessage.mockImplementation(async () => ({ id: 'msg-1' }));
});

afterEach(() => {
  setAskProviderForTests(undefined);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('connector reads on the answer path', () => {
  it('receivables: "what does Acme owe" draws a ledger from listReceivablesOutstanding', async () => {
    const { blocks, run } = await ask('What does Acme owe us?', 'listReceivablesOutstanding', { client: 'Acme' }, {
      asOf: '2026-11-29',
      count: 1,
      top: [{ client: 'Acme', sheet: 'Summit', openCount: 2, openInr: 3500, open: '₹3,500', overdueInr: 3000, overdue: '₹3,000', oldestDaysOverdue: 40, disputedCount: 0, buckets: [] }],
      totals: { openCount: 2, openInr: 3500, open: '₹3,500', overdueInr: 3000, overdue: '₹3,000', buckets: [{ bucket: '31-60', label: '31–60 days', count: 1, inr: 3000, amount: '₹3,000' }] },
    });
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ ctx: expect.objectContaining({ role: 'manager' }) }), { client: 'Acme' });
    expect(blocks[0]).toMatchObject({ type: 'ledger' });
  });

  it('Zoho: "invoices from Zoho for Acme in October" draws a ledger from listZohoInvoices', async () => {
    const { blocks } = await ask('Show the invoices from Zoho for Acme in October', 'listZohoInvoices', { company: 'Acme', from: '2026-10-01', to: '2026-10-31' }, {
      source: 'Zoho Books',
      organisation: 'SBC Books',
      company: 'Acme India',
      count: 1,
      totals: { invoiced: '₹10,000', outstanding: '₹10,000', invoicedValue: 10000, outstandingValue: 10000 },
      ageing: { buckets: [{ label: '0–30 days', amount: '₹10,000', value: 10000, count: 1 }], total: { amount: '₹10,000', value: 10000, count: 1 } },
      top: [{ invoiceNumber: 'INV-1', customer: 'Acme India', date: '2026-10-10', status: 'overdue', total: '₹10,000', balance: '₹10,000' }],
    });
    expect(blocks[0]).toMatchObject({ type: 'ledger' });
  });

  it('Outlook: "search my mail for AOC-4" draws records, and only with the flag on', async () => {
    vi.stubEnv('OUTLOOK_MAIL_READ_ENABLED', 'true');
    const { blocks, provider } = await ask('Search my mail for AOC-4', 'searchMyMail', { query: 'AOC-4' }, {
      count: 1,
      top: [{ id: 'msg-1', subject: 'AOC-4 for Acme', from: 'Ravi <ravi@client.test>', date: '2026-11-20' }],
    });
    expect(offeredTools(provider)).toContain('searchMyMail');
    expect(blocks[0]).toMatchObject({ type: 'records', items: [{ title: 'AOC-4 for Acme', due: '20 Nov 2026' }] });
  });

  it('Outlook: with the flag off the mail reads are not offered to the model', async () => {
    vi.stubEnv('OUTLOOK_MAIL_READ_ENABLED', '');
    const provider = mockProvider([guard('ops_query'), toolUse('render_answer', { line: 'I cannot read mail here.', citations: [], actions: [] })]);
    setAskProviderForTests(provider);
    await runAskChat(ctx('manager'), { shell: 'admin', message: 'Search my mail for AOC-4', depth: 'normal' } as never, () => undefined);
    const offered = offeredTools(provider);
    expect(offered).toContain('listReceivablesOutstanding');
    expect(offered).not.toContain('searchMyMail');
    expect(offered).not.toContain('listMyCalendar');
  });

  it('GSTZen: "GST notices for Kestrel" draws records from listGstNotices', async () => {
    const { blocks } = await ask('Any GST notices for Kestrel?', 'listGstNotices', { company: 'Kestrel' }, {
      count: 1,
      top: [{ engagementId: 'kestrel', company: 'Kestrel Foods', noticeType: 'ASMT-10', refId: 'R1', dueOn: '2026-11-20', state: 'open' }],
    });
    expect(blocks[0]).toMatchObject({ type: 'records', title: 'GST notices', items: [{ title: 'ASMT-10', status: 'Open', tone: 'bad' }] });
  });

  it('SharePoint: a folder search draws sources', async () => {
    const { blocks } = await ask('Find the lease deed in the Acme folder', 'searchClientFolder', { company: 'Acme', query: 'lease' }, { company: 'Acme India', count: 1, files: [{ name: 'Lease deed.pdf' }] });
    expect(blocks[0]).toMatchObject({ type: 'sources', items: [{ name: 'Lease deed.pdf' }] });
  });

  it('puts the prompt cache mark on the last tool, after the connector tools', async () => {
    const { provider } = await ask('What does Acme owe us?', 'listReceivablesOutstanding', {}, { count: 0, top: [], totals: {} });
    const tools = provider.calls.find((c) => (c.tools?.length ?? 0) > 0)!.tools!;
    expect(tools.at(-1)).toMatchObject({ name: 'render_answer', cache_control: { type: 'ephemeral' } });
    expect(tools.filter((t) => 'cache_control' in t && t.cache_control)).toHaveLength(1);
  });
});

describe('connector reads in the client shell', () => {
  it('offers the client none of them', async () => {
    vi.stubEnv('OUTLOOK_MAIL_READ_ENABLED', 'true');
    const provider = mockProvider([guard('ops_query'), toolUse('render_answer', { line: 'Here is where things stand.', citations: [], actions: [] })]);
    setAskProviderForTests(provider);
    await runAskChat(ctx('client'), { shell: 'client', engagementId: 'b', message: 'What do we owe and any GST notices?', depth: 'normal' } as never, () => undefined);
    const offered = offeredTools(provider);
    expect(offered).toContain('render_answer');
    for (const name of Object.keys(CONNECTOR_TOOLS)) expect(offered, name).not.toContain(name);
  });
});
