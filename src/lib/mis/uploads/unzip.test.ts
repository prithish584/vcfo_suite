import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { excelFilesInZip, isPlainZip, MAX_ZIP_FILES, ZipImportError } from './unzip';

const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof ZipImportError ? e.code : String(e);
  }
  return null;
};

describe('isPlainZip', () => {
  it('tells a zip of files from a workbook, which is a zip too', () => {
    expect(isPlainZip(zipSync({ 'pay.xlsx': strToU8('a') }))).toBe(true);
    expect(isPlainZip(zipSync({ '[Content_Types].xml': strToU8('<Types/>'), 'xl/workbook.xml': strToU8('<w/>') }))).toBe(false);
    expect(isPlainZip(strToU8('not a zip'))).toBe(false);
  });
});

describe('excelFilesInZip', () => {
  it('takes out the Excel files, in name order, under their own names, and ignores the rest', () => {
    const zip = zipSync({
      'October/timesheet.xlsx': strToU8('t'),
      'October/Pay Register.XLSX': strToU8('p'),
      'October/notes.txt': strToU8('n'),
      '__MACOSX/October/._timesheet.xlsx': strToU8('m'),
      'October/~$timesheet.xlsx': strToU8('lock'),
      'October/inner.zip': zipSync({ 'x.xlsx': strToU8('x') }),
    });
    expect(excelFilesInZip(zip).map((f) => [f.fileName, new TextDecoder().decode(f.bytes)])).toEqual([
      ['Pay Register.XLSX', 'p'],
      ['timesheet.xlsx', 't'],
    ]);
  });

  it('refuses a zip with no Excel file, too many of them, or bytes that are not a zip', () => {
    expect(codeOf(() => excelFilesInZip(zipSync({ 'readme.txt': strToU8('r') })))).toBe('empty_zip');
    const many = Object.fromEntries(Array.from({ length: MAX_ZIP_FILES + 1 }, (_, i) => [`f${i}.xlsx`, strToU8('x')]));
    expect(codeOf(() => excelFilesInZip(zipSync(many)))).toBe('zip_too_many_files');
    // A month of Zoho cost-centre P&L files (one per client) fits.
    const month = Object.fromEntries(Array.from({ length: 29 }, (_, i) => [`Profit and Loss - Client ${i} - Oct 2026.xlsx`, strToU8('x')]));
    expect(excelFilesInZip(zipSync(month))).toHaveLength(29);
    expect(codeOf(() => excelFilesInZip(strToU8('not a zip')))).toBe('bad_zip');
  });
});
