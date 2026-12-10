import { describe, expect, it, vi } from 'vitest';
import { errorMessage } from '@/lib/toast-errors';

describe('errorMessage for board-meeting codes (UAT D-T11-01)', () => {
  it('turns the short codes into sentences a person can act on', () => {
    expect(errorMessage(new Error('bad_link'))).toBe('The Teams link must be a full web address starting with https://.');
    expect(errorMessage(new Error('no_director_email'))).toMatch(/director with an email/);
  });
  it('leaves an ordinary sentence alone', () => {
    expect(errorMessage(new Error('Something specific went wrong.'))).toBe('Something specific went wrong.');
  });
});

describe('toastError and the forced password change (audit I-058, L4)', () => {
  it('shows nothing for password_change_required, which only means the page is about to move', async () => {
    const { default: toast } = await import('react-hot-toast');
    const spy = vi.spyOn(toast, 'error');
    const { toastError } = await import('@/lib/toast-errors');
    toastError("Couldn't load projects", errorMessage(new Error('password_change_required')));
    expect(spy).not.toHaveBeenCalled();
    toastError("Couldn't load projects", 'Something else');
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});
