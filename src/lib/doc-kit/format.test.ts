import { describe, expect, it } from 'vitest';
import { date, DASH, formatCell, isNegative, money, number, pct, preparedOnIST } from './format';

describe('doc-kit format', () => {
  it('writes money with Indian grouping and paise only when present', () => {
    expect(money(4526384)).toBe('₹45,26,384');
    expect(money(4526384.37)).toBe('₹45,26,384.37');
    expect(money(0)).toBe('₹0');
  });

  it('writes a negative with a true minus sign', () => {
    expect(money(-37280)).toBe('−₹37,280');
    expect(number(-1250.5)).toBe('−1,250.5');
    expect(pct(-0.125)).toBe('−12.5%');
  });

  it('writes plain numbers and percentages', () => {
    expect(number(4526384)).toBe('45,26,384');
    expect(number(12.5)).toBe('12.5');
    expect(pct(0.1234)).toBe('12.3%');
  });

  it('writes dates as dd-MMM-yyyy without a time-zone shift', () => {
    expect(date('2026-11-05')).toBe('05-Nov-2026');
    expect(date(new Date(2026, 0, 9))).toBe('09-Jan-2026');
    expect(date(null)).toBe(DASH);
    expect(date('not a date')).toBe(DASH);
  });

  it('formats a cell by its column kind', () => {
    expect(formatCell(1500, 'money')).toBe('₹1,500');
    expect(formatCell('2026-12-01', 'date')).toBe('01-Dec-2026');
    expect(formatCell(0.5, 'pct')).toBe('50.0%');
    expect(formatCell('Hello', 'text')).toBe('Hello');
    expect(formatCell(null, 'money')).toBe(DASH);
    expect(formatCell(null, 'text')).toBe('');
  });

  it('knows a negative number', () => {
    expect(isNegative(-5)).toBe(true);
    expect(isNegative(0)).toBe(false);
    expect(isNegative('-5')).toBe(false);
  });
});

describe('preparedOnIST', () => {
  it('uses the India day: 20:00 UTC is already the next day in IST', () => {
    expect(preparedOnIST(new Date('2026-12-09T20:00:00Z'))).toBe('10-Dec-2026');
  });
  it('keeps the same day before the IST midnight', () => {
    expect(preparedOnIST(new Date('2026-12-09T10:00:00Z'))).toBe('09-Dec-2026');
  });
});
