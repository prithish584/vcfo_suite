import ExcelJS from 'exceljs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

vi.mock('server-only', () => ({}));
vi.mock('@/db/client', async () => (await import('./test-db')).dbModule);
const putObject = vi.fn(async () => undefined);
vi.mock('@/storage/s3', () => ({ putObject: (...a: unknown[]) => putObject(...(a as [])) }));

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
