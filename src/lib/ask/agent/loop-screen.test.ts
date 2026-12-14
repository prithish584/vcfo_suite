import { describe, expect, it, vi } from 'vitest';
import type { LlmProvider, LlmRequest, LlmResult } from '@/lib/ask/provider';
import { newLoopState, resumeWithScreen, runAgentTurns } from './loop';
import type { AgentTool } from './types';

const usage = { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 };
const turn = (...uses: Array<[string, string, Record<string, unknown>?]>): LlmResult => ({
  model: 'mock',
  stopReason: 'tool_use',
  usage,
  content: uses.map(([id, name, input]) => ({ type: 'tool_use', id, name, input: input ?? {} })) as never,
});
const text = (t: string): LlmResult => ({ model: 'mock', stopReason: 'end_turn', usage, content: [{ type: 'text', text: t }] as never });

function scripted(replies: LlmResult[]): LlmProvider & { calls: LlmRequest[] } {
  const calls: LlmRequest[] = [];
  return {
    name: 'mock',
    calls,
    async complete(req) {
      calls.push(structuredClone(req));
      return replies.shift() ?? text('done');
    },
  };
}

const openTool: AgentTool = {
  kind: 'screen',
  source: 'screen_open',
  definition: { name: 'screen_open', input_schema: { type: 'object', properties: {} } },
  run: vi.fn(async (input) => ({ content: '', screen: { kind: 'open' as const, path: String(input.path ?? '/app/home') } })),
};
const clickTool: AgentTool = {
  kind: 'screen',
  source: 'screen_click',
  definition: { name: 'screen_click', input_schema: { type: 'object', properties: {} } },
  run: vi.fn(async (input) =>
    String(input.label) === 'Delete'
      ? { content: 'Not done: "Delete" stays with you.', isError: true }
      : { content: '', screen: { kind: 'click' as const, label: String(input.label) } },
  ),
};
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
  run: vi.fn(async () => ({ content: '', approval: { changesetId: 'cs-1', line: 'Card ready.' } })),
};
const base = { model: 'sonnet', system: [{ type: 'text' as const, text: 'sys' }], tools: [openTool, clickTool, readTool, writeTool] };

describe('screen steps', () => {
  it('pauses with the turn steps as one batch and resumes with what the browser did', async () => {
    const provider = scripted([
      turn(['s1', 'screen_open', { path: '/app/compliances/filings?range=this_month' }], ['s2', 'screen_click', { label: 'Export' }], ['r1', 'listThings']),
      text('Downloaded this month’s filings.'),
    ]);
    const first = await runAgentTurns({ ...base, provider, state: newLoopState('Download this month’s filings'), maxTurns: 5 });
    expect(first.outcome).toEqual({ kind: 'screen', batchId: '1-s1' });
    expect(first.state.screen?.steps.map((s) => s.step.kind)).toEqual(['open', 'click']);
    // The read of the same turn ran and its result waits with the batch.
    expect(first.state.screen?.results).toHaveLength(1);

    // A run that still waits on the browser does not ask the model again.
    const again = await runAgentTurns({ ...base, provider, state: first.state, maxTurns: 5 });
    expect(again.outcome).toEqual({ kind: 'screen', batchId: '1-s1' });
    expect(provider.calls).toHaveLength(1);

    const resumed = resumeWithScreen(first.state, '1-s1', [
      { toolUseId: 's1', content: 'Opened Filings.' },
      { toolUseId: 's2', content: 'Clicked Export. Downloaded filings.xlsx.' },
    ]);
    expect(resumed.screen).toBeNull();
    const last = await runAgentTurns({ ...base, provider, state: resumed, maxTurns: 5 });
    expect(last.outcome).toMatchObject({ kind: 'done' });
    const sent = JSON.stringify(provider.calls[1]!.messages.at(-1));
    expect(sent).toContain('r1');
    expect(sent).toContain('Downloaded filings.xlsx');
  });

  it('ignores results for another batch and marks unreported steps as not done', () => {
    const state = { ...newLoopState('x'), screen: { batchId: 'b', steps: [{ toolUseId: 'a', step: { kind: 'read' as const } }], results: [] } };
    expect(resumeWithScreen(state, 'other', [])).toBe(state);
    const resumed = resumeWithScreen(state, 'b', []);
    expect(JSON.stringify(resumed.messages.at(-1))).toContain('did not report');
  });

  it('sends a refused click straight back to the model without pausing', async () => {
    const provider = scripted([turn(['s1', 'screen_click', { label: 'Delete' }]), text('That one is yours to do.')]);
    const { outcome } = await runAgentTurns({ ...base, provider, state: newLoopState('Delete the client'), maxTurns: 5 });
    expect(outcome).toMatchObject({ kind: 'done' });
    expect(JSON.stringify(provider.calls[1]!.messages)).toContain('stays with you');
  });

  it('never waits on a card and screen steps together', async () => {
    const provider = scripted([turn(['w1', 'do_tasks_create'], ['s1', 'screen_open', { path: '/app/work' }])]);
    const { state, outcome } = await runAgentTurns({ ...base, provider, state: newLoopState('Make a task and open work'), maxTurns: 5 });
    expect(outcome).toMatchObject({ kind: 'approval', changesetId: 'cs-1' });
    expect(state.screen ?? null).toBeNull();
    expect(JSON.stringify(state.pending?.results)).toContain('change card is waiting');
  });
});
