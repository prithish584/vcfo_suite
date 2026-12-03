import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { codeKey, detectEntomoFile, nameKey, parseEntomoPair } from './entomo-pair';
import { TimesheetImportError } from './parse-entomo';
import { monthOfFileName } from './parse-pay-register';

type Cell = ExcelJS.CellValue;

/** Invented people and numbers only; the real exports hold salaries and are never committed. */
async function workbook(sheets: Array<{ name: string; rows: Cell[][] }>) {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name);
    for (const r of s.rows) ws.addRow(r);
  }
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const blank = (n: number): Cell[][] => Array.from({ length: n }, () => []);

const EMP_HEAD = ['Employee ID', 'UAN', 'Employee Name', 'Cost Center', 'DOJ', 'LWD', 'Basic Salary', 'Gross Salary', 'Working Days', 'Gross Earnings', 'Total Deductions', 'Net Pay'];
const emp = (id: Cell, name: Cell, grossSalary: Cell, grossEarnings: Cell): Cell[] => [id, 'UAN1', name, 'CC1', day('2020-04-01'), null, 1000, grossSalary, 31, grossEarnings, 100, 900];

// The heading sits on row 10, with the month's dates and a totals row above it.
const employeesTab = (people: Cell[][], dates = true): Cell[][] => [
  ...blank(3),
  [null, null, null, null, dates ? day('2026-10-01') : null],
  [null, null, null, null, dates ? day('2026-10-31') : null],
  [null, null, null, null, dates ? { formula: 'E4+1', result: day('2026-10-02') } : null],
  [null, null, null, null, dates ? day('2026-11-07') : null],
  [],
  [null, null, null, null, null, null, 5000, 999999, null, 888888, 500, 4500],
  EMP_HEAD,
  ...people,
];

const CON_HEAD = ['Consultants', 'Name', 'Cost Center', 'DOJ', 'Fee', 'Working Days', 'LOP', 'Net Pay Days', 'Taxable Value', 'GST', 'TDS', 'Net Payment'];

const payRows = {
  employees: employeesTab([
    emp('000003', 'Asha  Rao', 90000, { formula: 'SUM(G11:H11)', result: 80000 }),
    emp('000012', 'Ravi Kumar', 60000, '55,000'),
    emp('000020', 'Meera Nair', 50000, { error: '#REF!' } as Cell),
    emp('000031', 'Pay Only', 40000, 40000),
    emp(null, null, 1, 1),
    emp(null, 'Total', 240000, 175000),
  ]),
  consultants: [
    [],
    [null, null, null, null, null, day('2026-10-01')],
    CON_HEAD,
    ['CON007', 'Dev Shah', 'CC2', day('2024-01-01'), 70000, 31, 1, 30, { formula: 'E4/31*30', result: 67741.935 }, 12193.55, 6774.19, 73161.3],
    ['CON008', 'Lila Bose', 'CC2', day('2024-02-01'), 30000, 31, 0, 31, null, null, 3000, 27000],
    ['CON009', 'Omar Khan', 'CC2', 'NA', 20000, 31, 0, 31, { formula: 'X1', result: { error: '#N/A' } } as Cell, null, 2000, 18000],
  ] as Cell[][],
};

const payRegister = (opts: { consultants?: boolean; dates?: boolean } = {}) =>
  workbook([
    {
      name: 'Summary',
      rows: [
        ['Particulars', 'Amount'],
        ['Gross Earnings', 123456],
      ],
    },
    { name: 'EOR', rows: employeesTab([emp('E900', 'Eor Person', 77777, 77777)]) },
    { name: "Leave Enc. -Sample Ee's", rows: [EMP_HEAD, emp('000099', 'Leave Person', 1, 11111)] },
    { name: ' employees ', rows: opts.dates === false ? employeesTab(payRows.employees.slice(10), false) : payRows.employees },
    ...(opts.consultants === false ? [] : [{ name: 'Consultants', rows: payRows.consultants }]),
    {
      name: 'Sheet1',
      rows: [
        ['Employee Name', 'Notes'],
        ['Nobody Here', 'x'],
      ],
    },
  ]);

const LOG_HEAD = [
  'S.No',
  'Employee Name',
  'Employee ID',
  'Designation',
  'Week Start Date',
  'Project Name',
  'Activity',
  'Activity Date',
  'Total Hours',
  'Total Hours (HH:MM)',
  'Approval Status',
  'Client',
];
const entry = (n: number, name: string, id: string | null, project: string | null, date: Cell, hours: Cell, status: string, client: string | null): Cell[] => [
  n,
  name,
  id,
  'Analyst',
  '28/09/2026',
  project,
  'Work',
  date,
  hours,
  '00:00',
  status,
  client,
];

const logRows: Cell[][] = [
  LOG_HEAD,
  ['Asha Rao'],
  entry(1, 'Asha Rao', '3', 'Project X', '30/09/2026', 8, 'Approved', 'Client One'),
  entry(2, 'Asha Rao', '3', 'Project X', '01/10/2026', 7.5, 'Approved', ' Client One '),
  entry(3, 'Asha Rao', '3', 'Project X', day('2026-10-02'), 2.25, 'Draft', 'Client Two'),
  entry(4, 'Asha Rao', '3', 'Project X', '05/10/2026', '4', 'Approved', 'Client One'),
  ['Ravi Kumar'],
  entry(5, 'RAVI  KUMAR.', 'X-77', 'Internal Project', '06/10/2026', 6, 'Approved', null),
  entry(6, 'Ravi Kumar', 'X-77', null, '07/10/2026', 1, 'Draft', null),
  ['Dev Shah'],
  entry(7, 'Dev Shah', 'con007', 'Project Y', '31/10/2026', 5, 'Approved', 'Client Two'),
  entry(8, 'Dev Shah', 'con007', 'Project Y', '01/11/2026', 5, 'Approved', 'Client Two'),
  ['New Joiner'],
  entry(9, 'New Joiner', '000555', 'Project Y', '15/10/2026', 3, 'Approved', 'Client Two'),
  entry(10, 'New Joiner', '000555', 'Project Y', '16/10/2026', 3, 'Approved', 'Client One'),
  [],
];
const timesheetLog = (rows = logRows) => workbook([{ name: 'Timesheet Comprehensive', rows }]);

const PAY_NAME = 'Sample_Pay_Register_Oct-26.xlsx';
const LOG_NAME = 'Timesheet Comprehensive.xlsx';
const pair = async (opts: { month?: string } = {}, pay = payRegister(), log = timesheetLog(), payName = PAY_NAME) =>
  parseEntomoPair(
    [
      { name: payName, bytes: await pay },
      { name: LOG_NAME, bytes: await log },
    ],
    opts,
  );

async function codeOf(p: Promise<unknown>): Promise<string> {
  const err = await p.then(
    () => null,
    (e) => e,
  );
  expect(err).toBeInstanceOf(TimesheetImportError);
  return (err as TimesheetImportError).code;
}

describe('detectEntomoFile', () => {
  it('tells the three exports apart', async () => {
    expect(await detectEntomoFile(await payRegister())).toBe('pay_register');
    expect(await detectEntomoFile(await timesheetLog())).toBe('timesheet_log');
    const allocation = await workbook([
      {
        name: "OCT'26",
        rows: [
          ['Employees Name', 'Gross Earnings', 'Timesheet Hours', 'Client One'],
          ['Asha Rao', 100, 8, 8],
        ],
      },
    ]);
    expect(await detectEntomoFile(allocation)).toBe('allocation');
    expect(await detectEntomoFile(await workbook([{ name: 'Sheet1', rows: [['a', 'b']] }]))).toBeNull();
    expect(await detectEntomoFile(new TextEncoder().encode('not a workbook'))).toBeNull();
  });

  it('does not take a workbook of decoy tabs for a pay register', async () => {
    const decoys = await workbook([
      { name: 'EOR', rows: employeesTab([emp('E900', 'Eor Person', 77777, 77777)]) },
      { name: 'Leave Encashment', rows: [EMP_HEAD, emp('000099', 'Leave Person', 1, 11111)] },
    ]);
    expect(await detectEntomoFile(decoys)).toBeNull();
  });

  it('finds an employees tab under another name by its headings', async () => {
    const renamed = await workbook([
      { name: 'EOR', rows: employeesTab([emp('E900', 'Eor Person', 77777, 77777)]) },
      { name: 'Staff Oct', rows: employeesTab([emp('000003', 'Asha Rao', 90000, 80000)]) },
    ]);
    const out = await pair({}, Promise.resolve(renamed));
    expect(out.rows.filter((r) => r.gross !== null).map((r) => [r.rawName, r.gross])).toEqual([['Asha Rao', 80000]]);
  });
});

describe('parseEntomoPair', () => {
  it('reads the Employees tab among the decoys, with Gross Earnings and not Gross Salary', async () => {
    const out = await pair();
    expect(out.sheetName).toBe('Pay register + timesheet');
    expect(out.month).toBe('2026-10');
    expect(out.sheets).toEqual([]);
    expect(out.files).toEqual({ payRegister: PAY_NAME, timesheet: LOG_NAME });
    expect(out.rows.map((r) => r.rawName)).toEqual(['Asha Rao', 'Ravi Kumar', 'Meera Nair', 'Pay Only', 'Dev Shah', 'Lila Bose', 'Omar Khan', 'New Joiner']);
    expect(out.rows.map((r) => r.sourceRow)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(out.rows[0]).toEqual({ sourceRow: 1, rawCode: '000003', rawName: 'Asha Rao', gross: 80000, timesheetHours: 13.75, hours: { 'Client One': 11.5, 'Client Two': 2.25 }, kind: 'fte' });
    // A number stored as text is read, and an error cell reads as empty.
    expect(out.rows[1].gross).toBe(55000);
    expect(out.rows[2].gross).toBeNull();
    // Neither the EOR tab nor the leave-encashment tab nor the totals row is read as people.
    expect(out.rows.some((r) => /eor|leave|total|nobody/i.test(r.rawName))).toBe(false);
    // The EOR tab is added up per cost center instead, to be charged to that client in full.
    expect(out.eor).toEqual([{ client: 'CC1', people: 1, gross: 77777 }]);
  });

  it('reads consultants with Taxable Value, falling back to Fee', async () => {
    const out = await pair();
    const consultants = out.rows.filter((r) => r.kind === 'consultant');
    expect(consultants.map((r) => [r.rawCode, r.rawName, r.gross])).toEqual([
      ['CON007', 'Dev Shah', 67741.94],
      ['CON008', 'Lila Bose', 30000],
      ['CON009', 'Omar Khan', 20000],
    ]);
    expect(out.rows.filter((r) => r.kind === 'fte')).toHaveLength(5);
  });

  it('reads a pay register that has no Consultants tab', async () => {
    const out = await pair({}, payRegister({ consultants: false }));
    expect(out.rows.map((r) => r.rawName)).toEqual(['Asha Rao', 'Ravi Kumar', 'Meera Nair', 'Pay Only', 'Dev Shah', 'New Joiner']);
    expect(out.rows[4]).toMatchObject({ kind: 'fte', gross: null, rawCode: 'con007', timesheetHours: 5 });
  });

  it('takes the month from the dates above the heading, then the file name, then the month on screen, then the busiest month', async () => {
    expect((await pair()).month).toBe('2026-10');
    const noDates = payRegister({ dates: false });
    const files = async (payName: string) => [
      { name: payName, bytes: await noDates },
      { name: LOG_NAME, bytes: await timesheetLog() },
    ];
    expect((await parseEntomoPair(await files('Sample_Pay_Register_Sep-26.xlsx'))).month).toBe('2026-09');
    expect((await parseEntomoPair(await files('register.xlsx'))).month).toBe('2026-10');
    expect((await parseEntomoPair(await files('register.xlsx'), { month: '2026-11' })).month).toBe('2026-11');
  });

  it("keeps the register's own month when another month is on screen (October files opened under November)", async () => {
    const out = await pair({ month: '2026-11' });
    expect(out.month).toBe('2026-10');
    expect(out.rows.reduce((s, r) => s + (r.timesheetHours ?? 0), 0)).toBe(31.75);
  });

  it('reads month names in file names', () => {
    expect(monthOfFileName('Sample_Pay_Register_Oct-26.xlsx')).toBe('2026-10');
    expect(monthOfFileName('Pay Register October 2026 (final).xlsx')).toBe('2026-10');
    expect(monthOfFileName("payroll APR'27.xlsx")).toBe('2027-04');
    expect(monthOfFileName('register v2.xlsx')).toBeNull();
  });

  it('skips separator rows, reads text and real dates, and leaves out entries outside the month', async () => {
    const out = await pair();
    expect(out.outsideMonth).toBe(2);
    expect(out.rows.reduce((s, r) => s + (r.timesheetHours ?? 0), 0)).toBe(31.75);
    // A register that does not say its month takes the month on screen.
    const nov = await pair({ month: '2026-11' }, payRegister({ dates: false }), timesheetLog(), 'register.xlsx');
    expect(nov.outsideMonth).toBe(9);
    expect(nov.rows.find((r) => r.rawName === 'Dev Shah')).toMatchObject({ timesheetHours: 5, hours: { 'Client Two': 5 } });
    expect(nov.columns).toEqual(['Client Two']);
  });

  it('counts Draft entries and includes their hours', async () => {
    const out = await pair();
    expect(out.draft).toEqual({ entries: 2, hours: 3.25 });
  });

  it('falls back to the Project Name, then to "No client", and orders the columns by hours', async () => {
    const out = await pair();
    expect(out.rows[1].hours).toEqual({ 'Internal Project': 6, 'No client': 1 });
    expect(out.columns).toEqual(['Client One', 'Client Two', 'Internal Project', 'No client']);
  });

  it('joins by id ignoring leading zeros and case, and by name when the id differs', async () => {
    const out = await pair();
    expect(out.rows[0]).toMatchObject({ rawCode: '000003', gross: 80000, timesheetHours: 13.75 });
    expect(out.rows[1]).toMatchObject({ rawCode: '000012', rawName: 'Ravi Kumar', gross: 55000, timesheetHours: 7 });
    expect(out.rows[4]).toMatchObject({ rawCode: 'CON007', kind: 'consultant', timesheetHours: 5 });
    expect(codeKey(' 000003 ')).toBe(codeKey('3'));
    expect(codeKey('CON007')).toBe(codeKey('con007'));
    expect(codeKey('000')).toBe('0');
    expect(nameKey('RAVI  KUMAR.')).toBe(nameKey('Ravi Kumar'));
  });

  it('keeps people who are in only one of the two files', async () => {
    const out = await pair();
    expect(out.rows[3]).toEqual({ sourceRow: 4, rawCode: '000031', rawName: 'Pay Only', gross: 40000, timesheetHours: null, hours: {}, kind: 'fte' });
    expect(out.rows[7]).toEqual({ sourceRow: 8, rawCode: '000555', rawName: 'New Joiner', gross: null, timesheetHours: 6, hours: { 'Client Two': 3, 'Client One': 3 }, kind: 'fte' });
  });

  it('reads the two files in either order', async () => {
    const forward = await pair();
    const backward = await parseEntomoPair([
      { name: LOG_NAME, bytes: await timesheetLog() },
      { name: PAY_NAME, bytes: await payRegister() },
    ]);
    expect(backward).toEqual(forward);
  });

  it('throws a coded error for each thing that can be wrong', async () => {
    const junk = { name: 'notes.txt', bytes: new TextEncoder().encode('not a workbook at all') };
    const other = { name: 'other.xlsx', bytes: await workbook([{ name: 'Sheet1', rows: [['a', 'b']] }]) };
    const pay = { name: PAY_NAME, bytes: await payRegister() };
    const log = { name: LOG_NAME, bytes: await timesheetLog() };
    expect(await codeOf(parseEntomoPair([pay, junk]))).toBe('not_xlsx');
    expect(await codeOf(parseEntomoPair([other, other]))).toBe('no_timesheet');
    expect(await codeOf(parseEntomoPair([pay, other]))).toBe('need_timesheet_file');
    expect(await codeOf(parseEntomoPair([pay]))).toBe('need_timesheet_file');
    expect(await codeOf(parseEntomoPair([other, log]))).toBe('need_pay_register');

    const emptyPay = { name: 'register.xlsx', bytes: await workbook([{ name: 'Employees', rows: [EMP_HEAD] }]) };
    const emptyLog = { name: LOG_NAME, bytes: await timesheetLog([LOG_HEAD, ['Asha Rao']]) };
    expect(await codeOf(parseEntomoPair([emptyPay, emptyLog]))).toBe('month_required');
    expect(await codeOf(parseEntomoPair([emptyPay, log], { month: '2026-12' }))).toBe('no_hours_in_month');
    // People in the pay register are enough: the month then simply has no hours yet.
    const undated = { name: 'register.xlsx', bytes: await payRegister({ dates: false }) };
    const quiet = await parseEntomoPair([undated, log], { month: '2026-12' });
    expect(quiet.rows.every((r) => r.timesheetHours === null)).toBe(true);
    expect(quiet.columns).toEqual([]);
  });
});
