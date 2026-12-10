// @vitest-environment node
import ExcelJS from 'exceljs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildStatutoryCalendarWorkbook } from './template';

describe('statutory calendar template', () => {
  afterEach(() => vi.useRealTimers());
  it('writes Prepared on with the India day (20:00 UTC is the next day in IST)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-09T20:00:00Z'));
    const bytes = await buildStatutoryCalendarWorkbook();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes as unknown as ArrayBuffer);
    expect(String(wb.getWorksheet('Instructions')!.getCell('A3').value)).toContain('Prepared on 10-Dec-2026');
  });
});
