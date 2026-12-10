import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';
import type { LlmRequest, LlmResult } from '@/lib/ask/provider';

/**
 * The agent run in mock mode: the real job handler, the real run steps and the real loop, with the
 * repositories held in memory, a scripted model and a fake Inngest step. Nothing reaches a database
 * or a model.
 */

const lead: AuthContext = { userId: 'u-lead', email: 'l@x.test', name: 'Lead', role: 'intern' };
const RUN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CARD_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

let row: Record<string, unknown> | null = null;
const messages: Array<{ text: string; answer: Record<string, unknown> }> = [];
let cardStatus = 'applied';
/** A card's own status, when a test needs two cards that differ. */
const cardStatuses: Record<string, string> = {};
const sent: Array<{ name: string; data: Record<string, unknown> }> = [];

vi.mock('@/jobs/client', () => ({
  inngest: {
    createFunction: (...args: unknown[]) => args,
    send: async (event: { name: string; data: Record<string, unknown> }) => void sent.push(event),
  },
}));
vi.mock('@/db/repositories/ask-runs', () => ({
  createAskRun: async (_ctx: AuthContext, input: Record<string, unknown>) => {
    row = { id: RUN_ID, profileId: lead.userId, conversationId: input.conversationId, engagementId: null, kind: input.kind, workflow: input.workflow, status: 'running', goal: input.goal, state: structuredClone(input.state), turns: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, budgetTokens: input.budgetTokens };
    return row;
  },
  askRunActor: async (id: string) => (row && row.id === id ? { ctx: lead, run: structuredClone(row) } : null),
  updateAskRun: async (_ctx: AuthContext, id: string, patch: Record<string, unknown>) => {
    if (row && row.id === id) row = { ...row, ...structuredClone(patch) };
  },
  lockAskRun: async () => true,
}));
vi.mock('@/db/repositories/ask-messages', () => ({
  appendAskMessage: async (_ctx: AuthContext, _conv: string, input: { text: string; answer: Record<string, unknown> }) => {
    messages.push(input);
    return { id: `m${messages.length}` };
  },
  // The run reads the earlier chat turns; this test has none.
  listRecentAskMessages: async () => [],
}));
vi.mock('@/db/repositories/ask-changesets', () => ({
  getAskChangesetSummary: async (_ctx: AuthContext, id: string) => {
    const status = cardStatuses[id] ?? cardStatus;
    return { changeset: { status, runId: RUN_ID }, rows: [{ status: status === 'rejected' || status === 'proposed' ? 'proposed' : 'applied' }] };
  },
}));
vi.mock('@/db/repositories/ask-usage', () => ({ systemTodayTokenTotal: async () => 0, systemRecordAskUsage: async () => undefined }));
vi.mock('@/db/repositories/ask-memories', () => ({ listMemoriesForPrompt: async () => [] }));
vi.mock('@/lib/ask/rate-limit', () => ({ checkAskRateLimit: async () => ({ ok: true }) }));
vi.mock('@/lib/ask/tools/staff-data', () => ({ loadStaffData: async () => ({ engagements: [], filings: [], now: new Date() }) }));
vi.mock('@/lib/shell/brand', () => ({ firmDisplayName: () => 'Test Firm' }));
const expireAgentCard = vi.fn();
vi.mock('@/lib/ask/agent/cancel', () => ({ expireAgentCard: (...a: unknown[]) => expireAgentCard(...a) }));
const writeRuns = vi.fn();
vi.mock('@/lib/ask/agent/tools', () => ({
  buildAgentTools: async () => [
    { kind: 'read', source: 'listThings', definition: { name: 'listThings', input_schema: { type: 'object' } }, run: async () => ({ content: '{"count":1}' }) },
    {
      kind: 'action',
      source: 'tasks.create',
      definition: { name: 'do_tasks_create', input_schema: { type: 'object' } },
      run: async (input: { card?: string }) => {
        writeRuns();
        return { content: '', approval: { changesetId: input.card ?? CARD_ID, line: 'I prepared this. Nothing changes until you accept.' } };
      },
    },
  ],
}));

const replies: LlmResult[] = [];
const calls: LlmRequest[] = [];
const usage = { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 };
const callTool = (name: string): LlmResult => ({ model: 'sonnet', stopReason: 'tool_use', usage, content: [{ type: 'tool_use', id: `t${calls.length}`, name, input: {} }] as never });
const say = (text: string): LlmResult => ({ model: 'sonnet', stopReason: 'end_turn', usage, content: [{ type: 'text', text }] as never });
vi.mock('@/lib/ask/provider', async (load) => ({
  ...(await load<object>()),
  getAskProvider: async () => ({
    name: 'mock',
    complete: async (req: LlmRequest) => {
      calls.push(structuredClone(req));
      return replies.shift() ?? callTool('listThings');
    },
  }),
}));

const { askRunHandler } = await import('./ask-run');
const { startAgentRun } = await import('@/lib/ask/agent/run');
const { ASK_AGENT_DECIDED_EVENT, ASK_AGENT_RUN_EVENT } = await import('@/lib/ask/agent/types');

function fakeStep(decision: 'approve' | 'timeout') {
  const waits: Array<{ id: string; opts: { event: string; timeout: string; if: string } }> = [];
  const ran: string[] = [];
  return {
    waits,
    ran,
    step: {
      run: async <T,>(id: string, fn: () => Promise<T>) => {
        ran.push(id);
        return fn();
      },
      waitForEvent: async (id: string, opts: { event: string; timeout: string; if: string }) => {
        waits.push({ id, opts });
        return decision === 'approve' ? { data: { runId: RUN_ID, changesetId: CARD_ID } } : null;
      },
    },
  };
}

async function start() {
  const answer = await startAgentRun(lead, { conversationId: 'conv-1', message: 'Create a task for Routeware to collect the NOC' });
  expect(answer?.runId).toBe(RUN_ID);
  return answer!;
}

beforeEach(() => {
  row = null;
  messages.length = 0;
  sent.length = 0;
  calls.length = 0;
  replies.length = 0;
  cardStatus = 'applied';
  for (const id of Object.keys(cardStatuses)) delete cardStatuses[id];
  writeRuns.mockReset();
  expireAgentCard.mockReset();
  process.env.ASK_AGENT_LOOP_ENABLED = 'true';
});
afterEach(() => {
  delete process.env.ASK_AGENT_LOOP_ENABLED;
  delete process.env.ASK_RUN_MAX_TURNS;
});

describe('startAgentRun', () => {
  it('does nothing with the flag off, so the chat behaves as before', async () => {
    delete process.env.ASK_AGENT_LOOP_ENABLED;
    expect(await startAgentRun(lead, { conversationId: 'conv-1', message: 'Do it' })).toBeNull();
    expect(row).toBeNull();
    expect(sent).toHaveLength(0);
  });

  it('never starts for a client', async () => {
    expect(await startAgentRun({ ...lead, role: 'client' }, { conversationId: 'conv-1', message: 'Do it' })).toBeNull();
  });

  it('creates an agent run and queues the job', async () => {
    await start();
    expect(row).toMatchObject({ kind: 'agent', workflow: 'agent', status: 'running' });
    expect(sent).toEqual([{ name: ASK_AGENT_RUN_EVENT, data: { runId: RUN_ID, profileId: lead.userId } }]);
  });
});

describe('askRunHandler (mock mode)', () => {
  it('pauses at waitForEvent on a write, and resumes on approve', async () => {
    await start();
    replies.push(callTool('listThings'), callTool('do_tasks_create'), say('The task is on the Work board.'));
    const fake = fakeStep('approve');
    const result = await askRunHandler({ event: { data: { runId: RUN_ID } }, step: fake.step });

    expect(fake.waits).toHaveLength(1);
    expect(fake.waits[0]!.opts.event).toBe(ASK_AGENT_DECIDED_EVENT);
    expect(fake.waits[0]!.opts.timeout).toBe('24h');
    expect(fake.waits[0]!.opts.if).toBe(`async.data.runId == '${RUN_ID}' && async.data.changesetId == '${CARD_ID}'`);
    expect(fake.ran).toEqual(['turns-0', 'decided-0', 'turns-1']);
    // The card went into the chat first; the closing answer after the decision.
    expect(messages.map((m) => m.answer.changesetId ?? null)).toEqual([CARD_ID, null]);
    expect(messages.at(-1)!.text).toBe('The task is on the Work board.');
    // The model read what the person decided, from the card.
    expect(JSON.stringify(calls.at(-1)!.messages)).toContain('The person decided the card (applied)');
    expect(writeRuns).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ runId: RUN_ID, status: 'done' });
    expect(row).toMatchObject({ status: 'done', turns: 3 });
    expect(calls[0]!.model).toBe('claude-sonnet-5-5');
  });

  it('waits on each card one turn prepared, then gives the model every decision at once', async () => {
    const SECOND = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    await start();
    cardStatuses[SECOND] = 'proposed';
    replies.push(
      { model: 'sonnet', stopReason: 'tool_use', usage, content: [{ type: 'tool_use', id: 'w1', name: 'do_tasks_create', input: {} }, { type: 'tool_use', id: 'w2', name: 'do_tasks_create', input: { card: SECOND } }] as never },
      say('One task made for each client.'),
    );
    const waits: string[] = [];
    const ran: string[] = [];
    const step = {
      run: async <T,>(id: string, fn: () => Promise<T>) => {
        ran.push(id);
        return fn();
      },
      waitForEvent: async (_id: string, opts: { if: string }) => {
        const changesetId = opts.if.includes(SECOND) ? SECOND : CARD_ID;
        waits.push(changesetId);
        // The person turns the second card down when it is shown.
        if (changesetId === SECOND) cardStatuses[SECOND] = 'rejected';
        return { data: { runId: RUN_ID, changesetId } };
      },
    };
    const result = await askRunHandler({ event: { data: { runId: RUN_ID } }, step });

    expect(result).toEqual({ runId: RUN_ID, status: 'done' });
    expect(writeRuns).toHaveBeenCalledTimes(2);
    expect(waits).toEqual([CARD_ID, SECOND]);
    expect(ran).toEqual(['turns-0', 'decided-0', 'turns-1', 'decided-1', 'turns-2']);
    // Both cards reached the chat; the model was asked only twice, and read both decisions together.
    expect(messages.map((m) => m.answer.changesetId ?? null)).toEqual([CARD_ID, SECOND, null]);
    expect(calls).toHaveLength(2);
    const last = JSON.stringify(calls.at(-1)!.messages.at(-1));
    expect(last).toContain('The person decided the card (applied)');
    expect(last).toContain('turned the card down');
  });

  it('does not wait again on a card the person decided while the run waited on another', async () => {
    const SECOND = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    await start();
    replies.push(
      { model: 'sonnet', stopReason: 'tool_use', usage, content: [{ type: 'tool_use', id: 'w1', name: 'do_tasks_create', input: {} }, { type: 'tool_use', id: 'w2', name: 'do_tasks_create', input: { card: SECOND } }] as never },
      say('Both done.'),
    );
    const fake = fakeStep('approve');
    // Both cards are already applied when the first decision arrives.
    const result = await askRunHandler({ event: { data: { runId: RUN_ID } }, step: fake.step });
    expect(result).toEqual({ runId: RUN_ID, status: 'done' });
    expect(fake.waits).toHaveLength(1);
    expect(calls).toHaveLength(2);
  });

  it('closes through render_answer after the pause, checked against the run reads', async () => {
    await start();
    const render = (input: Record<string, unknown>): LlmResult => ({ model: 'sonnet', stopReason: 'tool_use', usage, content: [{ type: 'tool_use', id: `r${calls.length}`, name: 'render_answer', input }] as never });
    replies.push(
      callTool('do_tasks_create'),
      // Cites a tool the run never had: sent back once with the reason, then fixed.
      render({ line: 'Done.', citations: [{ id: 'made_up', label: 'x' }], actions: [] }),
      render({ line: 'The task is on the Work board.', citations: [{ id: 'listThings', label: 'Things' }], actions: [] }),
    );
    const result = await askRunHandler({ event: { data: { runId: RUN_ID } }, step: fakeStep('approve').step });
    expect(result).toEqual({ runId: RUN_ID, status: 'done' });
    expect(calls[0]!.tools!.map((t) => t.name)).toContain('render_answer');
    expect(JSON.stringify(calls.at(-1)!.messages)).toContain('citation made_up was not retrieved');
    expect(messages.at(-1)!.answer).toMatchObject({ line: 'The task is on the Work board.', citations: [{ id: 'listThings' }], origin: 'work' });
  });

  it('tells the model when the person turned the card down', async () => {
    await start();
    cardStatus = 'rejected';
    replies.push(callTool('do_tasks_create'), say('All right, I left it.'));
    await askRunHandler({ event: { data: { runId: RUN_ID } }, step: fakeStep('approve').step });
    expect(JSON.stringify(calls.at(-1)!.messages)).toContain('turned the card down');
    expect(row).toMatchObject({ status: 'done' });
  });

  it('cancels the run when no decision comes before the timeout', async () => {
    await start();
    replies.push(callTool('do_tasks_create'));
    const fake = fakeStep('timeout');
    const result = await askRunHandler({ event: { data: { runId: RUN_ID } }, step: fake.step });
    expect(result).toEqual({ runId: RUN_ID, status: 'cancelled' });
    expect(fake.ran).toEqual(['turns-0', 'timeout-0']);
    expect(row).toMatchObject({ status: 'cancelled', error: 'approval timed out' });
    expect(messages.at(-1)!.text).toMatch(/waited 24 hours/);
    expect(calls).toHaveLength(1);
  });

  it('stops at runMaxTurns', async () => {
    process.env.ASK_RUN_MAX_TURNS = '3';
    await start();
    const fake = fakeStep('approve');
    const result = await askRunHandler({ event: { data: { runId: RUN_ID } }, step: fake.step });
    expect(result).toEqual({ runId: RUN_ID, status: 'max_turns' });
    expect(calls).toHaveLength(3);
    expect(fake.waits).toHaveLength(0);
    expect(row).toMatchObject({ status: 'failed', error: 'turn limit', turns: 3 });
    expect(messages.at(-1)!.text).toMatch(/stopped after 3 steps/);
  });

  it('skips a payload without a run id, and a run that is not running', async () => {
    expect(await askRunHandler({ event: { data: { runId: 'nope' } }, step: fakeStep('approve').step })).toEqual({ skipped: 'invalid_payload' });
    await start();
    row!.status = 'cancelled';
    expect(await askRunHandler({ event: { data: { runId: RUN_ID } }, step: fakeStep('approve').step })).toEqual({ runId: RUN_ID, status: 'skipped' });
    expect(calls).toHaveLength(0);
  });
});

describe('a cancel while a step works (Phase 4)', () => {
  it('the step re-reads the run, says nothing more, expires the card it just made and does not wait', async () => {
    await start();
    // The person presses Cancel while the model is working: the row is cancelled under the step.
    writeRuns.mockImplementation(() => {
      if (row) row = { ...row, status: 'cancelled' };
    });
    replies.push(callTool('do_tasks_create'));
    const fake = fakeStep('approve');
    const result = await askRunHandler({ event: { data: { runId: RUN_ID } }, step: fake.step });

    expect(result).toEqual({ runId: RUN_ID, status: 'skipped' });
    expect(expireAgentCard).toHaveBeenCalledWith(lead, CARD_ID);
    expect(fake.waits).toHaveLength(0);
    expect(messages).toHaveLength(0);
    expect(row).toMatchObject({ status: 'cancelled' });
  });

  it('a run cancelled before its step starts is skipped with no model call', async () => {
    await start();
    row = { ...row!, status: 'cancelled' };
    const fake = fakeStep('approve');
    expect(await askRunHandler({ event: { data: { runId: RUN_ID } }, step: fake.step })).toEqual({ runId: RUN_ID, status: 'skipped' });
    expect(calls).toHaveLength(0);
    expect(expireAgentCard).not.toHaveBeenCalled();
  });
});
