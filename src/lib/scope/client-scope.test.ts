import { describe, expect, it } from 'vitest';
import {
  isScopePostStep,
  isScopeRegistration,
  isScopeService,
  linkedFilings,
  monthStart,
  postStepOff,
  postStepOffWarning,
  postStepSuggestion,
  registrationOff,
  registrationSuggestion,
  scopeHiddenSteps,
  scopeOffStepIds,
  scopePostSteps,
  scopeRegistrationSteps,
  serviceOff,
  stepsOff,
  withoutScopedOff,
  withScopeOff,
} from '@/lib/scope/client-scope';

describe('scope rules', () => {
  it('lists every registration step once', () => {
    const ids = scopeRegistrationSteps().map((s) => s.id);
    expect(ids.length).toBeGreaterThan(10);
    expect(new Set(ids).size).toBe(ids.length);
    expect(isScopeRegistration('reg-15')).toBe(true);
    expect(isScopeRegistration('mca-msme-1-apr')).toBe(false);
  });

  it('keeps service ids apart from obligation ids', () => {
    expect(isScopeService('svc-labour-registers')).toBe(true);
    expect(isScopeService('labour-registers')).toBe(false);
  });

  it('suggests MSME registration from its question', () => {
    expect(registrationSuggestion('reg-15', { 'MSME-01': true }).suggest).toBe('on');
    expect(registrationSuggestion('reg-15', { 'MSME-01': false }).suggest).toBe('off');
    expect(registrationSuggestion('reg-15', {}).suggest).toBe('check');
    expect(registrationSuggestion('reg-15', null).suggest).toBe('check');
  });

  it('leaves MSME-1 on by default when MSME registration is turned off', () => {
    const linked = linkedFilings('reg-15');
    expect(linked.map((f) => f.obligationId).sort()).toEqual(['mca-msme-1-apr', 'mca-msme-1-oct']);
    expect(linked.every((f) => !f.stopByDefault && f.caution)).toBe(true);
  });

  it('reads what is off from the engagement', () => {
    const off = { registrations: ['reg-15'], services: ['svc-mis'] };
    expect(registrationOff(off, 'reg-15')).toBe(true);
    expect(registrationOff(off, 'reg-1')).toBe(false);
    expect(registrationOff(null, 'reg-15')).toBe(false);
    expect(serviceOff(off, 'svc-mis')).toBe(true);
    expect(serviceOff(undefined, 'svc-budget')).toBe(false);
  });

  it('gives the first day of the month', () => {
    expect(monthStart(new Date(2026, 11, 14))).toBe('2026-12-01');
  });
});

describe('withScopeOff', () => {
  it('returns the same state when nothing is off', () => {
    const state = { 'reg-15': { status: 'pending' } };
    expect(withScopeOff(state, [])).toBe(state);
    expect(withScopeOff(state, null)).toBe(state);
  });

  it('marks off registrations not needed without touching the original', () => {
    const state: Record<string, { status?: unknown; note?: string }> = { 'reg-15': { status: 'pending', note: 'x' } };
    const out = withScopeOff(state, ['reg-15', 'reg-9']);
    expect(out['reg-15']).toEqual({ status: 'not-applicable', note: 'x' });
    expect(out['reg-9']).toEqual({ status: 'not-applicable' });
    expect(state['reg-15']!.status).toBe('pending');
  });
});

describe('post-incorporation scope (owner request 14 Dec 2026)', () => {
  it('lists the 12 post-incorporation steps once, numbered in phase order', () => {
    const steps = scopePostSteps();
    expect(steps).toHaveLength(12);
    expect(new Set(steps.map((s) => s.id)).size).toBe(12);
    expect(steps.map((s) => s.step)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(isScopePostStep('post-7')).toBe(true);
    expect(isScopePostStep('pre-1')).toBe(false);
    expect(isScopePostStep('reg-15')).toBe(false);
  });

  it('suggests FC-GPR and the nominee from the client set-up, and nothing for the other steps', () => {
    expect(postStepSuggestion('post-7', { ownershipType: 'independent' })?.suggest).toBe('off');
    expect(postStepSuggestion('post-7', { ownershipType: 'subsidiary', companyType: 'domestic' })?.suggest).toBe('off');
    expect(postStepSuggestion('post-7', { ownershipType: 'subsidiary', companyType: 'foreign' })?.suggest).toBe('on');
    expect(postStepSuggestion('post-7', { ownershipType: 'subsidiary' })?.suggest).toBe('check');
    expect(postStepSuggestion('post-8', { ownershipType: 'independent' })?.suggest).toBe('off');
    expect(postStepSuggestion('post-8', { ownershipType: 'subsidiary' })?.suggest).toBe('on');
    expect(postStepSuggestion('post-1', { ownershipType: 'independent' })).toBeNull();
  });

  it('warns when a step other steps read from is turned off', () => {
    expect(postStepOffWarning('post-4')).toMatch(/SH-1/);
    expect(postStepOffWarning('post-5')).toMatch(/SH-4/);
    expect(postStepOffWarning('post-9')).toBeNull();
  });

  it('reads the off steps and hides them with the off registrations', () => {
    const off = { registrations: ['reg-15'], steps: ['post-7', 'post-8'], services: [] };
    expect(stepsOff(off)).toEqual(['post-7', 'post-8']);
    expect(stepsOff({ registrations: [], services: [] })).toEqual([]);
    expect(postStepOff(off, 'post-7')).toBe(true);
    expect(postStepOff(off, 'post-1')).toBe(false);
    expect(scopeOffStepIds(off)).toEqual(['reg-15', 'post-7', 'post-8']);
    expect(scopeHiddenSteps(null)).toBeNull();
    expect([...(scopeHiddenSteps(off) ?? [])]).toEqual(['reg-15', 'post-7', 'post-8']);
  });

  it('leaves off steps out of a list and marks them not needed in the state', () => {
    const items = [{ id: 'post-1' }, { id: 'post-7' }, { id: 'post-8' }];
    expect(withoutScopedOff(items, new Set(['post-7'])).map((i) => i.id)).toEqual(['post-1', 'post-8']);
    expect(withoutScopedOff(items, null)).toEqual(items);
    const out = withScopeOff({ 'post-7': { status: 'in-progress' } }, scopeOffStepIds({ registrations: [], steps: ['post-7'], services: [] }));
    expect(out['post-7']!.status).toBe('not-applicable');
  });
});
