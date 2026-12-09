import { describe, expect, it } from 'vitest';
import {
  gstPortalPeriod,
  hasMonthWord,
  parseFyName,
  parseHalfName,
  parseMonthName,
  parseQuarterName,
  quarterEndOf,
  quarterOfMonth,
  trackFromMonthOf,
} from './folder-periods';

describe('parseFyName', () => {
  it.each([
    ['5. FY 2026-27', 2026],
    ['FY 2026-27', 2026],
    ['FY26-27', 2026],
    ['F.Y. 2026-2027', 2026],
    ['2026-27', 2026],
    ['4. FY 2025-26', 2025],
    ['AY 2027-28', 2026],
    ['GSTR-9 FY 2025-26', 2025],
  ])('reads %s', (name, start) => {
    expect(parseFyName(name)).toBe(start);
  });

  it.each(['1.April', '04-2026', '2026-04', 'FY 2026-28', 'GST', 'Pay 2026-04 slips'])('gives nothing for %s', (name) => {
    expect(parseFyName(name)).toBeNull();
  });
});

describe('parseMonthName', () => {
  it('takes the year from the financial year above a month word', () => {
    expect(parseMonthName('1.April', 2026)).toBe('2026-04');
    expect(parseMonthName('9.December', 2026)).toBe('2026-12');
    expect(parseMonthName('10.January', 2026)).toBe('2027-01');
    expect(parseMonthName('12.March', 2026)).toBe('2027-03');
  });

  it('reads a month that carries its own year', () => {
    expect(parseMonthName('04. Apr 2026')).toBe('2026-04');
    expect(parseMonthName('April 2026')).toBe('2026-04');
    expect(parseMonthName("Sept'26")).toBe('2026-09');
    expect(parseMonthName('2026-05')).toBe('2026-05');
  });

  it('gives nothing without a year, and for a financial-year folder', () => {
    expect(parseMonthName('1.April')).toBeNull();
    expect(parseMonthName('5. FY 2026-27', 2026)).toBeNull();
    expect(parseMonthName('Professional Tax', 2026)).toBeNull();
    expect(parseMonthName('Statutory Payments & Filings', 2026)).toBeNull();
  });

  it('knows a month word without a year', () => {
    expect(hasMonthWord('1.April')).toBe(true);
    expect(hasMonthWord('Declarations')).toBe(false);
    expect(hasMonthWord('FY 2026-27')).toBe(false);
  });
});

describe('quarters, halves and portal names', () => {
  it('reads quarter names', () => {
    expect(parseQuarterName('Q1')).toBe(1);
    expect(parseQuarterName('24Q_Q4')).toBe(4);
    expect(parseQuarterName('Quarter 2')).toBe(2);
    expect(parseQuarterName('Apr-Jun 2026')).toBe(1);
    expect(parseQuarterName('24Q')).toBeNull();
    expect(parseQuarterName('1.April')).toBeNull();
  });

  it('reads half-year names', () => {
    expect(parseHalfName('H1')).toBe(1);
    expect(parseHalfName('MSME-1 Apr-Sep 2026')).toBe(1);
    expect(parseHalfName('PAS-6 Oct to Mar')).toBe(2);
    expect(parseHalfName('GST')).toBeNull();
  });

  it('knows quarter ends and the quarter of a month', () => {
    expect(quarterEndOf(2026, 1)).toBe('2026-06-30');
    expect(quarterEndOf(2026, 4)).toBe('2027-03-31');
    expect(quarterOfMonth('2026-04')).toBe(1);
    expect(quarterOfMonth('2026-12')).toBe(3);
    expect(quarterOfMonth('2027-02')).toBe(4);
  });

  it('reads the return period of a GST portal download', () => {
    expect(gstPortalPeriod('GSTR3B_29ABCDE1234F1Z5_042026.pdf')).toBe('2026-04');
    expect(gstPortalPeriod('GSTR1_29ABCDE1234F1Z5_112026.json')).toBe('2026-11');
    expect(gstPortalPeriod('GSTR3B_29ABCDE1234F1Z5_132026.pdf')).toBeNull();
    expect(gstPortalPeriod('Challan_07052026.pdf')).toBeNull();
  });

  it('reads the track-from month', () => {
    expect(trackFromMonthOf('2026-04-01')).toBe('2026-04');
    expect(trackFromMonthOf('2026-04')).toBe('2026-04');
    expect(() => trackFromMonthOf('April 2026')).toThrow();
  });
});
