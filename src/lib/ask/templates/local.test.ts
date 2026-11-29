import { describe, expect, it, vi } from 'vitest';
import { answerLocalTemplate, matchLocalTemplate } from './local';

describe('matchLocalTemplate', () => {
  it.each([
    ['What is overdue?', 'listOverdueAndDueSoon'],
    ["what's overdue", 'listOverdueAndDueSoon'],
    ['Show me the overdue filings', 'listOverdueAndDueSoon'],
    ['Which filings are overdue?', 'listOverdueAndDueSoon'],
    ['what is due this week', 'listOverdueAndDueSoon'],
    ['What is waiting on the client?', 'listWaitingOnClient'],
    ['which projects are waiting on clients', 'listWaitingOnClient'],
    ['What needs my approval?', 'listApprovalsInbox'],
    ['what is waiting for my approval', 'listApprovalsInbox'],
    ['pending approvals', 'listApprovalsInbox'],
    ['What is running?', 'listAgentRuns'],
    ['which agents are running now', 'listAgentRuns'],
    ['show my agent runs', 'listAgentRuns'],
    ['open agent runs', 'listAgentRuns'],
    ['My day', 'getMyDay'],
    ['Plan my day', 'getMyDay'],
    ['What should I do first?', 'getMyDay'],
    ['my tasks', 'listTasks'],
    ['Show me my open tasks', 'listTasks'],
    ['What are my steps?', 'listMySteps'],
    ['What is stuck?', 'listStuck'],
    ['which projects are stuck', 'listStuck'],
    ['firm pulse', 'getFirmPulse'],
  ])('%s is the %s list', (message, tool) => {
    expect(matchLocalTemplate(message)?.tool).toBe(tool);
  });

  it.each([
    'What is overdue for Acme?',
    'What is overdue and why did the client not reply to the reminder we sent last week about it?',
    'Is GSTR-3B overdue?',
    'Why is Acme stuck?',
    'What is stuck on the name reservation step',
    'Which approvals have waited the longest?',
    'Which approvals have been waiting the longest?',
    'How many filings are overdue this year?',
    'Should I approve the pending approvals?',
    'What does waiting on the client mean?',
    'What is running late for Acme?',
    'Is the GSTR-3B agent running for Kestrel?',
    'my tasks for Kestrel',
    'Create a task for my day',
    'What is a DIN?',
    'overdue penalty for AOC-4',
    '',
  ])('"%s" falls through to the router', (message) => {
    expect(matchLocalTemplate(message)).toBeNull();
  });

  it('derives the arguments the tool needs', () => {
    expect(matchLocalTemplate('what is overdue')?.input).toEqual({ days: 7 });
    expect(matchLocalTemplate('my tasks')?.input).toEqual({ mine: true });
  });
});

describe('answerLocalTemplate', () => {
  const overdue = matchLocalTemplate('what is overdue')!;

  it('writes the count into a fixed sentence and attaches the block', async () => {
    const run = vi.fn(async () => ({ count: 14, top: [{ engagementId: 'acme', company: 'Acme India', item: 'GSTR-3B', dueDate: '2026-10-20', overdue: true }] }));
    const answer = await answerLocalTemplate(overdue, run, { shell: 'admin', linkBase: '/app/admin' });
    expect(run).toHaveBeenCalledWith('listOverdueAndDueSoon', { days: 7 });
    expect(answer).toMatchObject({
      line: '14 filings are overdue or due in the next 7 days.',
      origin: 'deterministic',
      citations: [{ id: 'listOverdueAndDueSoon' }],
      blocks: [{ type: 'deadlines', title: 'Overdue and due soon (1 of 14)', items: [{ label: 'GSTR-3B', date: '20 Oct 2026' }] }],
    });
  });

  it('says so plainly when the list is empty, with no block', async () => {
    const answer = await answerLocalTemplate(overdue, async () => ({ count: 0, top: [] }), { shell: 'admin' });
    expect(answer?.line).toBe('Nothing is overdue or due in the next 7 days.');
    expect(answer?.blocks).toBeUndefined();
  });

  it('uses the singular for one row', async () => {
    const tasks = matchLocalTemplate('my tasks')!;
    const answer = await answerLocalTemplate(tasks, async () => ({ count: 1, top: [{ engagementId: 'acme', company: 'Acme India', title: 'Call', status: 'not-started', dueAt: null }] }), { shell: 'admin', linkBase: '/app/manager' });
    expect(answer?.line).toBe('You have 1 open task.');
    expect(answer?.blocks?.[0]).toMatchObject({ type: 'records', items: [{ title: 'Call', status: 'Not started' }] });
  });

  it('draws the firm counts', async () => {
    const pulse = matchLocalTemplate('firm pulse')!;
    const answer = await answerLocalTemplate(pulse, async () => ({ activeProjects: 3, waitingOnClients: 1, pendingApprovals: 0, overdueFilings: 2 }), { shell: 'admin' });
    expect(answer?.line).toContain('3 projects are active');
    expect(answer?.blocks?.[0]).toMatchObject({ type: 'kpis' });
  });

  it('gives the question back to the router when the tool cannot answer', async () => {
    expect(await answerLocalTemplate(overdue, async () => ({ error: 'not_available' }), { shell: 'admin' })).toBeNull();
    expect(await answerLocalTemplate(overdue, async () => null, { shell: 'admin' })).toBeNull();
    expect(await answerLocalTemplate(overdue, async () => ({ rows: [] }), { shell: 'admin' })).toBeNull();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await answerLocalTemplate(overdue, async () => Promise.reject(new Error('down')), { shell: 'admin' })).toBeNull();
  });

  it('never runs in the client shell', async () => {
    const run = vi.fn(async () => ({ count: 1, top: [] }));
    expect(await answerLocalTemplate(overdue, run, { shell: 'client' })).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });
});
