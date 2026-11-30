import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { headTypeOf, parseLegacyMisWorkbook } from './import-legacy';

type Cell = string | number | null;

/** A "2. Mapping" sheet laid out like the pilot client's MIS workbook (the rows are searched, not fixed). */
async function legacyWorkbook(opts: { alloc?: Array<[string, number | null]>; ledgers?: Array<[string, string]>; heads?: Array<[string, string, string]> } = {}) {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('How To Use').addRow(['Read me']);
  const ws = wb.addWorksheet('2. Mapping');
  const rows: Cell[][] = [
    ['2. MAPPING & SETTINGS'],
    [],
    ['SETTINGS'],
    ['Company name', 'Acme Services Private Limited'],
    ['Show amounts in', 'Lakhs', 100000],
    ['Tally Net Profit for the month (optional)', 1234.5],
    [],
    ['CORPORATE OVERHEAD ALLOCATION %'],
    ['Service Line', 'Allocation %'],
    ...(opts.alloc ?? [
      ['TA', 0.25],
      ['BSS', 0.75],
      ['Workspace', null],
    ]).map(([n, p]) => [n, p] as Cell[]),
    ['Total', 1, 'OK'],
    [],
    ['LEDGER MAPPING', null, null, null, null, 'REPORT HEADS'],
    ['Tally Ledger Name', 'Report Head (pick)', 'Type (auto)', 'Service Line (auto)', null, 'Report Head', 'Type', 'Service Line'],
  ];
  const heads = opts.heads ?? [
    ['TA Service Revenue', 'Revenue', 'TA'],
    ['BSS Employee Cost', 'Direct Cost', 'BSS'],
    ['Legal & Professional', 'Overhead', 'Corporate'],
    ['Depreciation', 'Depreciation', 'Corporate'],
    ['Cash & Bank Balances', 'Cash & Bank', ''],
    ['Not in MIS (Balance Sheet)', 'Not in MIS', ''],
  ];
  const ledgers = opts.ledgers ?? [
    ['Talent Acquisition Fee', 'TA Service Revenue'],
    ['Salaries', 'BSS Employee Cost'],
    ['Legal & Professional Charges', 'Legal & Professional'],
    ['HSBC BANK', 'Cash & Bank Balances'],
    ['Advance Tax', 'Not in MIS (Balance Sheet)'],
  ];
  const n = Math.max(heads.length, ledgers.length);
  for (let i = 0; i < n; i++) {
    const l = ledgers[i];
    const h = heads[i];
    rows.push([l?.[0] ?? null, l?.[1] ?? null, null, null, null, h?.[0] ?? null, h?.[1] ?? null, h?.[2] ?? null]);
  }
  for (const r of rows) ws.addRow(r);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

describe('parseLegacyMisWorkbook', () => {
  it('reads the settings block', async () => {
    const out = await parseLegacyMisWorkbook(await legacyWorkbook());
    expect(out.company).toBe('Acme Services Private Limited');
    expect(out.amountsIn).toBe('lakhs');
    expect(out.tallyNetProfit).toBe(1234.5);
  });

  it('reads the revenue lines with their OH % and adds overhead pools named by heads', async () => {
    const out = await parseLegacyMisWorkbook(await legacyWorkbook());
    expect(out.serviceLines).toEqual([
      { name: 'TA', kind: 'line', sort: 0, allocationPct: 0.25 },
      { name: 'BSS', kind: 'line', sort: 1, allocationPct: 0.75 },
      { name: 'Workspace', kind: 'line', sort: 2, allocationPct: null },
      { name: 'Corporate', kind: 'overhead_pool', sort: 3, allocationPct: null },
    ]);
  });

  it('reads the report heads with their type and line; cash and balance-sheet heads have no line', async () => {
    const out = await parseLegacyMisWorkbook(await legacyWorkbook());
    expect(out.heads.map((h) => [h.name, h.type, h.serviceLine])).toEqual([
      ['TA Service Revenue', 'revenue', 'TA'],
      ['BSS Employee Cost', 'direct', 'BSS'],
      ['Legal & Professional', 'overhead', 'Corporate'],
      ['Depreciation', 'depreciation', 'Corporate'],
      ['Cash & Bank Balances', 'cash', null],
      ['Not in MIS (Balance Sheet)', 'not_in_mis', null],
    ]);
  });

  it('reads the ledger map and skips rows that point at an unknown head', async () => {
    const out = await parseLegacyMisWorkbook(
      await legacyWorkbook({
        ledgers: [
          ['Salaries', 'BSS Employee Cost'],
          ['Mystery', 'No Such Head'],
          ['Salaries', 'TA Service Revenue'],
          ['Unpicked', ''],
        ],
      }),
    );
    expect(out.ledgerMap).toEqual([{ ledger: 'Salaries', head: 'BSS Employee Cost' }]);
    expect(out.warnings).toHaveLength(2);
    expect(out.warnings.join(' ')).toMatch(/No Such Head/);
    expect(out.warnings.join(' ')).toMatch(/mapped twice/);
  });

  it('refuses a non-xlsx file and a workbook with no mapping sheet', async () => {
    await expect(parseLegacyMisWorkbook(new TextEncoder().encode('hello'))).rejects.toMatchObject({ code: 'not_xlsx' });
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Sheet1').addRow(['Nothing']);
    await expect(parseLegacyMisWorkbook(new Uint8Array(await wb.xlsx.writeBuffer()))).rejects.toMatchObject({
      code: 'no_mapping_sheet',
    });
  });
});

describe('headTypeOf', () => {
  it("reads the workbook's type words", () => {
    expect(headTypeOf('Direct Cost')).toBe('direct');
    expect(headTypeOf('Cash & Bank')).toBe('cash');
    expect(headTypeOf('Not in MIS')).toBe('not_in_mis');
    expect(headTypeOf('Other Income')).toBe('other_income');
    expect(headTypeOf('Gibberish')).toBeNull();
  });
});
