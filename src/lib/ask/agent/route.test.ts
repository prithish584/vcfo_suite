import { describe, expect, it } from 'vitest';
import { isOpenMultiStep } from './route';

describe('isOpenMultiStep', () => {
  it('sends a chain of look-ups to the agent', () => {
    expect(isOpenMultiStep('ops_query', 'Check which clients are waiting on the NOC and draft a reminder to each')).toBe(true);
    expect(isOpenMultiStep('project_status', 'For each of my projects, what is overdue and what should I do first?')).toBe(true);
    expect(isOpenMultiStep('ops_query', 'Compare Routeware and Trial on what is left before filing')).toBe(true);
  });

  it('keeps one-list questions and other intents on the cheap paths', () => {
    expect(isOpenMultiStep('ops_query', 'Which clients are waiting on us?')).toBe(false);
    expect(isOpenMultiStep('explain', 'Explain step by step how SPICe+ works')).toBe(false);
    expect(isOpenMultiStep('fact', 'For each client, how many are incorporated?')).toBe(false);
    expect(isOpenMultiStep('ops_query', 'compare')).toBe(false);
  });
});
