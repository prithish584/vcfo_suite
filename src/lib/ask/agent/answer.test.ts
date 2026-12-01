import { describe, expect, it } from 'vitest';
import type { LlmMessage } from '@/lib/ask/provider';
import { agentAnswerTool, closingAnswer, runToolResults, UNCHECKED_CLOSE_COPY, type AgentAnswerDeps } from './answer';

/** The agent's closing answer gets the answer path's checks, against the run's own tool results. */

const overdue = {
  count: 1,
  top: [{ engagementId: 'acme', company: 'Acme India', item: 'GSTR-3B', dueDate: '2026-10-20', overdue: true }],
};
// A read, an action that prepared a card, and a read that failed: only the good read counts.
const messages: LlmMessage[] = [
  { role: 'user', content: 'Check what is overdue for Acme and make a task' },
  {
    role: 'assistant',
    content: [
      { type: 'tool_use', id: 'r1', name: 'listOverdueAndDueSoon', input: { days: 7 } },
      { type: 'tool_use', id: 'w1', name: 'do_tasks_create', input: { title: 'File by 2026-12-25' } },
      { type: 'tool_use', id: 'r2', name: 'listTasks', input: {} },
    ],
  },
  {
    role: 'user',
    content: [
      { type: 'tool_result', tool_use_id: 'r1', content: JSON.stringify(overdue) },
      { type: 'tool_result', tool_use_id: 'w1', content: 'The person accepted the card. Due 2026-12-25.' },
      { type: 'tool_result', tool_use_id: 'r2', content: 'The tool failed.', is_error: true },
    ],
  },
];
const deps: AgentAnswerDeps = { shell: 'admin', readToolNames: ['listOverdueAndDueSoon', 'listTasks', 'listWaitingOnClient'] };

describe('runToolResults', () => {
  it('keeps the successful read calls with their parsed results, never an action result', () => {
    const { records, texts } = runToolResults(messages, deps.readToolNames);
    expect(records).toEqual([{ name: 'listOverdueAndDueSoon', input: { days: 7 }, result: overdue }]);
    expect(texts).toHaveLength(1);
  });
});

describe('the render_answer close', () => {
  const tool = agentAnswerTool(deps);

  it('is the answer path tool', () => {
    expect(tool.definition.name).toBe('render_answer');
  });

  it('accepts a cited answer with a date from the run, and draws the tool card when the model drew none', () => {
    const verdict = tool.check({ line: 'GSTR-3B for Acme was due on 20 October 2026. I prepared a task.', citations: [{ id: 'listOverdueAndDueSoon', label: 'Overdue' }], actions: [] }, messages);
    expect(verdict.ok).toBe(true);
    if (verdict.ok !== true) return;
    expect(verdict.answer).toMatchObject({ origin: 'work', depth: 'normal' });
    expect(verdict.answer.blocks?.[0]).toMatchObject({ type: 'deadlines', items: [{ label: 'GSTR-3B' }] });
  });

  it('fills the model blocks from the run tool results, and drops ids no tool returned', () => {
    const verdict = tool.check({ line: 'One filing is overdue.', citations: [], actions: [], blocks: [{ t: 'deadlines', i: ['acme'] }, { t: 'records', i: ['someone-else'] }] }, messages);
    expect(verdict.ok).toBe(true);
    if (verdict.ok !== true) return;
    expect(verdict.answer.blocks?.map((b) => b.type)).toEqual(['deadlines']);
    expect(verdict.answer.blocks?.[0]).toMatchObject({ items: [{ label: 'GSTR-3B', date: '20 Oct 2026' }] });
  });

  it('refuses a citation the run was not given, and a date only an action result held', () => {
    const cited = tool.check({ line: 'Done.', citations: [{ id: 'do_tasks_create', label: 'Task' }], actions: [] }, messages);
    expect(cited.ok).toBe(false);
    const dated = tool.check({ line: 'The task is due on 25 December 2026.', citations: [], actions: [] }, messages);
    expect(dated.ok).toBe(false);
    if (dated.ok === false) expect(dated.errors.join()).toMatch(/date/);
  });

  it('masks an identity number in the line', () => {
    const verdict = tool.check({ line: 'The director PAN ABCDE1234F is on file.', citations: [], actions: [] }, messages);
    expect(verdict.ok).toBe(true);
    if (verdict.ok === true) expect(verdict.answer.line).not.toContain('ABCDE1234F');
  });
});

describe('closingAnswer', () => {
  it('keeps the checked render_answer envelope', () => {
    const answer = { line: 'Checked.', citations: [], actions: [], origin: 'work' as const, depth: 'normal' as const };
    expect(closingAnswer({ kind: 'done', text: 'Checked.', answer }, messages, deps)).toBe(answer);
  });

  it('checks a plain-text close too, with the tool card', () => {
    const answer = closingAnswer({ kind: 'done', text: 'GSTR-3B was due on 20 October 2026.' }, messages, deps);
    expect(answer.line).toBe('GSTR-3B was due on 20 October 2026.');
    expect(answer.blocks?.[0]).toMatchObject({ type: 'deadlines' });
  });

  it('says a safe line instead of a plain-text date no tool returned', () => {
    expect(closingAnswer({ kind: 'done', text: 'Your filing is due on 3 March 2027.' }, messages, deps).line).toBe(UNCHECKED_CLOSE_COPY);
  });
});

describe('the Connect hint (fix_plan 4.4)', () => {
  const zohoOff: LlmMessage[] = [
    { role: 'user', content: 'Show the unpaid Zoho invoices' },
    { role: 'assistant', content: [{ type: 'tool_use', id: 'z1', name: 'listZohoInvoices', input: {} }] },
    {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'z1', content: JSON.stringify({ error: 'not_connected', connect: 'zoho', message: 'Zoho is not connected.' }) }],
    },
  ];
  const zohoDeps: AgentAnswerDeps = { shell: 'admin', readToolNames: ['listZohoInvoices', 'listOverdueAndDueSoon'] };

  it('puts the connector on the answer when a connector tool reports not connected', () => {
    const verdict = agentAnswerTool(zohoDeps).check({ line: 'Zoho is not connected yet.', citations: [], actions: [] }, zohoOff);
    expect(verdict.ok).toBe(true);
    if (verdict.ok !== true) return;
    expect(verdict.answer.connect).toEqual({ connector: 'zoho' });
    expect(closingAnswer({ kind: 'done', text: 'Zoho is not connected yet.' } as never, zohoOff, zohoDeps).connect).toEqual({ connector: 'zoho' });
  });

  it('never keeps a Connect button the model asked for on its own', () => {
    const verdict = agentAnswerTool(deps).check({ line: 'All good.', citations: [], actions: [], connect: { connector: 'zoho' } }, messages);
    expect(verdict.ok).toBe(true);
    if (verdict.ok !== true) return;
    expect(verdict.answer).not.toHaveProperty('connect');
  });
});
