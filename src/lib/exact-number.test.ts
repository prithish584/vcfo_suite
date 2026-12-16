import { describe, expect, it } from 'vitest';
import { exactNumberText, isInexactNumber, parseJsonExact } from './exact-number';

describe('exact numbers', () => {
  it('keeps a 17-digit ESI code written as a JSON number as its exact digits', () => {
    const parsed = parseJsonExact('{"fields":{"company.esi_code":{"value":52000123450001001}},"count":3,"pf":123456789012345}') as {
      fields: Record<string, { value: unknown }>;
      count: unknown;
      pf: unknown;
    };
    expect(parsed.fields['company.esi_code'].value).toBe('52000123450001001');
    expect(parsed.count).toBe(3);
    expect(parsed.pf).toBe(123456789012345);
  });

  it('leaves strings, decimals and small numbers alone', () => {
    expect(parseJsonExact('{"a":"12000123450001001","b":1.5,"c":-7,"d":null}')).toEqual({ a: '12000123450001001', b: 1.5, c: -7, d: null });
  });

  it('refuses a number that has already lost digits', () => {
    expect(isInexactNumber(Number('52000123450001001'))).toBe(true);
    expect(isInexactNumber(9007199254740991)).toBe(false);
    expect(exactNumberText(Number('52000123450001001'))).toBeNull();
    expect(exactNumberText(1500000)).toBe('1500000');
    expect(exactNumberText(Number.NaN)).toBeNull();
  });
});
