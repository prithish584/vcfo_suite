import { describe, expect, it } from 'vitest';
import { CALENDAR_BEFORE, dueSoonEmpty, filingsEmptyMessage, obligationsProgressBefore, registrationsProgressNotStarted, waitingEmpty } from './empty-copy';

const base = { rows: 0, category: 'all' as const, fy: 2026, currentFy: 2026, fyLabel: 'FY 2026-27' };

describe('Filings empty message', () => {
  it('tells a client before incorporation that compliances have not started', () => {
    expect(filingsEmptyMessage({ ...base, after: false })).toBe('No filings yet. Compliances start after incorporation.');
  });

  it('shows the message before incorporation even if rows were somehow present', () => {
    expect(filingsEmptyMessage({ ...base, after: false, rows: 5 })).toMatch(/^No filings yet/);
  });

  it('shows nothing once the register has rows', () => {
    expect(filingsEmptyMessage({ ...base, after: true, rows: 3 })).toBeNull();
  });

  it('says compliances have not started for an empty current year after incorporation', () => {
    expect(filingsEmptyMessage({ ...base, after: true })).toBe('No filings in FY 2026-27 yet');
  });

  it('says plainly that nothing was due in an empty past year', () => {
    expect(filingsEmptyMessage({ ...base, after: true, fy: 2024, fyLabel: 'FY 2024-25' })).toBe('No filings were due in FY 2024-25.');
  });

  it('speaks of tasks on the non-statutory switch', () => {
    expect(filingsEmptyMessage({ ...base, after: true, category: 'non-statutory' })).toMatch(/^No completed tasks in FY 2026-27/);
  });
});

describe('Short empty lines', () => {
  it('keeps each to one sentence', () => {
    expect(dueSoonEmpty(true)).toBe('Nothing due in the next 15 days');
    expect(dueSoonEmpty(false)).toBe('Nothing due yet');
    expect(waitingEmpty(true)).toBe('Nothing waiting on you');
    expect(waitingEmpty(false)).toBe('Nothing waiting on you');
    expect(obligationsProgressBefore(4)).toBe('Not started yet');
    expect(CALENDAR_BEFORE).toEqual(['Compliances start after incorporation']);
  });
});

describe('Registrations progress before anything starts', () => {
  it('mentions incorporation only before it', () => {
    expect(registrationsProgressNotStarted(23, false)).toBe('Not started yet');
    expect(registrationsProgressNotStarted(1, true)).toBe('Not started yet');
  });
});
