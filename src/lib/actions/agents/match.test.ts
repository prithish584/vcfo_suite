import { describe, expect, it } from 'vitest';
import type { AgentRunView } from '@/lib/agent-runs/contract';
import { loginLabelFromText, matchRuns, periodFromText } from './match';

const TODAY = '2026-11-29';

describe('periodFromText', () => {
  it.each([
    ['start GSTR-3B for Kestrel for October', '102026'],
    ['GSTR-3B Oct 2025', '102025'],
    ['GSTR-1 for november', '112025'],
    ['GSTR-1 for Sept 26', '092026'],
    ['GSTR-3B for Kestrel', null],
    ['you may start GSTR-3B', null],
    ['GSTR-3B May 2026', '052026'],
  ])('%s is %s', (text, period) => {
    expect(periodFromText(text, 'gstr3b', TODAY)).toBe(period);
  });

  it('reads a financial year for an annual return only', () => {
    expect(periodFromText('GSTR-9 for FY 2025-26', 'gstr9', TODAY)).toBe('032026');
    expect(periodFromText('GSTR-9 for 2024-2025', 'gstr9', TODAY)).toBe('032025');
    expect(periodFromText('GSTR-9 for 2024-26', 'gstr9', TODAY)).toBeNull();
    expect(periodFromText('GSTR-9 for October', 'gstr9', TODAY)).toBeNull();
  });
});

describe('loginLabelFromText', () => {
  it('reads the label the person named, never anything else', () => {
    expect(loginLabelFromText('start SPICe+ Part A for Kestrel with login kestrel-mca')).toBe('kestrel-mca');
    expect(loginLabelFromText('using the MCA login asha@sbc.test')).toBe('asha@sbc.test');
    expect(loginLabelFromText('start SPICe+ Part A for Kestrel')).toBeNull();
  });
});

describe('matchRuns', () => {
  const v = (over: Partial<AgentRunView>): AgentRunView => ({ id: 'x', kind: 'gst', status: 'running', taskId: 'gstr-3b', companyName: 'Kestrel Foods Pvt Ltd', agentName: 'GSTR-3B Agent', ...over }) as AgentRunView;

  it('keeps open runs of the named agent and client', () => {
    const runs = [v({ id: 'a' }), v({ id: 'b', companyName: 'Trial Private Ltd' }), v({ id: 'c', status: 'done' }), v({ id: 'd', taskId: 'spice-a' }), v({ id: 'e', kind: 'ask', taskId: null })];
    expect(matchRuns(runs, {}).map((r) => r.id)).toEqual(['a', 'b', 'd', 'e']);
    expect(matchRuns(runs, { taskId: 'gstr-3b' }).map((r) => r.id)).toEqual(['a', 'b']);
    expect(matchRuns(runs, { taskId: 'gstr-3b', company: 'kestrel' }).map((r) => r.id)).toEqual(['a']);
    expect(matchRuns(runs, { chat: true }).map((r) => r.id)).toEqual(['e']);
  });
});
