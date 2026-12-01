import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { TbImportError, parseTallyTrialBalance, periodDates } from './parse-tally-tb';

type Cell = string | number | null;

/** A workbook shaped like Tally's Trial Balance export: title block, period, two heading rows, ledgers, total. */
async function tallyTb(rows: Cell[][], opts: { sheetName?: string; before?: Cell[][]; extraSheets?: string[] } = {}) {
  const wb = new ExcelJS.Workbook();
  for (const name of opts.extraSheets ?? []) wb.addWorksheet(name).addRow(['Nothing here']);
  const ws = wb.addWorksheet(opts.sheetName ?? 'Trial Balance');
  for (const r of opts.before ?? [
    ['Acme Services Private Limited'],
    ['12 Some Road, Bengaluru'],
    ['GSTIN_KA:29AAAAA0000A1Z5'],
    ['Trial Balance'],
    ['1-Apr-26 to 30-Apr-26'],
  ]) {
    ws.addRow(r);
  }
  ws.addRow(['Particulars', '1-Apr-26 to 30-Apr-26']);
  ws.addRow([null, 'Opening', 'Transactions', null, 'Closing']);
  ws.addRow([null, 'Balance', 'Debit', 'Credit', 'Balance']);
  for (const r of rows) ws.addRow(r);
  ws.addRow(['Grand Total', 1000, 999, 999, 1000]);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

describe('parseTallyTrialBalance', () => {
  it('reads the title block, the period and each ledger', async () => {
    const tb = await tallyTb([
      ['Fee Income', null, null, 500000, 500000],
      ['Salaries', null, 300000, null, 300000],
      ['Sundry Debtors (group)'],
      ['HSBC BANK', 100000, 450000, 250000, 300000],
    ]);
    const out = await parseTallyTrialBalance(tb);
    expect(out.company).toBe('Acme Services Private Limited');
    expect(out.periodText).toBe('1-Apr-26 to 30-Apr-26');
    expect(out.periodFrom).toBe('2026-04-01');
    expect(out.periodTo).toBe('2026-04-30');
    expect(out.month).toBe('2026-04');
    expect(out.lines.map((l) => l.ledger)).toEqual(['Fee Income', 'Salaries', 'HSBC BANK']);
    expect(out.totals).toEqual({ debit: 750000, credit: 750000 });
  });

  it('works out the month amount as debit minus credit', async () => {
    const out = await parseTallyTrialBalance(
      await tallyTb([
        ['Fee Income', null, null, 500000, 500000],
        ['Salaries', null, 300000, null, 300000],
      ]),
    );
    expect(out.lines[0].monthAmount).toBe(-500000);
    expect(out.lines[1].monthAmount).toBe(300000);
  });

  it("signs the closing balance with the workbook's rule when Tally prints no side", async () => {
    const out = await parseTallyTrialBalance(
      await tallyTb([
        // opening 1500 Cr, Dr 40000, Cr 41500 → closing 0 (cleared)
        ['Broadband Co', 1500, 40000, 41500, 0],
        // opening 900,000.50 Cr, Cr 50,000 → closing 950,000.50 Cr
        ['Accumulated Depreciation', 900000.5, null, 50000, 950000.5],
        // opening 5,000,000 Dr, Dr 2,000,000 → closing 7,000,000 Dr
        ['Client A Ltd', 5000000, 2000000, null, 7000000],
        // revenue: credit side
        ['Fee Income', null, null, 500000, 500000],
      ]),
    );
    const by = Object.fromEntries(out.lines.map((l) => [l.ledger, l.closingSigned]));
    expect(by['Broadband Co']).toBe(0);
    expect(by['Accumulated Depreciation']).toBe(-950000.5);
    expect(by['Client A Ltd']).toBe(7000000);
    expect(by['Fee Income']).toBe(-500000);
  });

  it('honours Dr and Cr suffixes and brackets when Tally prints them', async () => {
    const out = await parseTallyTrialBalance(
      await tallyTb([
        ['Loan', '1,00,000.00 Cr', '10,000.00', null, '90,000.00 Cr'],
        ['Deposit', '(5,000)', null, null, '5,000 Dr'],
      ]),
    );
    expect(out.lines[0]).toMatchObject({ opening: 100000, debit: 10000, closing: 90000, monthAmount: 10000, closingSigned: -90000 });
    expect(out.lines[1].closingSigned).toBe(5000);
  });

  it('skips group headings, empty ledgers and the Grand Total row', async () => {
    const out = await parseTallyTrialBalance(
      await tallyTb([
        ['Opening Stock'],
        ['Current Assets'],
        ['Petty Cash', 100, null, null, 100],
      ]),
    );
    expect(out.lines.map((l) => l.ledger)).toEqual(['Petty Cash']);
  });

  it('finds the heading row wherever the address lines push it', async () => {
    const before = [['Acme'], ['Line 1'], ['Line 2'], ['Line 3'], ['Line 4'], ['Line 5'], ['Trial Balance'], ['1-May-26 to 31-May-26']];
    const out = await parseTallyTrialBalance(await tallyTb([['Rent', null, 50, null, 50]], { before }));
    expect(out.month).toBe('2026-05');
    expect(out.lines).toHaveLength(1);
  });

  it('prefers the "1. Paste TB" sheet of a legacy MIS workbook', async () => {
    const bytes = await tallyTb([['Rent', null, 50, null, 50]], { sheetName: '1. Paste TB', extraSheets: ['How To Use'] });
    const out = await parseTallyTrialBalance(bytes);
    expect(out.sheetName).toBe('1. Paste TB');
    expect(out.lines[0].ledger).toBe('Rent');
  });

  it('refuses a file that is not xlsx, and a workbook with no trial balance', async () => {
    await expect(parseTallyTrialBalance(new TextEncoder().encode('Particulars,Opening'))).rejects.toMatchObject({ code: 'not_xlsx' });
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Sheet1').addRow(['Hello']);
    const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
    await expect(parseTallyTrialBalance(bytes)).rejects.toBeInstanceOf(TbImportError);
    await expect(parseTallyTrialBalance(bytes)).rejects.toMatchObject({ code: 'not_trial_balance' });
  });

  it('says no_rows when the trial balance has no ledgers', async () => {
    await expect(parseTallyTrialBalance(await tallyTb([]))).rejects.toMatchObject({ code: 'no_rows' });
  });
});

describe('periodDates', () => {
  it('reads both ends of a Tally period', () => {
    expect(periodDates('1-Apr-26 to 30-Apr-26')).toEqual({ from: '2026-04-01', to: '2026-04-30' });
    expect(periodDates('1-Apr-2026 to 31-Mar-2027')).toEqual({ from: '2026-04-01', to: '2027-03-31' });
  });
});
