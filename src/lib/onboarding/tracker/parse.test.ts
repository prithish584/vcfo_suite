import { describe, expect, it } from 'vitest';

import { decideDateOrder, parseTrackerWorkbook, readTrackerDate, remarkFacts } from './parse';
import { buildTrackerWorkbook, d, excelRow, type SheetSpec } from './test-workbook';

const REF = { error: '#REF!' } as const;

const apr: SheetSpec = {
  name: "Apr'26",
  title: 'Compliances for the month of April 2026',
  rows: [
    [1, 'GST', 'GSTR 1', d('2026-05-11'), d('2026-05-10'), ''],
    [REF, 'Direct Tax', 'TDS Payment', d('2026-05-07'), d('2026-05-06'), 'Challan No. 0510308 Rs. 12,500'],
    [3, 'Labour Registers', '', null, null, null],
    [null, 'The Minimum Wages Act', 'Register of Wages', d('2026-05-31'), d('2026-05-25'), ''],
    [null, null, 'Register of Fines', d('2026-05-31'), d('2026-05-25'), ''],
    [null, 'Shops and Establishments', 'Leave Salary', d('2026-05-31'), d('2026-05-26'), ''],
  ],
  // The S.No of the block is merged blank, and the Minimum Wages Act cell covers two registers.
  merges: [
    { fromRow: 3, toRow: 5, column: 0 },
    { fromRow: 3, toRow: 4, column: 1 },
  ],
  signature: true,
};

describe('parseTrackerWorkbook', () => {
  it('reads a month sheet in the new header style', async () => {
    const parsed = await parseTrackerWorkbook(await buildTrackerWorkbook([apr]));
    expect(parsed.errors).toEqual([]);
    expect(parsed.sheets).toEqual([
      expect.objectContaining({ name: "Apr'26", status: 'read', period: '2026-04', titlePeriod: '2026-04', headerRow: excelRow(apr, -1), rowCount: 5 }),
    ]);
    const [gst, tds, wages, fines, leave] = parsed.rows;
    expect(gst).toMatchObject({ act: 'GST', form: 'GSTR 1', dueOn: '2026-05-11', filedOn: '2026-05-10', section: null, period: '2026-04', rowNumber: excelRow(apr, 0) });
    // #REF! in S.No does not matter.
    expect(tds).toMatchObject({ act: 'Direct Tax', form: 'TDS Payment', filedOn: '2026-05-06', remarks: 'Challan No. 0510308 Rs. 12,500' });
    // The heading row is not a row; the rows under it carry its name, and the merged Act is carried down.
    expect(wages).toMatchObject({ act: 'The Minimum Wages Act', form: 'Register of Wages', section: 'Labour Registers' });
    expect(fines).toMatchObject({ act: 'The Minimum Wages Act', form: 'Register of Fines', section: 'Labour Registers' });
    expect(leave).toMatchObject({ act: 'Shops and Establishments', section: 'Labour Registers', filedOn: '2026-05-26' });
    // The signature block ends the table.
    expect(parsed.rows.some((r) => /Reporting|Date:|___/.test(r.act))).toBe(false);
  });

  it('reads the older header style with the title lower down', async () => {
    const old: SheetSpec = {
      name: 'April 2026',
      header: 'old',
      topPadding: 3,
      firstColumn: 3,
      title: 'Compliance Status for the Month of April - 2026',
      rows: [
        [1, 'Professional Tax - Monthly', 'Form V', d('2026-05-10'), d('2026-05-08'), 'Paid'],
        [2, 'Payroll', '-', '-', '', ''],
      ],
    };
    const parsed = await parseTrackerWorkbook(await buildTrackerWorkbook([old]));
    expect(parsed.sheets[0]).toMatchObject({ status: 'read', period: '2026-04', headerRow: excelRow(old, -1) });
    expect(parsed.rows[0]).toMatchObject({ act: 'Professional Tax - Monthly', form: 'Form V', filedOn: '2026-05-08', remarks: 'Paid' });
    // A dash means no form and no date, not a bad date.
    expect(parsed.rows[1]).toMatchObject({ act: 'Payroll', form: '', dueOn: null, dueError: null, filedOn: null, filedError: null });
  });

  it('skips hidden sheets, reads sheets out of order, and takes each period from the sheet name', async () => {
    const row = (filed: string) => [[1, 'GST', 'GSTR 3B', null, d(filed), '']];
    const parsed = await parseTrackerWorkbook(
      await buildTrackerWorkbook([
        { name: 'Jun-26', rows: row('2026-07-19') },
        { name: 'Dmmy', state: 'hidden', rows: row('2026-01-01') },
        { name: 'May 2026 ', rows: row('2026-06-18') },
        { name: "Sept'26", rows: row('2026-10-19') },
      ]),
    );
    expect(parsed.sheets.map((s) => [s.name, s.status, s.period])).toEqual([
      ['Jun-26', 'read', '2026-06'],
      ['Dmmy', 'hidden', null],
      ['May 2026 ', 'read', '2026-05'],
      ["Sept'26", 'read', '2026-09'],
    ]);
    expect(parsed.rows.map((r) => r.period)).toEqual(['2026-06', '2026-05', '2026-09']);
  });

  it('flags impossible dates on the row and in the warnings', async () => {
    const may: SheetSpec = {
      name: "May'26",
      rows: [
        [1, 'Labour Registers', '', null, null, null],
        [null, 'The Equal Remuneration', 'Form D', '31-06-2026', '', ''],
        [2, 'GST', 'GSTR 1', d('2026-06-11'), '30-02-2026', ''],
        [3, 'NPS', 'Deposit', d('2026-06-25'), 'filed', ''],
      ],
    };
    const parsed = await parseTrackerWorkbook(await buildTrackerWorkbook([may]));
    const [register, gst, nps] = parsed.rows;
    expect(register).toMatchObject({ dueRaw: '31-06-2026', dueOn: null, section: 'Labour Registers' });
    expect(register!.dueError).toMatch(/not a real date: June 2026 has 30 days/);
    expect(gst!.filedError).toMatch(/February 2026 has 28 days/);
    expect(nps!.filedError).toMatch(/"filed" is not a date/);
    expect(parsed.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sheet: "May'26", row: excelRow(may, 1), column: 'Due Date' }),
        expect.objectContaining({ sheet: "May'26", row: excelRow(may, 2), column: 'Filed Date' }),
      ]),
    );
  });

  it('reads typed dates month first when the sheet shows it, and day first otherwise', async () => {
    const parsed = await parseTrackerWorkbook(
      await buildTrackerWorkbook([
        {
          name: "Jun'26",
          rows: [
            [1, 'GST', 'GSTR 1', '07/11/2026', '07/09/2026', ''],
            [2, 'GST', 'GSTR 3B', '07/20/2026', '07/19/2026', ''],
          ],
        },
        { name: "Jul'26", rows: [[1, 'GST', 'GSTR 1', '11-08-2026', '09-08-2026', '']] },
      ]),
    );
    expect(parsed.sheets.map((s) => s.dateOrder)).toEqual(['mdy', 'dmy']);
    expect(parsed.rows.map((r) => r.filedOn)).toEqual(['2026-07-09', '2026-07-19', '2026-08-09']);
  });

  it('reads hidden rows and marks them', async () => {
    const parsed = await parseTrackerWorkbook(
      await buildTrackerWorkbook([
        {
          name: "Aug'26",
          rows: [
            [1, 'GST', 'GSTR 1', d('2026-09-11'), d('2026-09-10'), ''],
            [REF, 'Direct Tax', 'TDS Filing - Form 24Q_Q1', d('2026-07-31'), null, ''],
          ],
          hiddenRows: [1],
        },
      ]),
    );
    expect(parsed.rows.map((r) => r.hidden)).toEqual([false, true]);
  });

  it('uses the title when the sheet name has no month, and warns when the two disagree', async () => {
    const parsed = await parseTrackerWorkbook(
      await buildTrackerWorkbook([
        { name: 'Current', title: 'Compliances/Activities for the month of July 2026', rows: [[1, 'GST', 'GSTR 1', null, null, '']] },
        { name: "Oct'24", title: 'Compliance Status for the Month of November - 2024', rows: [[1, 'GST', 'GSTR 1', null, null, '']] },
        { name: 'Notes', rows: [[1, 'GST', 'GSTR 1', null, null, '']] },
      ]),
    );
    expect(parsed.sheets.map((s) => [s.status, s.period])).toEqual([
      ['read', '2026-07'],
      ['read', '2024-10'],
      ['no_period', null],
    ]);
    expect(parsed.warnings.map((w) => w.message)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/title's month \(July 2026\)/),
        expect.stringMatching(/sheet name says October 2024 but its title says November 2024/),
        expect.stringMatching(/Neither the sheet name nor its title names a month/),
      ]),
    );
  });

  it('reports a file that is not a workbook, and a workbook with no month sheet', async () => {
    const bad = await parseTrackerWorkbook(new TextEncoder().encode('not a workbook'));
    expect(bad.errors[0]!.message).toMatch(/not an Excel workbook/);
    const none = await parseTrackerWorkbook(await buildTrackerWorkbook([{ name: 'Dmmy', state: 'hidden', rows: [] }]));
    expect(none.errors[0]!.message).toMatch(/No month sheet could be read/);
  });
});

describe('dates', () => {
  it('decides the order from numbers above 12', () => {
    expect(decideDateOrder(['31-05-2026', '06-07-2026'])).toEqual({ order: 'dmy', mixed: false });
    expect(decideDateOrder(['05/31/2026', '06/07/2026'])).toEqual({ order: 'mdy', mixed: false });
    expect(decideDateOrder(['06/07/2026'])).toEqual({ order: 'dmy', mixed: false });
    expect(decideDateOrder(['31/05/2026', '05/31/2026'])).toEqual({ order: 'dmy', mixed: true });
  });

  it('reads date cells, serials, formulas and typed forms', () => {
    expect(readTrackerDate(d('2026-07-06'), 'dmy').iso).toBe('2026-07-06');
    expect(readTrackerDate(46209, 'dmy').iso).toBe('2026-07-06');
    expect(readTrackerDate({ formula: 'E5+1', result: d('2026-07-07') } as never, 'dmy').iso).toBe('2026-07-07');
    expect(readTrackerDate('6th Jul 2026', 'dmy').iso).toBe('2026-07-06');
    expect(readTrackerDate('Jul 6, 2026', 'dmy').iso).toBe('2026-07-06');
    expect(readTrackerDate('2026-07-06', 'mdy').iso).toBe('2026-07-06');
    expect(readTrackerDate('06.07.26', 'dmy').iso).toBe('2026-07-06');
    expect(readTrackerDate('N/A', 'dmy')).toEqual({ raw: 'N/A', iso: null, error: null });
    expect(readTrackerDate({ error: '#REF!' } as never, 'dmy').error).toMatch(/not a date/);
    expect(readTrackerDate('31-Jun-2026', 'dmy').error).toMatch(/June 2026 has 30 days/);
    expect(readTrackerDate('13/13/2026', 'dmy').error).toMatch(/no month 13/);
  });
});

describe('remarkFacts', () => {
  it('finds reference numbers and an amount', () => {
    expect(remarkFacts('ARN: AA3607260123456, paid Rs. 1,25,000.50')).toEqual({
      references: [{ label: 'arn', value: 'AA3607260123456' }],
      amount: 125000.5,
    });
    expect(remarkFacts('Challan No. 0510308 dated 06-07-2026').references).toEqual([{ label: 'challan no', value: '0510308' }]);
    expect(remarkFacts('Filed on time')).toEqual({ references: [], amount: null });
  });
});
