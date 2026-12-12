import { describe, expect, it } from 'vitest';
import { DIRECT_FLOW_STEP_IDS } from '@/lib/incorporation/pre-inc-direct-flow';
import {
  MILESTONE_STEP_IDS,
  isMilestoneStep,
  isProgressOnlyStepUpdate,
  isStepPopupMode,
} from '@/lib/notifications/step-milestones';

describe('step milestones', () => {
  it('lists the six SPICe milestones the owner chose', () => {
    expect([...MILESTONE_STEP_IDS].sort()).toEqual(['pre-10', 'pre-11', 'pre-12', 'pre-2', 'pre-3', 'pre-5']);
  });

  it('treats the draft and the signed board resolution as milestones', () => {
    expect(isMilestoneStep('pre-2')).toBe(true);
    expect(isMilestoneStep(' pre-3 ')).toBe(true);
    expect(isMilestoneStep('pre-1')).toBe(false);
    expect(isMilestoneStep(undefined)).toBe(false);
  });

  it('makes a submit on a minor direct-flow step a progress update', () => {
    const minor = [...DIRECT_FLOW_STEP_IDS].filter((id) => !MILESTONE_STEP_IDS.has(id));
    expect(minor.length).toBeGreaterThan(0);
    for (const id of minor) expect(isProgressOnlyStepUpdate('step_submitted', id)).toBe(true);
  });

  it('keeps milestone submits and every request to act loud', () => {
    expect(isProgressOnlyStepUpdate('step_submitted', 'pre-3')).toBe(false);
    expect(isProgressOnlyStepUpdate('step_submitted', 'pre-12')).toBe(false);
    expect(isProgressOnlyStepUpdate('step_waiting_on_lead', 'pre-1')).toBe(false);
    expect(isProgressOnlyStepUpdate('step_reopened', 'pre-1')).toBe(false);
    expect(isProgressOnlyStepUpdate('lead_requested_review', 'pre-2')).toBe(false);
    expect(isProgressOnlyStepUpdate('review_rejected', 'pre-2')).toBe(false);
    // Steps outside pre-incorporation are not part of this rule.
    expect(isProgressOnlyStepUpdate('step_submitted', 'post-1')).toBe(false);
    expect(isProgressOnlyStepUpdate('step_submitted', undefined)).toBe(false);
  });

  it('reads only the two popup modes', () => {
    expect(isStepPopupMode('milestones')).toBe(true);
    expect(isStepPopupMode('all')).toBe(true);
    expect(isStepPopupMode('none')).toBe(false);
  });
});
