import { describe, expect, it } from 'vitest';

import {
  DEFAULT_MAJOR_STEPS,
  MILESTONE_STEP_IDS,
  complianceTaskEventWeight,
  isMajorStep,
  isMilestoneStep,
  majorStepsFor,
  registrationStatusWeight,
  statutoryStepWeight,
} from '@/lib/notifications/step-milestones';

/** Q9: one fixed list of major steps today, read through a getter that can take firm settings later. */
describe('major steps', () => {
  it('the getter returns the fixed list, with or without firm settings', () => {
    expect(majorStepsFor()).toBe(DEFAULT_MAJOR_STEPS);
    expect(majorStepsFor(null)).toBe(DEFAULT_MAJOR_STEPS);
    // A firm list is not read yet: it must not change the answer today.
    expect(majorStepsFor({ majorSteps: { registrations: ['draft'] } })).toBe(DEFAULT_MAJOR_STEPS);
    expect(isMajorStep('registrations', 'draft', { majorSteps: { registrations: ['draft'] } })).toBe(false);
  });

  it('incorporation reuses the milestone list (no second list)', () => {
    expect(DEFAULT_MAJOR_STEPS.incorporation).toBe(MILESTONE_STEP_IDS);
    for (const id of MILESTONE_STEP_IDS) {
      expect(isMajorStep('incorporation', id)).toBe(true);
      expect(isMilestoneStep(id)).toBe(true);
    }
    expect(isMajorStep('incorporation', 'not-a-step')).toBe(false);
  });

  it('registrations: the client must act, or the authority answered', () => {
    for (const s of ['needs-you', 'filed', 'query', 'approved', 'rejected']) expect(registrationStatusWeight(s)).toBe('major');
    for (const s of ['draft', 'in-progress', 'docs-received', '']) expect(registrationStatusWeight(s)).toBe('minor');
  });

  it('compliances: submitted for review, filed, acknowledged', () => {
    for (const s of ['submitted', 'filed', 'acknowledged']) expect(statutoryStepWeight(s)).toBe('major');
    for (const s of ['prepared', 'in-progress', 'rework']) expect(statutoryStepWeight(s)).toBe('minor');
  });

  it('compliance task events keep their old weights', () => {
    for (const e of ['created', 'assigned', 'submitted', 'sent_back', 'client_uploaded'] as const) {
      expect(complianceTaskEventWeight(e)).toBe('major');
    }
    for (const e of ['approved', 'comment'] as const) expect(complianceTaskEventWeight(e)).toBe('minor');
  });

  it('a blank key is never major', () => {
    expect(isMajorStep('compliances', null)).toBe(false);
    expect(isMajorStep('compliances', undefined)).toBe(false);
  });
});
