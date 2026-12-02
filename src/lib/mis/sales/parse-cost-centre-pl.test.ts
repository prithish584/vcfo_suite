import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { monthOfPeriod, readCostCentrePl } from './parse-cost-centre-pl';

/** A Zoho Books "Profit and Loss" run for one cost centre, laid out as Zoho exports it (sample names and figures). */
async function plFile(centre: string, rows: Array<[string, string, number | string]>, period = 'From 01/10/2026 To 31/10/2026'): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`Profit and Loss - ${centre}`.slice(0, 31));
  ws.addRow([`Demo Firm Private Limited\n            Profit and Loss\n            Basis: Accrual\n                        ${period}\n            \n               Cost Centre: ${centre}`]);
  ws.addRow(['Account ', 'Account Code ', 'Total ']);
  for (const r of rows) ws.addRow(r);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

const CLIENT_ROWS: Array<[string, string, number | string]> = [
  ['Operating Income', '', ''],
  ['          Management Fee', '', 100000.5],
  ['          Talent Acquisition Fee', '', 50000],
  ['Total for Operating Income', '', 0],
  ['Cost of Goods Sold', '', ''],
  ['Total for Cost of Goods Sold', '', 0],
  ['Gross Profit', '', 0],
  ['Operating Expense', '', ''],
  ['          Legal & Professional Charges', 'T0022', 12500],
  ['          Salaries', 'T0036', 20000.25],
  ['Total for Operating Expense', '', 0],
  ['Operating Profit', '', 0],
  ['Non Operating Income', '', ''],
  ['          Interest Income', '', 300],
  ['Total for Non Operating Income', '', 0],
  ['Non Operating Expense', '', ''],
  ['Total for Non Operating Expense', '', 0],
  ['Net Profit/Loss', '', 0],
  ['Other Comprehensive Income', '', ''],
  ['Total for Other Comprehensive Income', '', 0],
];

describe('readCostCentrePl', () => {
  it('reads the cost centre, the month and each section from the account rows, never from the zero totals', async () => {
    const pl = await readCostCentrePl(await plFile('Client One', CLIENT_ROWS));
    expect(pl).toMatchObject({
      costCentre: 'Client One',
      month: '2026-10',
      periodText: 'From 01/10/2026 To 31/10/2026',
      revenue: 150000.5,
      cost: 32500.25,
      income: [
        { account: 'Management Fee', amount: 100000.5 },
        { account: 'Talent Acquisition Fee', amount: 50000 },
      ],
      otherIncome: [{ account: 'Interest Income', amount: 300 }],
    });
  });

  it('reads a cost centre with costs only (the firm-wide one) as no revenue', async () => {
    const pl = await readCostCentrePl(await plFile('Firm General', [['Operating Income', '', ''], ['Total for Operating Income', '', 0], ['Operating Expense', '', ''], ['          Rent - Office', 'T0034', '3,83,000.00']]));
    expect(pl).toMatchObject({ costCentre: 'Firm General', revenue: 0, cost: 383000 });
  });

  it('is null for a file that is not a cost-centre Profit and Loss', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('TB').addRow(['Particulars', 'Debit', 'Credit']);
    expect(await readCostCentrePl(new Uint8Array(await wb.xlsx.writeBuffer()))).toBeNull();
    expect(await readCostCentrePl(new TextEncoder().encode('Customer Name,Sales\nA,1\n'))).toBeNull();
  });

  it('reads the month from the period, day first unless the numbers say otherwise', () => {
    expect(monthOfPeriod('From 01/10/2026 To 31/10/2026')).toBe('2026-10');
    expect(monthOfPeriod('From 10/01/2026 To 10/31/2026')).toBe('2026-10');
    expect(monthOfPeriod('From 01/11/2026 To 30/11/2026')).toBe('2026-11');
    expect(monthOfPeriod('no period')).toBeNull();
  });
});
