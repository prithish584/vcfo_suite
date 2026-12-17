import { describe, expect, it, vi } from 'vitest';
import type { LlmProvider, LlmRequest, LlmResult } from '@/lib/ask/provider';
import { newLoopState, pendingCards, resumeWithDecision, runAgentTurns } from './loop';
import type { AgentAnswerTool, AgentTool } from './types';

const usage = { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 };
const toolUse = (id: string, name: string, input: Record<string, unknown> = {}): LlmResult => ({
  model: 'mock',
  stopReason: 'tool_use',
  usage,
  content: [{ type: 'tool_use', id, name, input }] as never,
});
const text = (t: string): LlmResult => ({ model: 'mock', stopReason: 'end_turn', usage, content: [{ type: 'text', text: t }] as never });

function scripted(replies: Array<LlmResult | Error>): LlmProvider & { calls: LlmRequest[] } {
  const calls: LlmRequest[] = [];
  return {
    name: 'mock',
    calls,
    async complete(req) {
      calls.push(structuredClone(req));
      const next = replies.shift();
      if (!next) return toolUse(`t${calls.length}`, 'listThings');
      if (next instanceof Error) throw next;
      return next;
    },
  };
}

const readTool: AgentTool = {
  kind: 'read',
  source: 'listThings',
  definition: { name: 'listThings', input_schema: { type: 'object', properties: {} } },
  run: vi.fn(async () => ({ content: '{"count":2}' })),
};
const writeTool: AgentTool = {
  kind: 'action',
  source: 'tasks.create',
  definition: { name: 'do_tasks_create', input_schema: { type: 'object', properties: {} } },
  run: vi.fn(async () => ({ content: '', approval: { changesetId: 'cs-1', line: 'I prepared this. Nothing changes until you accept.' } })),
};
const base = { model: 'sonnet', system: [{ type: 'text' as const, text: 'sys' }], tools: [readTool, writeTool] };

describe('runAgentTurns', () => {
  it('reads, then answers in plain text', async () => {
    const provider = scripted([toolUse('a', 'listThings'), text('Two clients wait on you.')]);
    const { state, outcome } = await runAgentTurns({ ...base, provider, state: newLoopState('Who waits?'), maxTurns: 5 });
    expect(outcome).toEqual({ kind: 'done', text: 'Two clients wait on you.' });
    expect(state.turns).toBe(2);
    // The tool result went back to the model in the second call.
    expect(JSON.stringify(provider.calls[1]!.messages)).toContain('{\\"count\\":2}');
    // The tool list is cached at its last entry.
    expect(provider.calls[0]!.tools!.at(-1)).toMatchObject({ cache_control: { type: 'ephemeral' } });
  });

  it('stops at the turn cap', async () => {
    const provider = scripted([]);
    const { state, outcome } = await runAgentTurns({ ...base, provider, state: newLoopState('Loop forever'), maxTurns: 3 });
    expect(outcome).toEqual({ kind: 'max_turns' });
    expect(state.turns).toBe(3);
    expect(provider.calls).toHaveLength(3);
  });

  it('counts turns across invocations, so a resumed run cannot start the cap again', async () => {
    const provider = scripted([]);
    const { outcome } = await runAgentTurns({ ...base, provider, state: { ...newLoopState('x'), turns: 4 }, maxTurns: 4 });
    expect(outcome).toEqual({ kind: 'max_turns' });
    expect(provider.calls).toHaveLength(0);
  });

  it('pauses at a write with the other results of the turn kept, and resumes with the decision', async () => {
    vi.mocked(writeTool.run).mockClear();
    const provider = scripted([
      { model: 'mock', stopReason: 'tool_use', usage, content: [{ type: 'tool_use', id: 'r1', name: 'listThings', input: {} }, { type: 'tool_use', id: 'w1', name: 'do_tasks_create', input: {} }, { type: 'tool_use', id: 'w2', name: 'do_tasks_create', input: {} }] as never },
    ]);
    const first = await runAgentTurns({ ...base, provider, state: newLoopState('Make a task'), maxTurns: 5 });
    expect(first.outcome).toMatchObject({ kind: 'approval', changesetId: 'cs-1' });
    expect(first.state.pending?.toolUseId).toBe('w1');
    // Both writes of the turn ran and put their rows on the same card; the read's result is kept.
    expect(writeTool.run).toHaveBeenCalledTimes(2);
    expect(first.state.pending?.also).toEqual(['w2']);
    expect(first.state.pending?.results.map((r) => [r.tool_use_id, Boolean(r.is_error)])).toEqual([['r1', false]]);
    // A paused state does not call the model again.
    const again = await runAgentTurns({ ...base, provider, state: first.state, maxTurns: 5 });
    expect(again.outcome.kind).toBe('approval');
    expect(provider.calls).toHaveLength(1);

    const resumed = resumeWithDecision(first.state, 'The person decided the card (applied). Applied: 1.');
    expect(resumed.pending).toBeNull();
    const after = scripted([text('Done: the task is on the board.')]);
    const done = await runAgentTurns({ ...base, provider: after, state: resumed, maxTurns: 5 });
    expect(done.outcome).toEqual({ kind: 'done', text: 'Done: the task is on the board.' });
    const lastUser = after.calls[0]!.messages.at(-1)!;
    expect(lastUser.role).toBe('user');
    expect(JSON.stringify(lastUser.content)).toContain('Applied: 1.');
    // Every tool_use of the paused turn has exactly one result.
    const ids = (lastUser.content as Array<{ tool_use_id: string }>).map((b) => b.tool_use_id).sort();
    expect(ids).toEqual(['r1', 'w1', 'w2']);
  });

  it('lets one turn prepare two cards, and waits on each in turn before the model reads both decisions', async () => {
    let n = 0;
    const cardTool: AgentTool = {
      ...writeTool,
      run: vi.fn(async () => {
        n += 1;
        return { content: '', approval: { changesetId: `cs-${n}`, line: `Card ${n}` } };
      }),
    };
    const provider = scripted([
      { model: 'mock', stopReason: 'tool_use', usage, content: [{ type: 'tool_use', id: 'w1', name: 'do_tasks_create', input: { engagementId: 'a' } }, { type: 'tool_use', id: 'w2', name: 'do_tasks_create', input: { engagementId: 'b' } }] as never },
    ]);
    const tools = [readTool, cardTool];
    const first = await runAgentTurns({ ...base, tools, provider, state: newLoopState('A task for each client'), maxTurns: 5 });
    expect(cardTool.run).toHaveBeenCalledTimes(2);
    expect(first.outcome).toEqual({ kind: 'approval', changesetId: 'cs-1', line: 'Card 1' });
    expect(pendingCards(first.state)).toEqual(['cs-1', 'cs-2']);

    // The first decision moves the wait to the second card; the model is not asked yet.
    const second = resumeWithDecision(first.state, 'Applied: 1.');
    const waiting = await runAgentTurns({ ...base, tools, provider, state: second, maxTurns: 5 });
    expect(waiting.outcome).toEqual({ kind: 'approval', changesetId: 'cs-2', line: 'Card 2' });
    expect(provider.calls).toHaveLength(1);

    const resumed = resumeWithDecision(second, 'Turned down.');
    expect(resumed.pending).toBeNull();
    const after = scripted([text('One task made, one turned down.')]);
    await runAgentTurns({ ...base, tools, provider: after, state: resumed, maxTurns: 5 });
    const results = after.calls[0]!.messages.at(-1)!.content as Array<{ tool_use_id: string; content: string }>;
    expect(results.map((r) => [r.tool_use_id, r.content])).toEqual([
      ['w1', 'Applied: 1.'],
      ['w2', 'Turned down.'],
    ]);
  });

  it('stops with over_budget when the run context refuses the call', async () => {
    const refused = Object.assign(new Error('budget'), { name: 'RunOverBudget' });
    const { outcome } = await runAgentTurns({ ...base, provider: scripted([refused]), state: newLoopState('x'), maxTurns: 5 });
    expect(outcome).toEqual({ kind: 'over_budget' });
  });

  it('reports an unknown tool to the model instead of failing', async () => {
    const provider = scripted([toolUse('u', 'do_payments_send'), text('I cannot do that.')]);
    const { outcome } = await runAgentTurns({ ...base, provider, state: newLoopState('Pay them'), maxTurns: 5 });
    expect(outcome.kind).toBe('done');
    expect(JSON.stringify(provider.calls[1]!.messages)).toContain('Unknown tool.');
  });

  it('hands over before a write, and the next invocation runs that write without asking the model again', async () => {
    vi.mocked(writeTool.run).mockClear();
    const inline = scripted([toolUse('a', 'listThings'), toolUse('w', 'do_tasks_create')]);
    const first = await runAgentTurns({ ...base, provider: inline, state: newLoopState('Make tasks'), maxTurns: 5, handOver: { beforeWrite: true } });
    expect(first.outcome).toEqual({ kind: 'handover' });
    expect(first.state.turns).toBe(2);
    expect(writeTool.run).not.toHaveBeenCalled();

    // The job carries on from the saved state: the write runs first, then the loop pauses at its card.
    const job = scripted([]);
    const second = await runAgentTurns({ ...base, provider: job, state: first.state, maxTurns: 5 });
    expect(writeTool.run).toHaveBeenCalledTimes(1);
    expect(job.calls).toHaveLength(0);
    expect(second.outcome).toMatchObject({ kind: 'approval', changesetId: 'cs-1' });
    expect(second.state.turns).toBe(2);
  });

  it('hands over once the deadline has passed, after the turn whose tools ran', async () => {
    let clock = 0;
    const provider: LlmProvider = {
      name: 'mock',
      async complete() {
        clock += 15_000;
        return toolUse(`t${clock}`, 'listThings');
      },
    };
    const { state, outcome } = await runAgentTurns({ ...base, provider, state: newLoopState('Slow'), maxTurns: 9, handOver: { deadline: 20_000, now: () => clock } });
    expect(outcome).toEqual({ kind: 'handover' });
    expect(state.turns).toBe(2);
    expect(state.messages.at(-1)!.role).toBe('user');
  });
});

describe('runAgentTurns with the render_answer close', () => {
  const answerTool = (accept: (raw: Record<string, unknown>) => boolean): AgentAnswerTool => ({
    definition: { name: 'render_answer', input_schema: { type: 'object', properties: {} } },
    check: vi.fn((raw: unknown) => {
      const input = raw as Record<string, unknown>;
      return accept(input)
        ? { ok: true as const, answer: { line: String(input.line), citations: [], actions: [], origin: 'work' as const, depth: 'normal' as const } }
        : { ok: false as const, errors: ['date 2027-03-03 does not come from the calendar or checklist'] };
    }),
  });

  it('closes with the checked envelope, and caches the tool list at render_answer', async () => {
    const provider = scripted([toolUse('a', 'listThings'), toolUse('b', 'render_answer', { line: 'Two clients wait.' })]);
    const answer = answerTool(() => true);
    const { outcome } = await runAgentTurns({ ...base, provider, answer, state: newLoopState('Who waits?'), maxTurns: 5 });
    expect(outcome).toMatchObject({ kind: 'done', text: 'Two clients wait.', answer: { line: 'Two clients wait.', origin: 'work' } });
    expect(provider.calls[0]!.tools!.at(-1)).toMatchObject({ name: 'render_answer', cache_control: { type: 'ephemeral' } });
    // The check reads the run's messages, which hold the read result.
    expect(JSON.stringify((answer.check as ReturnType<typeof vi.fn>).mock.calls[0]![1])).toContain('count');
  });

  it('sends a rejected answer back once with the reasons', async () => {
    const provider = scripted([toolUse('a', 'render_answer', { line: 'Due 3 March 2027.' }), toolUse('b', 'render_answer', { line: 'Fixed.' })]);
    const { outcome } = await runAgentTurns({ ...base, provider, answer: answerTool((raw) => raw.line === 'Fixed.'), state: newLoopState('When?'), maxTurns: 5 });
    expect(outcome).toMatchObject({ kind: 'done', answer: { line: 'Fixed.' } });
    expect(JSON.stringify(provider.calls[1]!.messages)).toContain('The answer was rejected: date 2027-03-03');
  });

  it('hands a twice-rejected line on as plain text, for the run to check again', async () => {
    const provider = scripted([toolUse('a', 'render_answer', { line: 'Due 3 March 2027.' }), toolUse('b', 'render_answer', { line: 'Still 3 March 2027.' })]);
    const { outcome } = await runAgentTurns({ ...base, provider, answer: answerTool(() => false), state: newLoopState('When?'), maxTurns: 5 });
    expect(outcome).toEqual({ kind: 'done', text: 'Still 3 March 2027.' });
  });
});

describe('runAgentTurns: the agent crew', () => {
  const clientTool: AgentTool = {
    kind: 'read',
    source: 'clients.profile',
    definition: { name: 'getClientProfile', input_schema: { type: 'object', properties: {} } },
    run: vi.fn(async () => ({ content: '{"name":"Acme"}' })),
  };
  const lawTool: AgentTool = {
    kind: 'read',
    source: 'obligations.list',
    definition: { name: 'listObligations', input_schema: { type: 'object', properties: {} } },
    run: vi.fn(async () => ({ content: '{"laws":["GST"]}' })),
  };

  it('records each hand-off as the work moves between agents, and closes back to VCFO', async () => {
    const provider = scripted([toolUse('a', 'getClientProfile'), toolUse('b', 'listObligations'), text('GST applies to Acme.')]);
    const turns: Array<[number, string]> = [];
    const { state } = await runAgentTurns({
      ...base,
      tools: [clientTool, lawTool],
      provider,
      state: newLoopState('What applies to Acme?'),
      maxTurns: 5,
      onTurn: (n, _label, crew) => void turns.push([n, crew.active]),
    });
    expect(turns).toEqual([
      [1, 'intake'],
      [2, 'applicability'],
      [3, 'vcfo'],
    ]);
    expect(state.crew?.done).toBe(true);
    expect(state.crew?.handoffs.map((h) => `${h.from}>${h.to}`)).toEqual([
      'vcfo>intake',
      'intake>vcfo',
      'vcfo>applicability',
      'applicability>vcfo',
      'vcfo>reporter',
      'reporter>vcfo',
    ]);
    expect(state.crew?.handoffs[0]).toMatchObject({ label: 'the plan', turn: 1 });
  });

  it('hands a write to the Drafter, or to Calendar when it sets tasks or dates', async () => {
    const provider = scripted([toolUse('w', 'do_tasks_create')]);
    const { state } = await runAgentTurns({ ...base, provider, state: newLoopState('Add a task'), maxTurns: 5 });
    expect(state.crew?.active).toBe('calendar');
  });
});
