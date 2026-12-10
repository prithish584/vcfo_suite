import { describe, expect, it } from 'vitest';
import { AUDIT_EXPORT_HEAD, auditRowsCsv } from './audit-csv';

describe('auditRowsCsv', () => {
  it('writes a BOM, the unchanged head, CRLF lines and quoted cells', () => {
    const csv = auditRowsCsv([['11 Nov 2026', '11:30', 'Downloaded', 'MOA "draft", v2', null, 'Leo', '=1+1']]);
    const lines = csv.trimEnd().split('\r\n');
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(lines[0]).toBe(`\uFEFF${AUDIT_EXPORT_HEAD.join(',')}`);
    expect(lines[1]).toBe(`11 Nov 2026,11:30,Downloaded,"MOA ""draft"", v2",,Leo,'=1+1`);
  });
});
