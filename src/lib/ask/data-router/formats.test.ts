import { describe, expect, it } from 'vitest';
import { checkFormat, formatOfValue, matchOption } from './formats';

describe('checkFormat', () => {
  it.each([
    ['pan', 'abcde1234f', 'ABCDE1234F'],
    ['din', '0012 3456', '00123456'],
    ['cin', 'u62011ka2024ptc123456', 'U62011KA2024PTC123456'],
    ['gstin', '29ABCDE1234F1Z5', '29ABCDE1234F1Z5'],
    ['ifsc', 'hdfc0001234', 'HDFC0001234'],
    ['pin', '560 001', '560001'],
    ['aadhaar', '2345 6789 0123', '234567890123'],
    ['passport', 'k1234567', 'K1234567'],
  ] as const)('accepts and tidies a %s', (format, raw, value) => {
    expect(checkFormat({ format }, raw)).toEqual({ ok: true, value });
  });

  it.each([
    ['pan', 'ABCD1234F'],
    ['din', '1234567'],
    ['cin', 'U62011KA2024'],
    ['gstin', '29ABCDE1234F1X5'],
    ['ifsc', 'HDFC1001234'],
    ['pin', '060001'],
    ['aadhaar', '123456789012'],
  ] as const)('refuses a wrong %s and repairs nothing', (format, raw) => {
    const result = checkFormat({ format }, raw);
    expect(result.ok).toBe(false);
    expect(result.message).toBeTruthy();
  });

  it('reads dates day first and refuses dates that do not exist', () => {
    expect(checkFormat({ format: 'date' }, '03/04/1985').value).toBe('1985-04-03');
    expect(checkFormat({ format: 'date' }, '3 April 1985').value).toBe('1985-04-03');
    expect(checkFormat({ format: 'date' }, '1985-04-03').value).toBe('1985-04-03');
    expect(checkFormat({ format: 'date' }, '31/02/1985').ok).toBe(false);
    expect(checkFormat({ format: 'date' }, '13/13/1985').ok).toBe(false);
  });

  it('matches a choice by value or label, and asks when it fits neither', () => {
    const entry = { format: 'choice' as const, options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] };
    expect(checkFormat(entry, 'YES').value).toBe('yes');
    expect(checkFormat(entry, 'maybe').ok).toBe(false);
  });

  it('tidies amounts and mobile numbers', () => {
    expect(checkFormat({ format: 'amount' }, '₹ 1,00,000').value).toBe('100000');
    expect(checkFormat({ format: 'mobile' }, '+91 98765 43210').value).toBe('9876543210');
    expect(checkFormat({ format: 'mobile' }, '12345').ok).toBe(false);
  });

  it("accepts a director's or subscriber's foreign mobile with a country code, as E.164", () => {
    const director = { format: 'mobile' as const, subject: 'director' as const };
    expect(checkFormat(director, '+1 (415) 555-0134')).toEqual({ ok: true, value: '+14155550134' });
    expect(checkFormat(director, '0044 7700 900123')).toEqual({ ok: true, value: '+447700900123' });
    expect(checkFormat({ format: 'mobile', subject: 'subscriber' }, '+65 8123 4567').value).toBe('+6581234567');
    // An Indian number with or without +91 keeps the ten-digit check.
    expect(checkFormat(director, '+91 98765 43210')).toEqual({ ok: true, value: '9876543210' });
    expect(checkFormat(director, '+91 12345 67890').ok).toBe(false);
    // No country code: the Indian check, so a bare foreign number is refused.
    expect(checkFormat(director, '4155550134').ok).toBe(false);
    expect(checkFormat(director, '+1 555').ok).toBe(false);
    expect(checkFormat(director, '+1 555').message).toMatch(/country code/);
  });

  it('keeps the Indian check for a mobile that is not a person\'s own', () => {
    expect(checkFormat({ format: 'mobile', subject: 'company' }, '+1 415 555 0134').ok).toBe(false);
    expect(checkFormat({ format: 'mobile' }, '+1 415 555 0134').ok).toBe(false);
  });
});

describe('formatOfValue', () => {
  it('names only shapes that nothing else shares', () => {
    expect(formatOfValue('ABCDE1234F')).toBe('pan');
    expect(formatOfValue('29ABCDE1234F1Z5')).toBe('gstin');
    expect(formatOfValue('Asha Rao')).toBeNull();
    expect(formatOfValue('12345678')).toBeNull();
  });
});

describe('matchOption', () => {
  const countries = [{ value: 'India', label: 'India' }, { value: 'United States of America', label: 'United States of America' }, { value: 'United Kingdom', label: 'United Kingdom' }];
  const bills = [{ value: 'electricity', label: 'Electricity' }, { value: 'telephone-bill', label: 'Telephone Bill' }, { value: 'gas', label: 'Gas' }];
  it('reads the names documents use for a country or its people', () => {
    expect(matchOption(countries, 'United States')?.value).toBe('United States of America');
    expect(matchOption(countries, 'USA')?.value).toBe('United States of America');
    expect(matchOption(countries, 'Indian')?.value).toBe('India');
  });
  it('takes the one option whose every word the answer holds', () => {
    expect(matchOption(bills, 'Electricity bill')?.value).toBe('electricity');
    expect(matchOption(bills, 'telephone-bill')?.value).toBe('telephone-bill');
  });
  it('matches nothing when two options fit or none does', () => {
    expect(matchOption([{ value: 'a', label: 'Bank' }, { value: 'b', label: 'Statement' }], 'Bank statement')).toBeUndefined();
    expect(matchOption(bills, 'Water')).toBeUndefined();
  });
});

describe('passport of a person', () => {
  it('takes a foreign passport for a director, and keeps the Indian shape elsewhere', () => {
    expect(checkFormat({ format: 'passport', subject: 'director' }, '561234567')).toMatchObject({ ok: true, value: '561234567' });
    expect(checkFormat({ format: 'passport', subject: 'director' }, 'J1234567')).toMatchObject({ ok: true });
    expect(checkFormat({ format: 'passport', subject: 'director' }, 'ABCDEFG')).toMatchObject({ ok: false });
    expect(checkFormat({ format: 'passport' }, '561234567')).toMatchObject({ ok: false });
  });
});
