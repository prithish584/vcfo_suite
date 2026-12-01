import { describe, expect, it } from 'vitest';
import { DEC1_CASES, GENERAL_CASES, M1_CASES } from './cases';

describe('Ask VCFO general eval: the M1 subset', () => {
  it('has exactly 20 M1 cases, all in the general set', () => {
    expect(M1_CASES).toHaveLength(20);
    for (const c of M1_CASES) expect(GENERAL_CASES).toContain(c);
  });

  it('covers every staff role', () => {
    const roles = new Set(M1_CASES.map((c) => c.role));
    for (const role of ['admin', 'manager', 'intern'] as const) expect(roles.has(role), role).toBe(true);
  });

  it('holds the four prompts of the 1 Dec chat', () => {
    const prompts = M1_CASES.map((c) => c.prompt.toLowerCase());
    expect(DEC1_CASES).toHaveLength(4);
    for (const needle of ['sharepoint that can be added', 'for all', 'create webpt', 'search for a similar name']) {
      expect(prompts.some((p) => p.includes(needle)), needle).toBe(true);
    }
  });

  it('covers off-topic, decide-for-me and follow-up prompts, and expects no refusal from staff', () => {
    const intents = new Set(M1_CASES.map((c) => c.mock?.guard?.intent));
    expect(intents.has('off_topic')).toBe(true);
    expect(intents.has('decision_request')).toBe(true);
    expect(M1_CASES.some((c) => c.id.includes('followup'))).toBe(true);
    expect(M1_CASES.some((c) => c.id.includes('plan'))).toBe(true);
    for (const c of M1_CASES) expect(c.expect.not_refused, c.id).toBe(true);
  });
});
