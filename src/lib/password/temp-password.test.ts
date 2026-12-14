import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { SHARED_TEMP_PASSWORD, newPasswordProblem } = await import('./temp-password');
const { TEMP_PASSWORD } = await import('@/views/admin/firm-people/types');
const { DEFAULT_CLIENT_TEMP_PASSWORD } = await import('@/lib/api/schemas');
const formUtils = await import('@/components/admin/create-project-form-utils');

describe('newPasswordProblem (server only)', () => {
  it('applies the basic rules first', () => {
    expect(newPasswordProblem('old-password-1', 'short')).toBe('password_too_short');
    expect(newPasswordProblem('same-password-9', 'same-password-9')).toBe('password_same_as_current');
    expect(newPasswordProblem('old-password-1', 'river-lamp-orange-42')).toBeNull();
  });

  it('refuses the shared temporary password in any letter case, padded to the minimum length', () => {
    const padded = `${SHARED_TEMP_PASSWORD}   `;
    expect(newPasswordProblem('other-old-pass', padded)).toBe('password_is_temporary');
    expect(newPasswordProblem('other-old-pass', padded.toLowerCase())).toBe('password_is_temporary');
    expect(newPasswordProblem('other-old-pass', `xx${SHARED_TEMP_PASSWORD}xx`)).toBeNull();
  });

  it('also refuses the other temporary passwords it is given, such as the client one', () => {
    expect(newPasswordProblem('other-old-pass', 'Client-Temp-77', ['client-temp-77'])).toBe('password_is_temporary');
    expect(newPasswordProblem('other-old-pass', 'river-lamp-orange-42', ['Client-Temp-77'])).toBeNull();
  });
});

describe('the change-password page bundle', () => {
  it('holds neither the temporary password nor the server-only module', () => {
    for (const file of ['src/lib/password/policy.ts', 'src/views/auth/ChangePasswordPage.tsx', 'src/components/auth/PasswordChangeGate.tsx']) {
      const text = readFileSync(join(process.cwd(), file), 'utf8');
      expect(text, file).not.toContain(SHARED_TEMP_PASSWORD);
      expect(text, file).not.toMatch(/from ['"][^'"]*temp-password['"]/);
    }
  });
});

describe('the temporary password the admin screens prefill', () => {
  it('is the same value the server refuses', () => {
    expect(TEMP_PASSWORD).toBe(SHARED_TEMP_PASSWORD);
    expect(DEFAULT_CLIENT_TEMP_PASSWORD).toBe(SHARED_TEMP_PASSWORD);
    expect(formUtils.DEFAULT_CLIENT_TEMP_PASSWORD).toBe(SHARED_TEMP_PASSWORD);
  });
});
