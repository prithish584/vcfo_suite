import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';

import { parseClientCalendarWorkbook, splitBranchSuffix } from './parse';

const HEADERS = [
  'Due Date', 'Act', 'Compliance', 'Applies To', 'Note', 'Client', 'CIN / LLPIN', 'PAN', 'Branch / State', 'State Code',
  'GSTIN', 'Category', 'Act / Area', 'Frequency', 'Owner', 'Owner Name', 'Reviewer', 'Reviewer Name', 'Source Row',
];

const CLIENT = ['Acme Private Limited', 'U72900KA2020PTC123456', 'AABCA1234B'];

/** One Calendar row in the template's column order. */
function row(due: unknown, title: string, extra: { client?: string[]; branch?: string; state?: string; area?: string; owner?: string; reviewer?: string } = {}) {
  const [name, cin, pan] = extra.client ?? CLIENT;
  return [due, 'GST', title, 'All', '', name, cin, pan, extra.branch ?? 'Head Office', extra.state ?? 'KA', '', 'Tax', extra.area ?? 'GST', 'Monthly', extra.owner ?? 'Lead', '', extra.reviewer ?? 'Manager', '', 1];
}

async function workbook(rows: unknown[][], { sheet = 'Calendar', headers = HEADERS }: { sheet?: string; headers?: string[] } = {}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheet);
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe('splitBranchSuffix', () => {
  it('takes the branch copy suffix off the title', () => {
    expect(splitBranchSuffix('GSTR-3B (Monthly) - Bengaluru Branch (KA)')).toEqual({ title: 'GSTR-3B (Monthly)', branchCopy: true });
    expect(splitBranchSuffix('  GSTR-1 (Monthly) ')).toEqual({ title: 'GSTR-1 (Monthly)', branchCopy: false });
  });
});

describe('parseClientCalendarWorkbook', () => {
  it('reads the client and its rows', async () => {
    const parsed = await parseClientCalendarWorkbook(
      await workbook([
        row(d('2027-05-20'), 'GSTR-3B (Monthly)'),
        row(d('2027-05-20'), 'GSTR-3B (Monthly) - Bengaluru Branch (KA)', { branch: 'Bengaluru Branch' }),
      ]),
    );
    expect(parsed.errors).toEqual([]);
    expect(parsed.client).toEqual({ name: 'Acme Private Limited', cin: 'U72900KA2020PTC123456', pan: 'AABCA1234B' });
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toMatchObject({ rowNumber: 2, dueOn: '2027-05-20', title: 'GSTR-3B (Monthly)', branchCopy: false, stateCode: 'KA', owner: 'Lead', reviewer: 'Manager' });
    expect(parsed.rows[1]).toMatchObject({ title: 'GSTR-3B (Monthly)', branchCopy: true, branch: 'Bengaluru Branch' });
  });

  it('warns on a row with a bad date and leaves it out', async () => {
    const parsed = await parseClientCalendarWorkbook(await workbook([row('next week', 'GSTR-1 (Monthly)'), row(d('2027-05-11'), 'GSTR-1 (Monthly)')]));
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.warnings).toEqual([expect.objectContaining({ row: 2, column: 'Due Date' })]);
  });

  it('refuses a file with rows for two clients', async () => {
    const parsed = await parseClientCalendarWorkbook(
      await workbook([row(d('2027-05-11'), 'GSTR-1 (Monthly)'), row(d('2027-05-20'), 'GSTR-3B (Monthly)', { client: ['Other Ltd', 'U11111MH2019PTC000001', 'AAACO0000A'] })]),
    );
    expect(parsed.errors).toEqual([expect.objectContaining({ row: 3 })]);
  });

  it('refuses a sheet with no client columns: that is the firm-wide calendar', async () => {
    const parsed = await parseClientCalendarWorkbook(await workbook([[d('2027-05-11'), 'GST', 'GSTR-1']], { headers: ['Due Date', 'Act', 'Compliance'] }));
    expect(parsed.errors[0].message).toMatch(/Statutory calendar page/);
  });

  it('refuses a workbook with no Calendar sheet', async () => {
    const parsed = await parseClientCalendarWorkbook(await workbook([row(d('2027-05-11'), 'GSTR-1 (Monthly)')], { sheet: 'Sheet1' }));
    expect(parsed.errors[0].message).toMatch(/No Calendar sheet/);
  });

  it('refuses a file that is not a workbook', async () => {
    const parsed = await parseClientCalendarWorkbook(new TextEncoder().encode('not a workbook'));
    expect(parsed.errors[0].message).toMatch(/not an Excel workbook/);
  });
});
