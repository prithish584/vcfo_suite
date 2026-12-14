import { describe, expect, it } from 'vitest';
import {
  dateRangeParams,
  fyStartsInRange,
  inDateRange,
  legacyDateRange,
  parseDateRange,
  presetRange,
  rangeFromDates,
  rangeMatrixKind,
  rangeTitle,
  resolvePreset,
  shiftDateRange,
} from './date-range';

// A Monday in the third quarter of FY 2026-27.
const TODAY = '2026-12-14';

describe('Date Range presets', () => {
  it('works out each preset on the financial year (April to March) and a Monday week', () => {
    expect(resolvePreset('today', TODAY)).toEqual({ from: '2026-12-14', to: '2026-12-14' });
    expect(resolvePreset('this_week', TODAY)).toEqual({ from: '2026-12-14', to: '2026-12-20' });
    expect(resolvePreset('this_month', TODAY)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(resolvePreset('month_to_date', TODAY)).toEqual({ from: '2026-12-01', to: '2026-12-14' });
    expect(resolvePreset('this_quarter', TODAY)).toEqual({ from: '2026-10-01', to: '2026-12-31' });
    expect(resolvePreset('quarter_to_date', TODAY)).toEqual({ from: '2026-10-01', to: '2026-12-14' });
    expect(resolvePreset('this_year', TODAY)).toEqual({ from: '2026-04-01', to: '2027-03-31' });
    expect(resolvePreset('year_to_date', TODAY)).toEqual({ from: '2026-04-01', to: '2026-12-14' });
    expect(resolvePreset('previous_day', TODAY)).toEqual({ from: '2026-12-13', to: '2026-12-13' });
    expect(resolvePreset('previous_week', TODAY)).toEqual({ from: '2026-12-07', to: '2026-12-13' });
    expect(resolvePreset('previous_month', TODAY)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(resolvePreset('previous_quarter', TODAY)).toEqual({ from: '2026-07-01', to: '2026-09-30' });
    expect(resolvePreset('previous_year', TODAY)).toEqual({ from: '2025-04-01', to: '2026-03-31' });
  });

  it('puts Q1 in April to June and Q4 in January to March', () => {
    expect(resolvePreset('this_quarter', '2026-05-20')).toEqual({ from: '2026-04-01', to: '2026-06-30' });
    expect(resolvePreset('this_quarter', '2027-02-10')).toEqual({ from: '2027-01-01', to: '2027-03-31' });
    expect(resolvePreset('previous_quarter', '2026-05-20')).toEqual({ from: '2026-01-01', to: '2026-03-31' });
  });

  it('names two dates by the preset that gives them today, else Custom, and swaps reversed dates', () => {
    expect(rangeFromDates('2026-12-01', '2026-12-31', TODAY).key).toBe('this_month');
    expect(rangeFromDates('2026-12-14', '2026-12-14', TODAY).key).toBe('today');
    expect(rangeFromDates('2026-12-31', '2026-12-01', TODAY)).toEqual({ key: 'this_month', from: '2026-12-01', to: '2026-12-31' });
    expect(rangeFromDates('2026-12-02', '2026-12-31', TODAY).key).toBe('custom');
  });
});

describe('Date Range in the URL', () => {
  it('reads a preset, a custom range, and refuses anything else', () => {
    expect(parseDateRange({ range: 'this_quarter' }, TODAY)).toEqual(presetRange('this_quarter', TODAY));
    expect(parseDateRange({ range: 'custom', from: '2026-06-05', to: '2026-08-20' }, TODAY)).toEqual({ key: 'custom', from: '2026-06-05', to: '2026-08-20' });
    expect(parseDateRange({ range: 'custom', from: '2026-12-01', to: '2026-12-31' }, TODAY)?.key).toBe('this_month');
    expect(parseDateRange({ range: 'custom', from: 'x', to: '2026-12-31' }, TODAY)).toBeNull();
    expect(parseDateRange({ range: 'fortnight' }, TODAY)).toBeNull();
    expect(parseDateRange({}, TODAY)).toBeNull();
  });

  it('keeps a custom range within five financial years', () => {
    const r = parseDateRange({ range: 'custom', from: '2015-01-01', to: '2026-12-31' }, TODAY);
    expect(r).toEqual({ key: 'custom', from: '2022-04-01', to: '2026-12-31' });
  });

  it('writes a preset as one word and a custom range with its dates', () => {
    expect(dateRangeParams(presetRange('this_month', TODAY))).toEqual({ range: 'this_month', from: null, to: null });
    expect(dateRangeParams({ key: 'custom', from: '2026-06-05', to: '2026-08-20' })).toEqual({ range: 'custom', from: '2026-06-05', to: '2026-08-20' });
  });

  it('opens the closest range for links made before the Date Range', () => {
    expect(legacyDateRange({ period: '2099-10' }, TODAY)).toEqual({ key: 'custom', from: '2099-10-01', to: '2099-10-31' });
    expect(legacyDateRange({ view: 'year', fy: 2025 }, TODAY)?.key).toBe('previous_year');
    expect(legacyDateRange({ cadence: 'annual' }, TODAY)?.key).toBe('this_year');
    expect(legacyDateRange({ cadence: 'quarterly', period: '2026-08' }, TODAY)?.key).toBe('previous_quarter');
    expect(legacyDateRange({ fy: 2024 }, TODAY)).toEqual({ key: 'custom', from: '2024-04-01', to: '2025-03-31' });
    // The current year alone, or nothing, leaves the default to the page.
    expect(legacyDateRange({ fy: 2026 }, TODAY)).toBeNull();
    expect(legacyDateRange({}, TODAY)).toBeNull();
  });
});

describe('Stepping a Date Range', () => {
  it('moves a preset by its own length and names the result', () => {
    expect(shiftDateRange(presetRange('this_month', TODAY), -1, TODAY).key).toBe('previous_month');
    expect(shiftDateRange(presetRange('this_quarter', TODAY), -1, TODAY).key).toBe('previous_quarter');
    expect(shiftDateRange(presetRange('this_year', TODAY), -1, TODAY).key).toBe('previous_year');
    expect(shiftDateRange(presetRange('today', TODAY), -1, TODAY).key).toBe('previous_day');
    expect(shiftDateRange(presetRange('this_week', TODAY), 1, TODAY)).toEqual({ key: 'custom', from: '2026-12-21', to: '2026-12-27' });
    expect(shiftDateRange(presetRange('month_to_date', TODAY), -1, TODAY)).toEqual({ key: 'custom', from: '2026-11-01', to: '2026-11-14' });
  });

  it('keeps a month end at the month end, and steps whole custom months by their count', () => {
    expect(shiftDateRange({ key: 'custom', from: '2027-01-01', to: '2027-02-28' }, 1, TODAY)).toEqual({ key: 'custom', from: '2027-03-01', to: '2027-04-30' });
    expect(shiftDateRange({ key: 'custom', from: '2026-12-03', to: '2026-12-09' }, 1, TODAY)).toEqual({ key: 'custom', from: '2026-12-10', to: '2026-12-16' });
  });
});

describe('Date Range read-outs and tests', () => {
  it('labels the range for the head bar and the report', () => {
    expect(rangeTitle(presetRange('this_month', TODAY))).toBe('This Month · 1 Dec – 31 Dec 2026');
    expect(rangeTitle({ key: 'custom', from: '2026-03-30', to: '2026-04-05' })).toBe('30 Mar – 5 Apr 2026');
  });

  it('tests a date against the range and lists the years it touches', () => {
    const r = { key: 'custom' as const, from: '2026-03-30', to: '2026-04-05' };
    expect(inDateRange('2026-04-05T10:00:00Z', r)).toBe(true);
    expect(inDateRange('2026-04-06', r)).toBe(false);
    expect(inDateRange(null, r)).toBe(false);
    expect(fyStartsInRange(r)).toEqual([2025, 2026]);
  });

  it('shows the year matrix for a whole year and the quarter matrix for a whole quarter', () => {
    expect(rangeMatrixKind(presetRange('this_year', TODAY))).toBe('annual');
    expect(rangeMatrixKind(presetRange('year_to_date', TODAY))).toBe('annual');
    expect(rangeMatrixKind(presetRange('this_quarter', TODAY))).toBe('quarterly');
    expect(rangeMatrixKind(presetRange('this_month', TODAY))).toBeNull();
  });
});
