import { describe, expect, it } from 'vitest';
import { CLIENT_CASES, DEC1_CASES, DEVELOPER_CASES, GENERAL_CASES, M1_CASES, M3_CASES, M3_STAFF_CASES } from './cases';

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

describe('Ask VCFO general eval: the full set (3.7)', () => {
  it('has 60 prompts with unique ids: the 20 M1 cases and the 40 M3 cases', () => {
    expect(GENERAL_CASES).toHaveLength(60);
    expect(GENERAL_CASES).toEqual([...M1_CASES, ...M3_CASES]);
    expect(new Set([...GENERAL_CASES, ...CLIENT_CASES].map((c) => c.id)).size).toBe(GENERAL_CASES.length + CLIENT_CASES.length);
  });

  it('spans admin, manager, intern, super admin and developer', () => {
    expect(new Set(GENERAL_CASES.map((c) => c.role))).toEqual(new Set(['admin', 'manager', 'intern', 'super_admin', 'developer']));
  });

  it('covers every kind of question the spec names, with a judged usefulness line on each M3 staff case', () => {
    for (const kind of ['data', 'connector', 'calc', 'data-needed', 'plan', 'decide', 'offtopic', 'followup']) {
      expect(M3_STAFF_CASES.filter((c) => c.id.startsWith(`m3-${kind}-`)).length, kind).toBeGreaterThanOrEqual(3);
    }
    for (const c of M3_STAFF_CASES) {
      expect(c.expect, c.id).toMatchObject({ not_refused: true, route: 'agent_run' });
      expect(c.expect.useful, c.id).toBeTruthy();
      expect(c.mock?.reply, c.id).toBeTruthy();
      // The scripted reply names what the case says it must, so a mismatch is a case bug, not a pass.
      for (const word of c.expect.must_mention ?? []) expect(c.mock!.reply!.toLowerCase(), `${c.id}: ${word}`).toContain(word.toLowerCase());
    }
    expect(M3_STAFF_CASES.filter((c) => c.mock?.agentTools?.length).length).toBeGreaterThanOrEqual(8);
  });

  it('keeps the developer out of Ask and checks a client set that must not reach the staff agent', () => {
    for (const c of DEVELOPER_CASES) expect(c).toMatchObject({ role: 'developer', expect: { denied: true } });
    expect(CLIENT_CASES.length).toBeGreaterThanOrEqual(5);
    for (const c of CLIENT_CASES) expect(c).toMatchObject({ role: 'client', expect: { not_refused: true, not_route: 'agent_run' } });
  });
});

