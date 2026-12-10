import { describe, expect, it } from 'vitest';
import { effectiveAfter } from '@/lib/client-portal/types';

describe('effectiveAfter: the layout follows the real state only', () => {
  it('is Before for a company that is not incorporated and has no COI date', () => {
    expect(effectiveAfter({ incorporated: false, coiDate: null })).toBe(false);
  });

  it('is After once the company is incorporated', () => {
    expect(effectiveAfter({ incorporated: true, coiDate: null })).toBe(true);
  });

  it('is After once a COI date is recorded', () => {
    expect(effectiveAfter({ incorporated: false, coiDate: '2026-10-01' })).toBe(true);
  });

  it('ignores a stored view choice from the old switch', () => {
    const shell = { incorporated: true, coiDate: null, prefs: { viewState: 'before' } };
    expect(effectiveAfter(shell)).toBe(true);
  });
});
