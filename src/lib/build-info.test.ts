import { describe, expect, it } from 'vitest';
import { formatBuildLabel } from './build-info';

describe('formatBuildLabel', () => {
  it('shows the short sha and the deploy time in India time', () => {
    // 10 Dec 21:00 UTC is 11 Dec 02:30 in India.
    expect(formatBuildLabel('5f9776d2a1b3c4d5e6f7', '2026-12-10T21:00:00Z')).toBe('v5f9776d · built 11 Dec 02:30');
  });

  it('shows what it knows: only the time, or only the sha', () => {
    expect(formatBuildLabel(undefined, '2026-12-10T21:00:00Z')).toBe('built 11 Dec 02:30');
    expect(formatBuildLabel('abc1234', undefined)).toBe('vabc1234');
  });

  it('shows nothing when both are unknown or the time is not a date', () => {
    expect(formatBuildLabel(undefined, undefined)).toBeNull();
    expect(formatBuildLabel('', '')).toBeNull();
    expect(formatBuildLabel(undefined, 'not a date')).toBeNull();
  });
});
