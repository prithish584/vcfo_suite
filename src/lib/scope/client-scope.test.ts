import { describe, expect, it } from 'vitest';
import {
  isScopeRegistration,
  isScopeService,
  linkedFilings,
  monthStart,
  registrationOff,
  registrationSuggestion,
  scopeRegistrationSteps,
  serviceOff,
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
