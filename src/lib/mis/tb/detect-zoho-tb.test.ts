// @vitest-environment node
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { looksLikeZohoTrialBalance } from './detect-zoho-tb';

/** Recognising a Zoho Books trial balance, so the accounts import can say it is not read yet. */

async function xlsx(rows: string[][]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  rows.forEach((r) => ws.addRow(r));
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

describe('looksLikeZohoTrialBalance', () => {
  it('recognises Zoho Books trial balance headings, in Excel or CSV', async () => {
    expect(await looksLikeZohoTrialBalance(await xlsx([['Northwind'], ['Trial Balance'], ['Account', 'Account Code', 'Net Debit', 'Net Credit'], ['Sales', '4000', '', '100']]))).toBe(true);
    expect(await looksLikeZohoTrialBalance(new TextEncoder().encode('Account,Account Code,Debit,Credit\nSales,4000,,100\n'))).toBe(true);
  });

  it('does not take a Tally trial balance or a sales file for one', async () => {
    expect(await looksLikeZohoTrialBalance(await xlsx([['Particulars', 'Opening Balance', 'Debit', 'Credit', 'Closing Balance']]))).toBe(false);
    expect(await looksLikeZohoTrialBalance(await xlsx([['Customer Name', 'Invoice Count', 'Sales']]))).toBe(false);
    expect(await looksLikeZohoTrialBalance(new Uint8Array([80, 75, 3, 4, 0, 0]))).toBe(false);
  });
});
