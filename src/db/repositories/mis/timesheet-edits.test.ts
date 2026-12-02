import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

vi.mock('server-only', () => ({}));
vi.mock('@/db/client', async () => (await import('./test-db')).dbModule);
vi.mock('@/storage/s3', () => ({ putObject: vi.fn() }));

const repo = await import('./index');
const { calls, resetDb, state, ops } = await import('./test-db');

const BOOK = '11111111-1111-4111-8111-111111111111';
const UPLOAD = '66666666-6666-4666-8666-666666666666';
const ROW = '77777777-7777-4777-8777-777777777777';
const ctx = (role: AuthContext['role']): AuthContext => ({ userId: `user-${role}`, email: 'x', name: 'X', role });
const book = (managerUserId: string) => ({
  id: BOOK,
  orgName: 'Acme',
  managerUserId,
  engagementId: null,
  currency: 'INR',
  firstMonth: null,
  settings: {},
  createdBy: null,
  createdAt: new Date(),
  updatedAt: new Date(),
});
const row = {
  id: ROW,
  uploadId: UPLOAD,
  sourceRow: 2,
  employeeId: null,
  rawCode: 'E01',
  rawName: 'Asha Example',
  gross: '900.00',
  timesheetHours: '8.00',
  staffKind: null,
  editedAt: null,
  editedBy: null,
};
const upload = (status = 'applied') => ({
  id: UPLOAD,
  bookId: BOOK,
  monthId: 'm-apr',
  kind: 'timesheet',
  status,
  stats: { rows: 2, gross: 1300, hours: 13, columns: 1, files: ['pay.xlsx', 'log.xlsx'] },
});
/** The row, its upload and the book, as the three reads before the transaction return them. */
const found = (status = 'applied', manager = 'user-manager') => [[row], [upload(status)], [book(manager)]];

beforeEach(() => resetDb());

describe('updateTimesheetRow', () => {
  it('replaces the client hours, sets the total to their sum and marks the row and the upload as edited', async () => {
    // After the three reads: the row update, the delete, the insert, then the upload's totals.
    state.results = [...found(), [], [], [], [{ edited: 1, gross: '1300.00', hours: '12.25' }]];
    await repo.updateTimesheetRow(ctx('manager'), ROW, { hours: { ' Client A ': 4.5, 'Client B': 2.755, 'Client C': 0 } });
    expect(ops()).toEqual(['select', 'select', 'select', 'update', 'delete', 'insert', 'select', 'update', 'update']);
    const set = calls[3].set as { timesheetHours: string; editedAt: Date; editedBy: string; gross?: string };
    expect(set).toMatchObject({ timesheetHours: '7.26', editedBy: 'user-manager' });
    expect(set.editedAt).toBeInstanceOf(Date);
    expect(set.gross).toBeUndefined();
    expect(calls[5].values).toEqual([
      { rowId: ROW, columnName: 'Client A', hours: '4.5' },
      { rowId: ROW, columnName: 'Client B', hours: '2.76' },
    ]);
    // The upload keeps its other stats and gains the count of edited rows and the new totals.
    expect(calls[7].set).toEqual({ stats: { rows: 2, columns: 1, files: ['pay.xlsx', 'log.xlsx'], edited: 1, gross: 1300, hours: 12.25 } });
    expect((calls[8].set as { updatedAt: Date }).updatedAt).toBeInstanceOf(Date);
  });

  it('changes gross pay and kind without touching the client hours, and keeps a total that is given', async () => {
    state.results = [...found('staged'), [], [{ edited: 2, gross: '1500', hours: '13' }]];
    await repo.updateTimesheetRow(ctx('manager'), ROW, { gross: 1100.456, kind: 'consultant' });
    expect(ops()).toEqual(['select', 'select', 'select', 'update', 'select', 'update', 'update']);
    expect(calls[3].set).toMatchObject({ gross: '1100.46', staffKind: 'consultant' });
    expect((calls[3].set as Record<string, unknown>).timesheetHours).toBeUndefined();
    expect((calls[5].set as { stats: { edited: number } }).stats.edited).toBe(2);

    resetDb([...found(), [], [], [], [{ edited: 1, gross: null, hours: '9' }]]);
    await repo.updateTimesheetRow(ctx('manager'), ROW, { gross: null, timesheetHours: 9, hours: { 'Client A': 6 } });
    expect(calls[3].set).toMatchObject({ gross: null, timesheetHours: '9' });
  });

  it('clearing every client hour deletes them and sets the total to zero', async () => {
    state.results = [...found(), [], [], [{ edited: 1, gross: '900', hours: '0' }]];
    await repo.updateTimesheetRow(ctx('manager'), ROW, { hours: {} });
    expect(ops()).toEqual(['select', 'select', 'select', 'update', 'delete', 'select', 'update', 'update']);
    expect(calls[3].set).toMatchObject({ timesheetHours: '0' });
  });

  it('refuses bad values before anything is written', async () => {
    const bad: Array<[Parameters<typeof repo.updateTimesheetRow>[2], string]> = [
      [{ gross: -1 }, 'bad_gross'],
      [{ gross: Number.NaN }, 'bad_gross'],
      [{ timesheetHours: -2 }, 'bad_hours'],
      [{ hours: { 'Client A': -1 } }, 'bad_hours'],
      [{ hours: { 'Client A': Number.POSITIVE_INFINITY } }, 'bad_hours'],
      [{ hours: { '  ': 3 } }, 'bad_column'],
      [{ hours: { 'Client A': 1, ' Client A': 2 } }, 'bad_column'],
      [{ hours: Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`Client ${i}`, 1])) }, 'too_many_columns'],
      [{ kind: 'intern' as never }, 'bad_kind'],
      [{}, 'nothing_to_change'],
    ];
    for (const [patch, code] of bad) {
      resetDb(found());
      await expect(repo.updateTimesheetRow(ctx('manager'), ROW, patch)).rejects.toMatchObject({ status: 400, code });
      expect(ops()).toEqual(['select', 'select', 'select']);
    }
  });

  it("a row in another manager's book, an unknown row and a bad id read as not found", async () => {
    state.results = [[row], [upload()], [book('someone-else')], [], []];
    await expect(repo.updateTimesheetRow(ctx('manager'), ROW, { gross: 1 })).rejects.toMatchObject({ status: 404 });
    expect(calls.some((c) => c.op !== 'select')).toBe(false);
    resetDb([[]]);
    await expect(repo.updateTimesheetRow(ctx('manager'), ROW, { gross: 1 })).rejects.toMatchObject({ status: 404 });
    resetDb();
    await expect(repo.updateTimesheetRow(ctx('manager'), 'not-an-id', { gross: 1 })).rejects.toMatchObject({ status: 404 });
    expect(calls).toHaveLength(0);
    resetDb();
    await expect(repo.updateTimesheetRow(ctx('client'), ROW, { gross: 1 })).rejects.toMatchObject({ status: 404 });
  });

  it('a row of a discarded upload cannot be edited', async () => {
    state.results = found('discarded');
    await expect(repo.updateTimesheetRow(ctx('manager'), ROW, { gross: 1 })).rejects.toMatchObject({ status: 400, code: 'discarded' });
    expect(calls.some((c) => c.op !== 'select')).toBe(false);
  });
});
