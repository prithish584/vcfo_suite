import { describe, expect, it } from 'vitest';
import { CSV_BOM, toCsv, unguardCsvCell } from './csv';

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

  it('leaves lone dash placeholders alone', () => {
    const out = toCsv(['A'], [['-'], ['–'], ['—'], ['-x']]);
    expect(out).toContain('\r\n-\r\n');
    expect(out).not.toContain("'-\r\n");
    expect(out).toContain("'-x");
  });

  it('writes text as-is when the guard is off (files meant to be imported again)', () => {
    const out = toCsv(['A'], [['- Approve accounts'], ['=SUM(A1)'], ['+91 98765 43210']], { formulaGuard: false });
    expect(out).toBe(`${CSV_BOM}A\r\n- Approve accounts\r\n=SUM(A1)\r\n+91 98765 43210\r\n`);
  });

  it('removes the guard apostrophe only before = + - @', () => {
    expect(unguardCsvCell("'=SUM(A1)")).toBe('=SUM(A1)');
    expect(unguardCsvCell("'- Approve")).toBe('- Approve');
    expect(unguardCsvCell("'+91")).toBe('+91');
    expect(unguardCsvCell("'@x")).toBe('@x');
    expect(unguardCsvCell("'hello")).toBe("'hello");
    expect(unguardCsvCell("''=x")).toBe("''=x");
  });
});
