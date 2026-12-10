import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

/**
 * Audit I-058: the "Set a new password" page checks the form, posts the change, refreshes the
 * session cookie and then opens the page the person first asked for.
 */

const update = vi.fn();
const signOut = vi.fn();
vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { email: 'lead@sbc.in', mustChangePassword: true } }, update }),
  signOut: (...a: unknown[]) => signOut(...a),
}));
let nextParam: string | null = '/app/lead/today';
vi.mock('next/navigation', () => ({ useSearchParams: () => ({ get: () => nextParam }) }));
vi.mock('@/components/brand/SbcLogo', () => ({ SbcLogo: () => null }));

const { ChangePasswordPage } = await import('./ChangePasswordPage');
const { changePasswordFormError } = await import('@/lib/password/policy');

const fetchMock = vi.fn();
const assign = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  nextParam = '/app/lead/today';
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('location', { ...window.location, assign });
});
afterEach(() => vi.unstubAllGlobals());

function fill(current: string, next: string, confirm: string) {
  fireEvent.change(screen.getByLabelText('Current password'), { target: { value: current } });
  fireEvent.change(screen.getByLabelText(/^New password/), { target: { value: next } });
  fireEvent.change(screen.getByLabelText('Type the new password again'), { target: { value: confirm } });
  fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));
}

describe('changePasswordFormError', () => {
  it('asks for each missing or wrong part in turn', () => {
    expect(changePasswordFormError('', 'river-lamp-orange-42', 'river-lamp-orange-42')).toMatch(/current password/);
    expect(changePasswordFormError('SBC@2026', 'short', 'short')).toMatch(/at least 10/);
    expect(changePasswordFormError('SBC@2026', 'river-lamp-orange-42', 'river-lamp-orange-43')).toMatch(/do not match/);
    expect(changePasswordFormError('SBC@2026', 'river-lamp-orange-42', 'river-lamp-orange-42')).toBeNull();
  });
});

describe('ChangePasswordPage', () => {
  it('tells the person why they are here', () => {
    render(<ChangePasswordPage />);
    expect(screen.getByRole('heading', { name: 'Set a new password' })).toBeTruthy();
    expect(screen.getByText(/Your account uses a temporary password/)).toBeTruthy();
  });

  it('shows a form problem and sends nothing', () => {
    render(<ChangePasswordPage />);
    fill('SBC@2026', 'short', 'short');
    expect(screen.getByRole('alert').textContent).toMatch(/at least 10 characters/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('saves, refreshes the session and opens the page asked for', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
    render(<ChangePasswordPage />);
    fill('SBC@2026', 'river-lamp-orange-42', 'river-lamp-orange-42');
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/app/lead/today'));
    expect(fetchMock).toHaveBeenCalledWith('/api/account/password', expect.objectContaining({ method: 'POST' }));
    expect(update).toHaveBeenCalled();
  });

  it('shows the server message when the current password is wrong', async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ message: 'Your current password is not correct.' }) });
    render(<ChangePasswordPage />);
    fill('wrong-one', 'river-lamp-orange-42', 'river-lamp-orange-42');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Your current password is not correct.'));
    expect(update).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it('signs the person out from the page', () => {
    render(<ChangePasswordPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(signOut).toHaveBeenCalledWith({ callbackUrl: '/login' });
  });
});
