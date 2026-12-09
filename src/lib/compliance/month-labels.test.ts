import { describe, expect, it } from 'vitest';

import {
  MONTH_PERIOD_NAMES,
  monthPeriodLabel,
  monthPeriodLabelFromIso,
  parseMonthPeriodLabel,
} from '@/lib/compliance/month-labels';

describe('month period labels', () => {
  it('matches what the en-IN locale prints today, "Sept" included', () => {
    // The table is the source of truth, because the label is part of a unique key. If this test
    // fails after a Node or browser upgrade, the locale data changed: keep the table as it is.
    for (let month = 0; month < 12; month += 1) {
      const date = new Date(2026, month, 1);
      const runtime = date.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
      expect(monthPeriodLabel(date)).toBe(runtime);
    }
    expect(MONTH_PERIOD_NAMES[8]).toBe('Sept');
  });

  it('prints and reads labels without the locale', () => {
    expect(monthPeriodLabel(new Date(2026, 8, 30))).toBe('Sept 2026');
    expect(monthPeriodLabelFromIso('2026-09-01')).toBe('Sept 2026');
    expect(monthPeriodLabelFromIso('2026-04')).toBe('Apr 2026');
    expect(monthPeriodLabelFromIso('April 2026')).toBeNull();
    expect(parseMonthPeriodLabel('Sept 2026')).toBe('2026-09');
    expect(parseMonthPeriodLabel('Dec 2025')).toBe('2025-12');
    expect(parseMonthPeriodLabel('Sep 2026')).toBeNull();
    expect(parseMonthPeriodLabel('TDS Return Filing Q4 2026')).toBeNull();
  });
});
