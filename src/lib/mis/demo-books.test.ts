import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { DEMO_BOOK_NAMES as NAMES } from './demo-book-names';
import { DEMO_BOOKS, DEMO_MONTHS, demoBook } from './demo-books';

async function tbTotals(bytes: Uint8Array) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(bytes) as never);
  const ws = wb.worksheets[0];
  let total: ExcelJS.CellValue[] = [];
  ws.eachRow((r) => {
    if (r.getCell(1).value === 'Grand Total') total = [r.getCell(3).value, r.getCell(4).value];
  });
  return total as number[];
}

describe('demo books', () => {
  it('keeps the browser-side name list in step with the books', () => {
    expect(DEMO_BOOKS.map((b) => b.orgName)).toEqual(NAMES);
  });

  it('builds a balanced trial balance for every month, and the same figures on every run', async () => {
    const first = demoBook(DEMO_BOOKS[0]);
    const again = demoBook(DEMO_BOOKS[0]);
    const a = new Map<string, number>();
    const b = new Map<string, number>();
    for (const [i, month] of DEMO_MONTHS.entries()) {
      const [dr, cr] = await tbTotals(await first.tbWorkbook(month, i, first.monthPeople(i), a));
      expect(Math.round(dr * 100)).toBe(Math.round(cr * 100));
      const [dr2] = await tbTotals(await again.tbWorkbook(month, i, again.monthPeople(i), b));
      expect(dr2).toBe(dr);
    }
  });

  it('splits a month of revenue over the four clients to the paisa', () => {
    const book = demoBook(DEMO_BOOKS[1]);
    const csv = new TextDecoder().decode(book.salesCsv('2026-10', 7915562.5)).trim().split('\n').slice(1);
    expect(csv.map((l) => l.split(',')[0])).toEqual(DEMO_BOOKS[1].clients);
    const sum = csv.reduce((t, l) => t + Number(l.split(',')[2]), 0);
    expect(Math.round(sum * 100)).toBe(791556250);
  });
});
