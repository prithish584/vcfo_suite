import { describe, expect, it } from 'vitest';
import { CSV_BOM, toCsv } from './csv';

describe('doc-kit csv', () => {
  it('starts with a BOM and uses CRLF line ends', () => {
    const out = toCsv(['A', 'B'], [[1, 2]]);
    expect(out.startsWith(CSV_BOM)).toBe(true);
    expect(out).toBe(`${CSV_BOM}A,B\r\n1,2\r\n`);
  });

  it('quotes commas, quotes and line breaks', () => {
    const out = toCsv(['Name'], [['Sharma, R'], ['say "hi"'], ['two\nlines']]);
    expect(out).toContain('"Sharma, R"');
    expect(out).toContain('"say ""hi"""');
    expect(out).toContain('"two\nlines"');
  });

  it('writes empty cells and dates', () => {
    expect(toCsv(['A', 'B', 'C'], [[null, undefined, new Date('2026-11-05T00:00:00Z')]])).toContain(',,2026-11-05');
  });

  it('defuses formula text but leaves numbers alone', () => {
    const out = toCsv(['A'], [['=SUM(A1)'], ['-12,500.50'], [-5], ['@x']]);
    expect(out).toContain("'=SUM(A1)");
    expect(out).toContain('"-12,500.50"');
    expect(out).toContain('\r\n-5\r\n');
    expect(out).toContain("'@x");
  });
});
