import { describe, expect, it } from 'vitest';
import { answerBlockSchema } from '@/data/ask/blocks';
import type { AgentRunView } from '@/lib/agent-runs/contract';
import type { BeforeFillItem } from '@/lib/card-agents/before-fill';
import { agentRunBlockFromView, agentRunBlocksFromTool, agentRunViewsOf, beforeFillBlock } from './from-agent-runs';
import { agentRunTemplate } from './written';

const ROW = '00000000-0000-4000-8000-0000000000aa';

function view(over: Partial<AgentRunView> = {}): AgentRunView {
  return {
    id: `session:${ROW}`,
    kind: 'session',
    table: 'live_browser_sessions',
    rowId: ROW,
    route: 'browser',
    status: 'running',
    rawStatus: 'running',
    label: 'Running',
    taskId: 'spice-a',
    agentName: 'Name Reservation Agent',
    engagementId: 'eng-k',
    companyName: 'Kestrel Foods',
    gate: null,
    progress: { done: 6, total: 8, text: 'Filling the company name' },
    startedAt: '2026-11-29T10:00:00.000Z',
    endedAt: null,
    startedBy: 'Asha',
    result: null,
    error: null,
    href: '/app/lead/engagements/kestrel/step/name',
    controls: ['status', 'pause', 'cancel'],
    ...over,
  };
}

describe('agentRunBlockFromView', () => {
  it('draws a running session with its progress and the controls that fit now', () => {
    const block = agentRunBlockFromView(view());
    expect(block).toEqual({
      type: 'agentRun',
      agent: 'Name Reservation Agent',
      company: 'Kestrel Foods',
      status: 'Running',
      tone: 'prog',
      progress: 0.75,
      steps: [],
      href: '/app/lead/engagements/kestrel/step/name',
      runId: `session:${ROW}`,
      controls: ['pause', 'cancel'],
    });
    expect(answerBlockSchema.safeParse(block).success).toBe(true);
  });

  it('says what a run waits for at its gate, in words', () => {
    expect(agentRunBlockFromView(view({ status: 'waiting_person', label: 'Your turn: log in', gate: 'LOGIN' }))).toMatchObject({ tone: 'warn', waitingFor: 'you to log in on the portal and type any captcha' });
    expect(agentRunBlockFromView(view({ kind: 'gst', id: `gst:${ROW}`, status: 'waiting_person', label: 'Your turn: certifier checks', gate: 'CHECKS', progress: { done: 0, total: 0, text: 'Oct 2026' } }))).toMatchObject({
      waitingFor: 'the certifier to check the figures',
    });
    expect(agentRunBlockFromView(view({ status: 'waiting_person', gate: 'NEW', progress: { done: 0, total: 0, text: 'Type the OTP on the portal tab.' } }))?.waitingFor).toBe('Type the OTP on the portal tab.');
  });

  it('gives a paused run Resume, an ended run no buttons, and keeps the agent name in full', () => {
    expect(agentRunBlockFromView(view({ status: 'paused', label: 'Paused', controls: ['status', 'resume', 'cancel'] }))).toMatchObject({ tone: 'idle', controls: ['resume', 'cancel'] });
    const done = agentRunBlockFromView(view({ kind: 'gst', id: `gst:${ROW}`, agentName: 'GSTR-3B Agent', status: 'done', label: 'Filed', controls: ['status'] }));
    expect(done).toMatchObject({ agent: 'GSTR-3B Agent', tone: 'ok', status: 'Filed', runId: `gst:${ROW}` });
    expect(done).not.toHaveProperty('controls');
  });

  it('drops an outside link and carries no run id for a malformed one', () => {
    expect(agentRunBlockFromView(view({ href: 'https://evil.test/x' }))).not.toHaveProperty('href');
    const odd = agentRunBlockFromView(view({ id: 'session:nope' }));
    expect(odd).not.toHaveProperty('runId');
    expect(odd).not.toHaveProperty('controls');
  });
});

describe('agentRunBlocksFromTool', () => {
  it('draws at most three runs, none for a client, and drops malformed rows', () => {
    const result = { count: 5, top: [view(), view(), { id: 1 }, view(), view()] };
    expect(agentRunViewsOf(result)).toHaveLength(4);
    expect(agentRunBlocksFromTool(result, 'admin')).toHaveLength(3);
    expect(agentRunBlocksFromTool(result, 'client')).toEqual([]);
  });
});

describe('the agentRun template', () => {
  const ctx = (result: unknown) => ({ shell: 'admin' as const, toolResults: [{ name: 'listAgentRuns', input: {}, result }] });

  it('draws the run the model named from this turn’s read, never from its words', () => {
    const result = { count: 2, top: [view(), view({ id: `gst:${ROW}`, kind: 'gst', agentName: 'GSTR-3B Agent', status: 'waiting_person', label: 'Your turn: consent OTP', gate: 'OTP' })] };
    const block = agentRunTemplate.hydrate({ t: 'agentRun', s: 'GSTR-3B Agent|Done|ok|Kestrel', i: [] }, ctx(result));
    expect(block).toMatchObject({ agent: 'GSTR-3B Agent', status: 'Your turn: consent OTP', tone: 'warn', runId: `gst:${ROW}` });
  });

  it('falls back to the model’s slots with no read, and then carries no run id', () => {
    const block = agentRunTemplate.hydrate({ t: 'agentRun', s: 'GST registration|Waiting|warn|Acme', i: ['Read papers|done'] }, { shell: 'admin', toolResults: [] });
    expect(block).toMatchObject({ agent: 'GST registration', status: 'Waiting' });
    expect(block).not.toHaveProperty('runId');
  });
});

describe('beforeFillBlock', () => {
  const item = (over: Partial<BeforeFillItem>): BeforeFillItem => ({ key: 'k', label: 'L', kind: 'value', status: 'ready', required: true, source: 'tool', ...over });

  it('lists required gaps first, shows no value, and marks portal-only fields', () => {
    const block = beforeFillBlock(
      [
        item({ key: 'a', label: 'Company name', value: 'Kestrel Foods' }),
        item({ key: 'b', label: 'Portal field', status: 'missing', portalOnly: true }),
        item({ key: 'c', label: 'NIC code', status: 'missing', where: 'Type it on step 3' }),
        item({ key: 'd', label: 'GSTN consent', status: 'confirm', required: false, where: 'The client gives the consent OTP when the run asks' }),
      ],
      'Before I fill: SPICe+',
    );
    expect(block).toEqual({
      type: 'checklist',
      title: 'Before I fill: SPICe+',
      items: [
        { label: 'NIC code', state: 'missing', note: 'Type it on step 3' },
        { label: 'Portal field', state: 'next', note: 'You type it on the portal' },
        { label: 'GSTN consent', state: 'now', note: 'The client gives the consent OTP when the run asks' },
        { label: 'Company name', state: 'done' },
      ],
    });
    expect(JSON.stringify(block)).not.toContain('Kestrel Foods');
  });

  it('draws nothing for an empty list', () => {
    expect(beforeFillBlock([], 'x')).toBeNull();
  });
});
