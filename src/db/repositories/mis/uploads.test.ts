import ExcelJS from 'exceljs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/sharepoint/mirror-upload', () => ({ mirrorUploadToSharepoint: vi.fn(async () => undefined), mirrorMisFilesToSharepoint: vi.fn(async () => undefined) }));
vi.mock('@/db/client', async () => (await import('./test-db')).dbModule);
const putObject = vi.fn(async () => undefined);
vi.mock('@/storage/s3', () => ({ putObject: (...a: unknown[]) => putObject(...(a as [])) }));

const pair = { parseEntomoPair: vi.fn(), detectEntomoFile: vi.fn() };
vi.mock('@/lib/mis/timesheet/entomo-pair', () => ({
  parseEntomoPair: (...a: unknown[]) => pair.parseEntomoPair(...a),
  detectEntomoFile: (...a: unknown[]) => pair.detectEntomoFile(...a),
}));

const repo = await import('./index');
const { calls, resetDb, state, ops } = await import('./test-db');

const BOOK = '11111111-1111-4111-8111-111111111111';
const UPLOAD = '66666666-6666-4666-8666-666666666666';
const ctx = (role: AuthContext['role']): AuthContext => ({ userId: `user-${role}`, email: 'x', name: 'X', role });
const book = (managerUserId: string) => ({ id: BOOK, orgName: 'Acme', managerUserId, engagementId: null, currency: 'INR', firstMonth: null, settings: {}, createdBy: null, createdAt: new Date(), updatedAt: new Date() });
const month = { id: 'm-apr', bookId: BOOK, month: '2026-04-01' };

async function tbFile() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Trial Balance');
  for (const r of [
    ['Acme Services Private Limited'],
    ['Trial Balance'],
    ['1-Apr-26 to 30-Apr-26'],
    ['Particulars', '1-Apr-26 to 30-Apr-26'],
    [null, 'Opening', 'Transactions', null, 'Closing'],
    [null, 'Balance', 'Debit', 'Credit', 'Balance'],
    ['Fee Income', null, null, 1000, 1000],
    ['Salaries', null, 1000, null, 1000],
    ['Grand Total', null, 1000, 1000, null],
  ]) {
    ws.addRow(r);
  }
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

async function timesheetFile() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("APR'26");
  ws.addRow(['Employees Name ', 'Gross Earnings ', 'Timesheet Hours ', 'Client A', 'Client B']);
  ws.addRow(['Known Person', 1000, 10, 6, 4]);
  ws.addRow(['New Person', 500, 10, 10, null]);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

beforeEach(() => {
  resetDb();
  putObject.mockClear();
  pair.parseEntomoPair.mockReset();
  pair.detectEntomoFile.mockReset();
});

describe('stageTbUpload', () => {
  it('stages the file for the month it covers, stores the ledgers and lists unmapped ones', async () => {
    const bytes = await tbFile();
    state.results = [[book('user-manager')], [month], [{ id: UPLOAD, storageKey: `mis/${BOOK}/2026-04/${UPLOAD}.xlsx` }], [], [{ key: 'fee income', headId: 'h1' }]];
    const out = await repo.stageTbUpload(ctx('manager'), BOOK, { fileName: 'tb.xlsx', bytes });
    expect(out.month).toBe('2026-04');
    expect(out.unmappedLedgers).toEqual(['Salaries']);
    const uploadInsert = calls.find((c) => c.op === 'insert')!.values as { kind: string; status?: string; storageKey: string; stats: { rows: number; debit: number } };
    expect(uploadInsert).toMatchObject({ kind: 'tb', stats: { rows: 2, debit: 1000, credit: 1000 } });
    expect(uploadInsert.storageKey).toMatch(new RegExp(`^mis/${BOOK}/2026-04/.+\\.xlsx$`));
    expect(putObject).toHaveBeenCalledTimes(1);
    const lines = calls.filter((c) => c.op === 'insert')[1].values as Array<{ ledger: string; monthAmount: string }>;
    expect(lines.map((l) => [l.ledger, l.monthAmount])).toEqual([
      ['Fee Income', '-1000'],
      ['Salaries', '1000'],
    ]);
  });

  it('refuses a file that is not a trial balance, and an empty or oversized file', async () => {
    state.results = [[book('user-manager')]];
    await expect(repo.stageTbUpload(ctx('manager'), BOOK, { fileName: 'x.xlsx', bytes: new TextEncoder().encode('hello') })).rejects.toMatchObject({ status: 400, code: 'not_xlsx' });
    state.results = [[book('user-manager')]];
    await expect(repo.stageTbUpload(ctx('manager'), BOOK, { fileName: 'x.xlsx', bytes: new Uint8Array() })).rejects.toMatchObject({ code: 'file_required' });
    state.results = [[book('user-manager')]];
    await expect(repo.stageTbUpload(ctx('manager'), BOOK, { fileName: 'x.xlsx', bytes: new Uint8Array(10 * 1024 * 1024 + 1) })).rejects.toMatchObject({ code: 'too_large' });
    expect(putObject).not.toHaveBeenCalled();
  });

  it("another manager cannot upload to someone else's book", async () => {
    state.results = [[book('someone-else')], []];
    await expect(repo.stageTbUpload(ctx('manager'), BOOK, { fileName: 'tb.xlsx', bytes: await tbFile() })).rejects.toMatchObject({ status: 404 });
    expect(putObject).not.toHaveBeenCalled();
  });
});

describe('stageTimesheetUpload', () => {
  it('stores rows and hours, matches known people and lists new people and columns', async () => {
    const master = [{ id: 'e1', bookId: BOOK, employeeCode: '001', name: 'Known Person', department: 'HR', category: 'TA', serviceLineId: null, subLine: null, active: true }];
    state.results = [
      [book('user-manager')],
      [month],
      master,
      [],
      [{ id: 'c1', columnKey: 'client a', columnName: 'Client A', kind: 'customer', customerName: null }],
      [{ id: UPLOAD, storageKey: 'k' }],
      [
        { id: 'r1', sourceRow: 2 },
        { id: 'r2', sourceRow: 3 },
      ],
      [],
    ];
    const out = await repo.stageTimesheetUpload(ctx('manager'), BOOK, { fileName: 'ts.xlsx', bytes: await timesheetFile() });
    expect(out.month).toBe('2026-04');
    expect(out.newEmployees!.map((e) => e.rawName)).toEqual(['New Person']);
    expect(out.newColumns).toEqual(['Client B']);
    const inserts = calls.filter((c) => c.op === 'insert');
    expect(inserts[0].values).toMatchObject({ stats: { source: 'upload' } });
    expect((inserts[1].values as Array<{ employeeId: string | null }>).map((r) => r.employeeId)).toEqual(['e1', null]);
    expect(inserts[2].values).toEqual([
      { rowId: 'r1', columnName: 'Client A', hours: '6' },
      { rowId: 'r1', columnName: 'Client B', hours: '4' },
      { rowId: 'r2', columnName: 'Client A', hours: '10' },
    ]);
  });
});

describe('stageTimesheetUpload with the pay register and the day-by-day timesheet', () => {
  const notTimesheet = async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Sheet1').addRow(['Something', 'Else']);
    return new Uint8Array(await wb.xlsx.writeBuffer());
  };

  it('reads two files as one month and stores each kind, both files and the draft hours', async () => {
    const pay = new Uint8Array([1, 2, 3]);
    const log = new Uint8Array([4, 5]);
    pair.parseEntomoPair.mockResolvedValue({
      sheetName: 'Timesheet',
      month: '2026-04',
      sheets: [],
      columns: ['Client A'],
      rows: [
        { sourceRow: 1, rawCode: 'E01', rawName: 'Asha Example', gross: 900, timesheetHours: 8, hours: { 'Client A': 8 }, kind: 'fte' },
        { sourceRow: 2, rawCode: 'C07', rawName: 'Ravi Sample', gross: 400, timesheetHours: 5, hours: { 'Client A': 5 }, kind: 'consultant' },
      ],
      files: { payRegister: 'pay.xlsx', timesheet: 'log.xlsx' },
      draft: { entries: 3, hours: 4.5 },
      outsideMonth: 0,
    });
    state.results = [
      [book('user-manager')],
      [month],
      [],
      [],
      [],
      [{ id: UPLOAD, storageKey: `mis/${BOOK}/2026-04/${UPLOAD}.xlsx` }],
      [
        { id: 'r1', sourceRow: 1 },
        { id: 'r2', sourceRow: 2 },
      ],
      [],
    ];
    const out = await repo.stageTimesheetUpload(ctx('manager'), BOOK, {
      files: [
        { fileName: 'pay.xlsx', bytes: pay },
        { fileName: 'log.xlsx', bytes: log },
      ],
      month: '2026-04',
    });
    expect(out.month).toBe('2026-04');
    expect(pair.parseEntomoPair).toHaveBeenCalledWith(
      [
        { name: 'pay.xlsx', bytes: pay },
        { name: 'log.xlsx', bytes: log },
      ],
      {},
    );
    const inserts = calls.filter((c) => c.op === 'insert');
    const upload = inserts[0].values as { id: string; fileName: string; storageKey: string; stats: Record<string, unknown> };
    expect(upload.fileName).toBe('pay.xlsx');
    expect(upload.stats).toMatchObject({ rows: 2, gross: 1300, hours: 13, files: ['pay.xlsx', 'log.xlsx'], draft: { entries: 3, hours: 4.5 } });
    expect((inserts[1].values as Array<{ staffKind: string | null }>).map((r) => r.staffKind)).toEqual(['fte', 'consultant']);
    // Both files are kept: the first under the upload's key, the second beside it.
    expect(putObject).toHaveBeenCalledTimes(2);
    expect(putObject).toHaveBeenNthCalledWith(1, `mis/${BOOK}/2026-04/${UPLOAD}.xlsx`, pay, expect.any(String));
    expect(putObject).toHaveBeenNthCalledWith(2, `mis/${BOOK}/2026-04/${upload.id}-2.xlsx`, log, expect.any(String));
    expect(upload.storageKey).toBe(`mis/${BOOK}/2026-04/${upload.id}.xlsx`);
  });

  it('files the two-file month under the month the files are for, not the month on screen', async () => {
    const two = [
      { fileName: 'pay.xlsx', bytes: new Uint8Array([1]) },
      { fileName: 'log.xlsx', bytes: new Uint8Array([2]) },
    ];
    const read = { sheetName: 'Timesheet', month: '2026-04', sheets: [], columns: [], rows: [], files: { payRegister: 'pay.xlsx', timesheet: 'log.xlsx' }, draft: { entries: 0, hours: 0 }, outsideMonth: 0 };
    pair.parseEntomoPair.mockResolvedValue(read);
    state.results = [[book('user-manager')], [month], [], [], [], [{ id: UPLOAD, storageKey: 'k' }]];
    const out = await repo.stageTimesheetUpload(ctx('manager'), BOOK, { files: two, month: '2026-05' });
    // The person was looking at May; the files are April's, so April is where they are staged.
    expect(out.month).toBe('2026-04');
    expect(pair.parseEntomoPair).toHaveBeenCalledTimes(1);
    expect(pair.parseEntomoPair.mock.calls[0][1]).toEqual({});
    expect((calls.filter((c) => c.op === 'insert')[0].values as { storageKey: string }).storageKey).toContain(`mis/${BOOK}/2026-04/`);

    // Files that name no month are read for the month on screen.
    const { TimesheetImportError } = await import('@/lib/mis/timesheet/parse-entomo');
    pair.parseEntomoPair.mockReset();
    pair.parseEntomoPair.mockRejectedValueOnce(new TimesheetImportError('month_required')).mockResolvedValueOnce({ ...read, month: '2026-05' });
    state.results = [[book('user-manager')], [{ ...month, id: 'm-may', month: '2026-05-01' }], [], [], [], [{ id: UPLOAD, storageKey: 'k' }]];
    const may = await repo.stageTimesheetUpload(ctx('manager'), BOOK, { files: two, month: '2026-05' });
    expect(may.month).toBe('2026-05');
    expect(pair.parseEntomoPair.mock.calls.map((c) => c[1])).toEqual([{}, { month: '2026-05' }]);
  });

  it('a single allocation file stores no kind, file list or draft hours', async () => {
    state.results = [[book('user-manager')], [month], [], [], [], [{ id: UPLOAD, storageKey: 'k' }], [{ id: 'r1', sourceRow: 2 }, { id: 'r2', sourceRow: 3 }], []];
    await repo.stageTimesheetUpload(ctx('manager'), BOOK, { fileName: 'ts.xlsx', bytes: await timesheetFile() });
    const inserts = calls.filter((c) => c.op === 'insert');
    const stats = (inserts[0].values as { stats: Record<string, unknown> }).stats;
    expect(stats.files).toBeUndefined();
    expect(stats.draft).toBeUndefined();
    expect((inserts[1].values as Array<{ staffKind: string | null }>).map((r) => r.staffKind)).toEqual([null, null]);
    expect(pair.detectEntomoFile).not.toHaveBeenCalled();
    expect(putObject).toHaveBeenCalledTimes(1);
  });

  it('a pay register on its own asks for the timesheet, and a timesheet on its own for the pay register', async () => {
    const bytes = await notTimesheet();
    for (const [kind, code] of [
      ['pay_register', 'need_timesheet_file'],
      ['timesheet_log', 'need_pay_register'],
      [null, 'no_timesheet'],
      ['allocation', 'no_timesheet'],
    ] as const) {
      state.results = [[book('user-manager')]];
      pair.detectEntomoFile.mockResolvedValue(kind);
      await expect(repo.stageTimesheetUpload(ctx('manager'), BOOK, { fileName: 'one.xlsx', bytes })).rejects.toMatchObject({ status: 400, code });
    }
    expect(putObject).not.toHaveBeenCalled();
    expect(calls.some((c) => c.op === 'insert')).toBe(false);
  });

  it("passes the pair reader's refusals through as 400, and refuses more than twelve files or an oversized second one", async () => {
    const { TimesheetImportError } = await import('@/lib/mis/timesheet/parse-entomo');
    const two = [
      { fileName: 'a.xlsx', bytes: new Uint8Array([1]) },
      { fileName: 'b.xlsx', bytes: new Uint8Array([2]) },
    ];
    for (const code of ['no_hours_in_month', 'month_required', 'need_pay_register', 'need_timesheet_file'] as const) {
      state.results = [[book('user-manager')]];
      pair.parseEntomoPair.mockRejectedValue(new TimesheetImportError(code));
      await expect(repo.stageTimesheetUpload(ctx('manager'), BOOK, { files: two })).rejects.toMatchObject({ status: 400, code });
    }
    state.results = [[book('user-manager')]];
    await expect(repo.stageTimesheetUpload(ctx('manager'), BOOK, { files: Array.from({ length: 81 }, () => two[0]) })).rejects.toMatchObject({ status: 400, code: 'zip_too_many_files' });
    state.results = [[book('user-manager')]];
    await expect(repo.stageTimesheetUpload(ctx('manager'), BOOK, { files: [two[0], { fileName: 'big.xlsx', bytes: new Uint8Array(10 * 1024 * 1024 + 1) }] })).rejects.toMatchObject({ code: 'too_large' });
    state.results = [[book('user-manager')]];
    await expect(repo.stageTimesheetUpload(ctx('manager'), BOOK, {})).rejects.toMatchObject({ code: 'file_required' });
    expect(putObject).not.toHaveBeenCalled();
  });
});

describe('stageSalesUpload', () => {
  it('stages a Zoho CSV for the month on screen with revenue per client in its stats', async () => {
    const csv = new TextEncoder().encode('Customer Name,Invoice Count,Sales,Sales With Tax\nAcme Retail,2,1500.5,1770.59\nGlobex,1,700,826\n');
    state.results = [[book('user-manager')], [month], [{ id: UPLOAD, storageKey: `mis/${BOOK}/2026-04/${UPLOAD}.csv` }]];
    const out = await repo.stageSalesUpload(ctx('manager'), BOOK, { fileName: 'sales.csv', bytes: csv, month: '2026-04' });
    expect(out.month).toBe('2026-04');
    const insert = calls.find((c) => c.op === 'insert')!.values as { kind: string; storageKey: string; stats: Record<string, unknown> };
    expect(insert.kind).toBe('sales');
    expect(insert.storageKey).toMatch(/\.csv$/);
    expect(insert.stats).toMatchObject({ revenueSource: 'zoho', total: 2200.5, parties: [{ name: 'Acme Retail', revenue: 1500.5 }, { name: 'Globex', revenue: 700 }] });
    expect(putObject).toHaveBeenCalledWith(expect.stringMatching(/\.csv$/), csv, 'text/csv');
  });

  it('refuses a file that is not a sales file', async () => {
    state.results = [[book('user-manager')]];
    await expect(repo.stageSalesUpload(ctx('manager'), BOOK, { fileName: 'x.csv', bytes: new TextEncoder().encode('a,b\n1,2\n'), month: '2026-04' })).rejects.toMatchObject({ status: 400, code: 'not_sales_file' });
    expect(putObject).not.toHaveBeenCalled();
  });
});

/** A Zoho Books Profit and Loss run for one cost centre (sample names and figures). */
async function costCentrePl(centre: string, income: number, cost: number) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Profit and Loss');
  ws.addRow([`Demo Firm Private Limited\nProfit and Loss\nBasis: Accrual\nFrom 01/10/2026 To 31/10/2026\n\nCost Centre: ${centre}`]);
  ws.addRow(['Account ', 'Account Code ', 'Total ']);
  ws.addRow(['Operating Income', '', '']);
  if (income) ws.addRow(['          Management Fee', '', income]);
  ws.addRow(['Total for Operating Income', '', 0]);
  ws.addRow(['Operating Expense', '', '']);
  ws.addRow(['          Salaries', 'T0036', cost]);
  ws.addRow(['Total for Operating Expense', '', 0]);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

describe('stageMonthFiles with Zoho cost-centre Profit and Loss files', () => {
  it('stages a zip of them as ONE client revenue upload for the month the files say, kept as one zip', async () => {
    const oct = { id: 'm-oct', bookId: BOOK, month: '2026-10-01' };
    state.results = [[book('user-manager')], [book('user-manager')], [oct], [{ id: UPLOAD, storageKey: 'k' }]];
    const files = [
      { fileName: 'Profit and Loss - Client One - Oct 2026.xlsx', bytes: await costCentrePl('Client One', 100000.5, 20000) },
      { fileName: 'Profit and Loss - Client Two - Oct 2026.xlsx', bytes: await costCentrePl('Client Two', 250000, 50000) },
      { fileName: 'Profit and Loss - Firm General - Oct 2026.xlsx', bytes: await costCentrePl('Firm General', 0, 90000) },
    ];
    // The month on screen is November; the files are October's.
    const out = await repo.stageMonthFiles(ctx('manager'), BOOK, { files, month: '2026-11' });
    expect(out.staged).toHaveLength(1);
    expect(out.staged[0].month).toBe('2026-10');
    const insert = calls.find((c) => c.op === 'insert')!.values as { kind: string; fileName: string; storageKey: string; stats: Record<string, unknown> };
    expect(insert).toMatchObject({ kind: 'sales', fileName: 'Zoho Books P&L by cost centre (3 files)' });
    expect(insert.storageKey).toMatch(/\.zip$/);
    expect(insert.stats).toMatchObject({
      revenueSource: 'zoho',
      total: 350000.5,
      parties: [
        { name: 'Client Two', revenue: 250000 },
        { name: 'Client One', revenue: 100000.5 },
      ],
      partyCosts: [
        { name: 'Client One', cost: 20000 },
        { name: 'Client Two', cost: 50000 },
        { name: 'Firm General', cost: 90000 },
      ],
      warnings: ['No income in 1 cost centre (costs only): Firm General.'],
    });
    expect(putObject).toHaveBeenCalledTimes(1);
  });
});

describe('apply and discard', () => {
  const staged = { id: UPLOAD, bookId: BOOK, monthId: 'm-apr', kind: 'tb', status: 'staged' };

  it('apply retires the month’s previous file of that kind and applies this one', async () => {
    state.results = [[staged], [book('user-manager')], [], [{ ...staged, status: 'applied' }], []];
    const row = await repo.applyUpload(ctx('manager'), UPLOAD);
    expect(row.status).toBe('applied');
    expect(ops()).toEqual(['select', 'select', 'update', 'update', 'update']);
    expect(calls[2].set).toEqual({ status: 'discarded' });
    expect(calls[3].set).toMatchObject({ status: 'applied' });
  });

  it('a discarded upload cannot be applied', async () => {
    state.results = [[{ ...staged, status: 'discarded' }], [book('user-manager')]];
    await expect(repo.applyUpload(ctx('manager'), UPLOAD)).rejects.toMatchObject({ code: 'discarded' });
  });

  it("an upload in someone else's book reads as not found", async () => {
    state.results = [[staged], [book('someone-else')], []];
    await expect(repo.discardUpload(ctx('manager'), UPLOAD)).rejects.toMatchObject({ status: 404 });
    expect(calls.some((c) => c.op === 'update')).toBe(false);
  });
});
