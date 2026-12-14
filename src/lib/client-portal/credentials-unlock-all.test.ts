import { describe, expect, it } from 'vitest';
import {
  UNLOCK_ALL_SCOPE,
  grantSummary,
  isValidScope,
  otpAskPhrase,
  scopeLabel,
  scopesCovering,
  type CredSheet,
  type WireSheet,
} from './credentials';

/**
 * One code for all credentials (Farhath, 14 Dec 2026): a single
 * manager-approved OTP opens a Preview grant on the whole page, which must
 * cover every secret cell on every sheet and the PAN / TAN tiles.
 */
const sheets = {} as Record<CredSheet, WireSheet>;

describe('Unlock all (one code for all credentials)', () => {
  it('uses the page scope, which the server accepts', () => {
    expect(UNLOCK_ALL_SCOPE).toBe('page');
    expect(isValidScope(UNLOCK_ALL_SCOPE)).toBe(true);
  });

  it.each([
    'login|it|password',
    'reg|gst|password',
    'address|regd|line1',
    'kyc|aadhaar|director:1',
    'other|custom:abc|password',
    'ids|pan|value',
    'ids|tan|value',
  ])('a whole-page grant covers %s', (key) => {
    expect(scopesCovering(key)).toContain(UNLOCK_ALL_SCOPE);
  });

  it('names the ask in plain words in the email and the Access log', () => {
    expect(scopeLabel(sheets, [], UNLOCK_ALL_SCOPE)).toBe('all saved credentials');
    expect(otpAskPhrase('preview', UNLOCK_ALL_SCOPE, 'all saved credentials')).toBe('unlock all saved credentials');
    expect(otpAskPhrase('edit', 'tab:login', 'Login credentials')).toBe('edit Login credentials');
    expect(otpAskPhrase('reveal', 'cell:login|it|password', 'Income tax · Password')).toBe('reveal Income tax · Password');
  });

  it('logs how many saved secret values the unlock shows', () => {
    expect(grantSummary('preview', UNLOCK_ALL_SCOPE, 'all saved credentials', 'Ravi', 12)).toBe(
      'unlocked all saved credentials (12 saved secret values) · OTP approved by Ravi',
    );
    expect(grantSummary('preview', UNLOCK_ALL_SCOPE, 'all saved credentials', 'Ravi', 1)).toContain('(1 saved secret value)');
  });

  it('keeps the old log lines for other grants', () => {
    expect(grantSummary('reveal', 'cell:x|y|z', 'GST · Password', 'Ravi', 3)).toBe('revealed GST · Password · OTP approved by Ravi');
    expect(grantSummary('edit', 'tab:login', 'Login credentials', 'Ravi', 3)).toBe('started Edit · Login credentials · OTP approved by Ravi');
    expect(grantSummary('preview', 'tab:login', 'Login credentials', 'Ravi', 3)).toBe('started Preview · Login credentials · OTP approved by Ravi');
  });
});
