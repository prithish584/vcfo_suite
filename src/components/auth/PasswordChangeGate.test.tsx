import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

/** Audit I-058: a session that says "must change" opens /change-password from any other page. */

let user: Record<string, unknown> | undefined;
let pathname = '/app/admin/dashboard';
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: user ? { user } : null }) }));
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));

const { PasswordChangeGate } = await import('./PasswordChangeGate');
const replace = vi.fn();

beforeEach(() => {
  replace.mockReset();
  pathname = '/app/admin/dashboard';
  vi.stubGlobal('location', { ...window.location, search: '?tab=1', replace });
});
afterEach(() => vi.unstubAllGlobals());

describe('PasswordChangeGate', () => {
  it('opens the change-password page and keeps the current page as next', () => {
    user = { mustChangePassword: true };
    render(<PasswordChangeGate />);
    expect(replace).toHaveBeenCalledWith('/change-password?next=%2Fapp%2Fadmin%2Fdashboard%3Ftab%3D1');
  });

  it('stays put on the change-password page itself', () => {
    user = { mustChangePassword: true };
    pathname = '/change-password';
    render(<PasswordChangeGate />);
    expect(replace).not.toHaveBeenCalled();
  });

  it('does nothing without the flag or without a session', () => {
    user = { mustChangePassword: undefined };
    render(<PasswordChangeGate />);
    user = undefined;
    render(<PasswordChangeGate />);
    expect(replace).not.toHaveBeenCalled();
  });
});
