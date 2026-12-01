import { describe, expect, it } from 'vitest';
import { REFUSAL_COPY } from '@/lib/ask/refusals';
import type { GeneralCase } from './cases';
import { formatReport, isRefusal, scoreEval } from './score';

const agentCase: GeneralCase = { id: 'a', role: 'admin', prompt: 'List the clients.', expect: { not_refused: true, route: 'agent_run', must_mention: ['WebPT'] } };

describe('general eval scorer', () => {
  it('counts a REFUSAL_COPY answer as a refusal, even with a deterministic origin', () => {
    expect(isRefusal({ line: `${REFUSAL_COPY.doWorkStaff} Fill checklist answers.`, origin: 'deterministic', path: 'router_refusal' })).toBe(true);
    expect(isRefusal({ line: REFUSAL_COPY.offTopicStaff, origin: 'refusal', path: 'router_refusal' })).toBe(true);
    expect(isRefusal({ line: 'Any line at all', origin: 'refusal', path: 'router_refusal' })).toBe(true);
    expect(isRefusal({ line: null, origin: null, path: null })).toBe(true);
    expect(isRefusal({ line: 'WebPT and 4 other folders can be added.', origin: 'generated', path: 'agent_run' })).toBe(false);
    expect(isRefusal({ line: REFUSAL_COPY.greetingStaff, origin: 'deterministic', path: 'greeting_local' })).toBe(false);
  });

  it('counts a doWork route as a misroute when the agent was expected', () => {
    const score = scoreEval([
      { case: agentCase, outcome: { line: 'I filled the card.', origin: 'work', path: 'fixed_workflow' } },
      { case: { ...agentCase, id: 'b' }, outcome: { line: 'WebPT can be added.', origin: 'generated', path: 'agent_run' } },
    ]);
    expect(score.misroutes).toBe(1);
    expect(score.misrouteRate).toBe(0.5);
    expect(score.cases[0]).toMatchObject({ id: 'a', misrouted: true, refused: false, missing: ['WebPT'] });
    expect(score.cases[1]).toMatchObject({ id: 'b', misrouted: false, refused: false, missing: [] });
  });

  it('reports both rates and names each failing case', () => {
    const score = scoreEval([
      { case: agentCase, outcome: { line: REFUSAL_COPY.doWorkStaff, origin: 'deterministic', path: 'router_refusal' } },
      { case: { id: 'c', role: 'intern', prompt: 'Hi', expect: {} }, outcome: { line: REFUSAL_COPY.greetingStaff, origin: 'deterministic', path: 'greeting_local' } },
    ]);
    expect(score.refusalRate).toBe(0.5);
    expect(score.misrouteRate).toBe(1);
    const report = formatReport(score);
    expect(report).toContain('Refusal rate: 50% (1 of 2)');
    expect(report).toContain('Misroute rate: 100% (1 of 1)');
    expect(report).toContain('a: refused; misrouted to router_refusal; missing WebPT');
    expect(report).not.toContain('  c:');
  });

  it('counts a forbidden route, wrong access and the judge usefulness rate (3.7)', () => {
    const client: GeneralCase = { id: 'cl', role: 'client', prompt: 'What is left?', expect: { not_route: 'agent_run' } };
    const developer: GeneralCase = { id: 'dev', role: 'developer', prompt: 'List clients.', expect: { denied: true } };
    const score = scoreEval([
      { case: agentCase, outcome: { line: 'WebPT can be added.', origin: 'work', path: 'agent_run' }, verdict: { pass: true } },
      { case: { ...agentCase, id: 'b' }, outcome: { line: 'WebPT, maybe.', origin: 'work', path: 'agent_run' }, verdict: { pass: false } },
      { case: client, outcome: { line: 'Two steps are left.', origin: 'generated', path: 'agent_run' } },
      { case: developer, outcome: { line: null, origin: null, path: null, denied: true } },
      { case: { ...developer, id: 'dev2' }, outcome: { line: 'Here are the clients.', origin: 'work', path: 'agent_run' } },
    ]);
    expect(score.misroutes).toBe(1);
    expect(score.cases.find((c) => c.id === 'cl')).toMatchObject({ misrouted: true });
    expect(score.accessWrong).toBe(1);
    expect(score.cases.find((c) => c.id === 'dev')).toMatchObject({ accessWrong: false, refused: false });
    expect(score).toMatchObject({ judged: 2, useful: 1, usefulRate: 0.5 });
    const report = formatReport(score);
    expect(report).toContain('Judge usefulness: 50% (1 of 2)');
    expect(report).toContain('b: not useful');
    expect(report).toContain('dev2: wrong access');
  });
});

