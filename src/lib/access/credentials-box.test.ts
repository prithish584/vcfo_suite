import { describe, expect, it } from 'vitest';
import { ACCESS_MODULES, defaultKeysFor } from './catalog';
import { CREDENTIALS_EDIT, CREDENTIALS_VIEW, editsCredentials, seesCredentials } from './credentials-box';

describe('Client credentials box', () => {
  it('is ticked for every staff profile by default, so day one is the same as before', () => {
    for (const level of ['intern', 'manager', 'admin'] as const) {
      expect(defaultKeysFor(level)).toContain(CREDENTIALS_VIEW);
      expect(defaultKeysFor(level)).toContain(CREDENTIALS_EDIT);
    }
    const mod = ACCESS_MODULES.find((m) => m.id === 'credentials');
    expect(mod?.sensitive).toBe(true);
    expect(mod?.actions.create).toBeUndefined();
    expect(mod?.pages ?? []).toEqual([]);
  });

  it('follows the box for staff', () => {
    expect(seesCredentials({ role: 'intern', access: [CREDENTIALS_VIEW] })).toBe(true);
    expect(seesCredentials({ role: 'intern', access: [] })).toBe(false);
    expect(editsCredentials({ role: 'manager', access: [CREDENTIALS_VIEW] })).toBe(false);
    expect(editsCredentials({ role: 'admin', access: [CREDENTIALS_EDIT] })).toBe(true);
  });

  it('keeps the old rule when keys are not loaded, and the super admin always has it', () => {
    expect(seesCredentials({ role: 'intern' })).toBe(true);
    expect(editsCredentials({ role: 'manager' })).toBe(true);
    expect(seesCredentials({ role: 'super_admin', access: [] })).toBe(true);
  });

  it('is never a way in for a client (clients use the manager-approved OTP)', () => {
    expect(seesCredentials({ role: 'client', access: [CREDENTIALS_VIEW] })).toBe(false);
    expect(editsCredentials({ role: 'client', access: [CREDENTIALS_EDIT] })).toBe(false);
    expect(seesCredentials(null)).toBe(false);
  });
});
