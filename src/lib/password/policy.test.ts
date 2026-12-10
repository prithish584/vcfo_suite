import { describe, expect, it } from 'vitest';
import {
  MICROSOFT_AUTH_METHOD,
  MIN_NEW_PASSWORD_LENGTH,
  afterPasswordChangePath,
  basicPasswordProblem,
  changePasswordFormError,
  effectiveMustChangePassword,
} from './policy';

describe('basicPasswordProblem', () => {
  it('accepts a long password that differs from the current one', () => {
    expect(basicPasswordProblem('old-password-1', 'river-lamp-orange-42')).toBeNull();
  });

  it(`refuses a password shorter than ${MIN_NEW_PASSWORD_LENGTH} characters`, () => {
    expect(basicPasswordProblem('old-password-1', 'short1!')).toBe('password_too_short');
    expect(basicPasswordProblem('old-password-1', 'x'.repeat(MIN_NEW_PASSWORD_LENGTH))).toBeNull();
  });

  it('refuses the current password', () => {
    expect(basicPasswordProblem('same-password-9', 'same-password-9')).toBe('password_same_as_current');
  });

  it('refuses a password longer than 128 characters', () => {
    expect(basicPasswordProblem('old-password-1', 'y'.repeat(129))).toBe('password_too_long');
  });
});

describe('changePasswordFormError', () => {
  it('asks for each missing or wrong part in turn', () => {
    expect(changePasswordFormError('', 'river-lamp-orange-42', 'river-lamp-orange-42')).toMatch(/current password/);
    expect(changePasswordFormError('old-password-1', 'short', 'short')).toMatch(/at least 10/);
    expect(changePasswordFormError('old-password-1', 'river-lamp-orange-42', 'river-lamp-orange-43')).toMatch(/do not match/);
    expect(changePasswordFormError('old-password-1', 'river-lamp-orange-42', 'river-lamp-orange-42')).toBeNull();
  });
});

describe('effectiveMustChangePassword', () => {
  it('follows the database flag for a password sign-in', () => {
    expect(effectiveMustChangePassword({ flag: true, isDemo: false })).toBe(true);
    expect(effectiveMustChangePassword({ flag: false, isDemo: false })).toBe(false);
    expect(effectiveMustChangePassword({ flag: null, isDemo: null })).toBe(false);
  });

  it('never forces a demo login or a Microsoft sign-in', () => {
    expect(effectiveMustChangePassword({ flag: true, isDemo: true })).toBe(false);
    expect(effectiveMustChangePassword({ flag: true, isDemo: false, authMethod: MICROSOFT_AUTH_METHOD })).toBe(false);
  });
});

describe('afterPasswordChangePath', () => {
  it('returns a same-site path the person asked for', () => {
    expect(afterPasswordChangePath('/app/admin/dashboard')).toBe('/app/admin/dashboard');
    expect(afterPasswordChangePath('/receivables?invoice=1#row')).toBe('/receivables?invoice=1#row');
  });

  it('falls back to the home page for other hosts and tricks', () => {
    expect(afterPasswordChangePath(null)).toBe('/');
    expect(afterPasswordChangePath('')).toBe('/');
    expect(afterPasswordChangePath('https://evil.example')).toBe('/');
    expect(afterPasswordChangePath('//evil.example')).toBe('/');
    expect(afterPasswordChangePath('/\\evil.example')).toBe('/');
    expect(afterPasswordChangePath('\\/evil.example')).toBe('/');
    expect(afterPasswordChangePath('/\t/evil.example')).toBe('/');
    expect(afterPasswordChangePath('/%09/evil.example')).toBe('/');
    expect(afterPasswordChangePath('/%0A/evil.example')).toBe('/');
    expect(afterPasswordChangePath('/%5Cevil.example')).toBe('/');
    expect(afterPasswordChangePath('/%5C%5Cevil.example')).toBe('/');
    expect(afterPasswordChangePath('javascript:alert(1)')).toBe('/');
  });

  it('never returns to the change-password page', () => {
    expect(afterPasswordChangePath('/change-password')).toBe('/');
    expect(afterPasswordChangePath('/change-password?next=%2Fapp')).toBe('/');
  });
});
