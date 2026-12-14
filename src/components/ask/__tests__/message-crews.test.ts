import { describe, expect, it } from 'vitest';
import { closeCrew, handTo, newCrew, type AgentCrew } from '@/lib/ask/agent/crew';
import type { ThreadItem } from '../ask-context';
import { messageCrews } from '../AskThread';

const base = { citations: [], actions: [], origin: 'generated' as const, depth: 'normal' as const };
const at = (s: number) => new Date(Date.parse('2026-12-14T08:00:00Z') + s * 1000);

function run(start: number): AgentCrew {
  return handTo(handTo(newCrew(), 'intake', 1, at(start)), 'calendar', 2, at(start + 3));
}
const answer = (id: string, crew?: AgentCrew): ThreadItem => ({ id, kind: 'assistant', messageId: id, answer: { ...base, line: id, ...(crew ? { crew } : {}) } });
const question = (id: string): ThreadItem => ({ id, kind: 'user', text: id });

describe('messageCrews (the agents panel stays on its message)', () => {
  it('keeps each answer\'s agents panel on that answer after the work is done', () => {
    const thread = [question('q1'), answer('a1', closeCrew(run(0), 3, at(5))), question('q2'), answer('a2'), question('q3'), answer('a3', closeCrew(run(60), 3, at(66)))];
    const shown = messageCrews(thread, null);
    expect([...shown.keys()].sort()).toEqual(['a1', 'a3']);
  });

  it('shows one run once: the later message wins over an earlier one of the same run (a plan, then its result)', () => {
    const plan = run(0);
    const result = closeCrew(handTo(plan, 'drafter', 3, at(10)), 4, at(12));
    const shown = messageCrews([answer('plan', plan), question('Run'), answer('result', result)], null);
    expect([...shown.keys()]).toEqual(['result']);
  });

  it('hides a message\'s panel while the same run is shown live below', () => {
    const plan = run(0);
    const live = handTo(plan, 'drafter', 3, at(10));
    expect(messageCrews([answer('plan', plan)], live).size).toBe(0);
    expect(messageCrews([answer('other', run(90))], live).size).toBe(1);
  });
});
