import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { parseClientRevenue, SalesImportError } from './parse-client-revenue';

async function xlsx(rows: Array<Array<string | number | null>>): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  for (const r of rows) ws.addRow(r);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

const TALLY_HEAD = ['Date', 'Particulars', 'Buyer', 'Voucher Type', 'Voucher No.', 'GSTIN/UIN', 'Value', 'Gross Total', 'IGST'];

describe('parseClientRevenue', () => {
  it('reads a Tally sales register: Value (before GST) per buyer, summed', async () => {
    const bytes = await xlsx([
      ['Demo Firm LLP'],
      ['Sales Register'],
      ['1-Nov-26 to 30-Nov-26'],
      TALLY_HEAD,
      ['2026-11-03', 'Acme Retail Private Limited', 'Acme Retail Private Limited', 'Sales', 'INV/1', '', 100000.5, 118000.59, 18000.09],
      ['2026-11-18', 'Acme Retail Private Limited', 'Acme Retail Private Limited', 'Sales', 'INV/2', '', 50000, 59000, 9000],
      ['2026-11-20', 'Globex Foods', '', 'Sales', 'INV/3', '', 25000, 29500, 4500],
      ['2026-11-21', 'Globex Foods', '', 'Credit Note', 'CN/1', '', 1000, 1180, 180],
      ['Grand Total', null, null, null, null, null, 175000.5, 206500.59, null],
    ]);
    const r = await parseClientRevenue(bytes);
    expect(r.source).toBe('tally');
    expect(r.periodText).toBe('1-Nov-26 to 30-Nov-26');
    expect(r.parties).toEqual([
      { name: 'Acme Retail Private Limited', revenue: 150000.5 },
      { name: 'Globex Foods', revenue: 25000 },
    ]);
    expect(r.total).toBe(175000.5);
    expect(r.rows).toBe(3);
  });

  it('reads a Zoho Books "Sales by Customer" export (xlsx), using Sales without tax', async () => {
    const bytes = await xlsx([
      ['Demo Firm'],
      ['Sales by Customer'],
      ['From 01/11/2026 To 30/11/2026'],
      ['Customer Name', 'Invoice Count', 'Sales', 'Sales With Tax'],
      ['Acme Retail', 2, 150000.5, 177000.59],
      ['Initech Labs', 1, 73190, 86364.2],
      ['Total', 3, 223190.5, 263364.79],
    ]);
    const r = await parseClientRevenue(bytes);
    expect(r.source).toBe('zoho');
    expect(r.parties).toEqual([
      { name: 'Acme Retail', revenue: 150000.5 },
      { name: 'Initech Labs', revenue: 73190 },
    ]);
    expect(r.total).toBe(223190.5);
    expect(r.warnings).toEqual([]);
  });

  it('reads a Zoho CSV invoice list and sums each customer', async () => {
    const csv = '\uFEFFInvoice Date,Invoice Number,Customer Name,Sub Total,Total\n2026-11-02,INV-1,"Acme Retail",1000.25,1180.30\n2026-11-09,INV-2,"Acme Retail","2,000.00","2,360.00"\n2026-11-10,INV-3,"Stark, Mobility",500,590\n';
    const r = await parseClientRevenue(new TextEncoder().encode(csv));
    expect(r.source).toBe('zoho');
    expect(r.parties).toEqual([
      { name: 'Acme Retail', revenue: 3000.25 },
      { name: 'Stark, Mobility', revenue: 500 },
    ]);
  });

  it('warns when only Sales With Tax is there', async () => {
    const bytes = await xlsx([['Customer Name', 'Sales With Tax'], ['Acme', 1180]]);
    const r = await parseClientRevenue(bytes);
    expect(r.parties).toEqual([{ name: 'Acme', revenue: 1180 }]);
    expect(r.warnings[0]).toMatch(/includes GST/);
  });

  it('refuses a file that is neither', async () => {
    await expect(parseClientRevenue(await xlsx([['Particulars', 'Debit', 'Credit'], ['Rent', 1, 0]]))).rejects.toThrow(SalesImportError);
    await expect(parseClientRevenue(new TextEncoder().encode('a,b\n1,2\n'))).rejects.toMatchObject({ code: 'not_sales_file' });
  });

  it('says no_rows when the customer table is empty', async () => {
    await expect(parseClientRevenue(await xlsx([['Customer Name', 'Sales'], ['Total', 0]]))).rejects.toMatchObject({ code: 'no_rows' });
  });
});
