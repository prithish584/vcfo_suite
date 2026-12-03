import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { parseZohoTrialBalance, ZOHO_TB_MOVEMENT_WARNING } from './parse-zoho-tb';

type Cell = ExcelJS.CellValue;

async function workbook(rows: Cell[][], name = 'Trial Balance'): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(name);
  for (const r of rows) ws.addRow(r);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

// The layout of Zoho Books' Trial Balance export, as in the firm's October 2026 file: a title cell,
// the headings, groups, a group of accounts with its own "Total for" row, and the report's total.
const TITLE = 'Sample Services Private Limited\n            Trial Balance\n            Basis: Accrual\n                        From 01/10/2026 To 31/10/2026';
const zohoRows: Cell[][] = [
  [TITLE, TITLE, TITLE, TITLE],
  ['Account ', 'Account Code ', 'Net Debit ', 'Net Credit '],
  [],
  ['Assets', null, null, null],
  ['          Accounts Receivable', null, 500000, 0],
  ['          HSBC BANK', 'T0017', 0, 119000],
  ['          Input Tax Credits', null, 0, 0],
  ['                    Input CGST', null, 9000, 0],
  ['                    Input SGST', null, 9000, 0],
  ['          Total for Input Tax Credits', null, 18000, 0],
  ['Liabilities', null, null, null],
  ['          GST Payable', null, 0, 1000],
  ['                    Output CGST', null, 0, 9000],
  ['          Total for GST Payable', null, 0, 10000],
  ['Income', null, null, null],
  ['          Management Fee', null, 0, 600000],
  ['Expense', null, null, null],
  ['          Salaries', 'T0036', 211000, 0],
  ['          Round Off', null, 0, 0.5],
  ['          Other Expenses', null, 0.5, 0],
  ['Total for Trial Balance', null, 729000.5, 729000.5],
  [null, null, null, null],
];

describe('parseZohoTrialBalance', () => {
  it('reads every account with its net movement, leaving out groups and "Total for" rows', async () => {
    const tb = (await parseZohoTrialBalance(await workbook(zohoRows)))!;
    expect(tb.company).toBe('Sample Services Private Limited');
    expect(tb.periodText).toBe('1-Oct-26 to 31-Oct-26');
    expect([tb.periodFrom, tb.periodTo, tb.month]).toEqual(['2026-10-01', '2026-10-31', '2026-10']);
    expect(tb.lines.map((l) => l.ledger)).toEqual([
      'Accounts Receivable',
      'HSBC BANK',
      'Input Tax Credits',
      'Input CGST',
      'Input SGST',
      'GST Payable',
      'Output CGST',
      'Management Fee',
      'Salaries',
      'Round Off',
      'Other Expenses',
    ]);
    const by = Object.fromEntries(tb.lines.map((l) => [l.ledger, l]));
    // Month amount is Net Debit − Net Credit: income and a net bank outflow come out as credits.
    expect(by['Management Fee'].monthAmount).toBe(-600000);
    expect(by['Salaries'].monthAmount).toBe(211000);
    expect(by['HSBC BANK']).toMatchObject({ opening: 0, debit: 0, credit: 119000, monthAmount: -119000, closingSigned: -119000, closing: 119000 });
    // A parent account keeps its own amount besides its children's.
    expect(by['GST Payable'].monthAmount).toBe(-1000);
    expect(tb.totals).toEqual({ debit: 729000.5, credit: 729000.5 });
    const sum = (k: 'debit' | 'credit') => Math.round(tb.lines.reduce((t, l) => t + l[k], 0) * 100) / 100;
    expect([sum('debit'), sum('credit')]).toEqual([729000.5, 729000.5]);
    expect(tb.warnings).toEqual([ZOHO_TB_MOVEMENT_WARNING]);
  });

  it('adds the accounts up when the report prints no total, and reads "Debit" and "Credit" beside "Account Code"', async () => {
    const rows = zohoRows.filter((r) => r[0] !== 'Total for Trial Balance').map((r) => (r[0] === 'Account ' ? ['Account', 'Account Code', 'Debit', 'Credit'] : r));
    const tb = (await parseZohoTrialBalance(await workbook(rows)))!;
    expect(tb.totals).toEqual({ debit: 729000.5, credit: 729000.5 });
  });

  it('takes the month from an "As of" title', async () => {
    const rows = [['Sample Services Private Limited\nTrial Balance\nAs of 31/10/2026'], ...zohoRows.slice(1)];
    const tb = (await parseZohoTrialBalance(await workbook(rows)))!;
    expect(tb.periodText).toBe('As of 31-Oct-26');
    expect(tb.month).toBe('2026-10');
  });

  it('returns null for a Tally trial balance, another workbook or a file that is not Excel', async () => {
    const tally = await workbook([['Particulars', 'Opening', 'Debit', 'Credit', 'Closing'], ['Salaries', 0, 100, 0, 100]]);
    expect(await parseZohoTrialBalance(tally)).toBeNull();
    expect(await parseZohoTrialBalance(await workbook([['Customer Name', 'Sales'], ['Acme', 100]]))).toBeNull();
    expect(await parseZohoTrialBalance(new TextEncoder().encode('Account,Net Debit,Net Credit'))).toBeNull();
  });
});
