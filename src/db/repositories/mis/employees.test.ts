import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

vi.mock('server-only', () => ({}));
vi.mock('@/db/client', async () => (await import('./test-db')).dbModule);

const repo = await import('./index');
const { calls, resetDb, state } = await import('./test-db');

const BOOK = '11111111-1111-4111-8111-111111111111';
const EMP = '77777777-7777-4777-8777-777777777777';
const LINE_TA = '44444444-4444-4444-8444-444444444444';
const LINE_BSS = '88888888-8888-4888-8888-888888888888';
const ctx = (role: AuthContext['role']): AuthContext => ({ userId: `user-${role}`, email: 'x', name: 'X', role });
const book = (managerUserId: string) => ({ id: BOOK, orgName: 'Acme', managerUserId, engagementId: null, currency: 'INR', firstMonth: null, settings: {}, createdBy: null, createdAt: new Date(), updatedAt: new Date() });
const lines = [
  { id: LINE_TA, bookId: BOOK, code: 'TA', name: 'TA', kind: 'line', sort: 0, active: true },
  { id: LINE_BSS, bookId: BOOK, code: 'BSS', name: 'BSS', kind: 'line', sort: 1, active: true },
];
const employee = (over: object = {}) => ({ id: EMP, bookId: BOOK, employeeCode: '001', name: 'Asha Rao', department: 'HR', category: 'TA', serviceLineId: LINE_TA, subLine: null, active: true, leftMonth: null, ...over });
const inserts = () => calls.filter((c) => c.op === 'insert');

beforeEach(() => resetDb());

describe('createEmployee (the new-employee card)', () => {
  it('an editor sets a person up once, with the first period and the name seen in the upload', async () => {
    state.results = [[book('someone-else')], [], [{ userId: 'user-intern' }], lines, [], [employee({ name: 'Asha Rao', employeeCode: '068' })], [], [], []];
    await repo.createEmployee(ctx('intern'), BOOK, { code: '068', name: 'Asha  Rao', department: 'HR', serviceLineId: LINE_TA, fromMonth: '2026-04', seenAs: 'A. Rao' });
    const [emp, period, alias] = inserts();
    expect(emp.values).toMatchObject({ bookId: BOOK, employeeCode: '068', name: 'Asha Rao', serviceLineId: LINE_TA });
    expect(period.values).toMatchObject({ employeeId: EMP, fromMonth: '2026-04-01', serviceLineId: LINE_TA, createdBy: 'user-intern' });
    expect(alias.values).toEqual({ bookId: BOOK, aliasKey: 'a rao', employeeId: EMP });
  });

  it("refuses another book's service line and a code already used (leading zeros ignored)", async () => {
    state.results = [[book('user-manager')], lines];
    await expect(repo.createEmployee(ctx('manager'), BOOK, { name: 'X', serviceLineId: 'other', fromMonth: '2026-04' })).rejects.toMatchObject({ code: 'unknown_service_line' });
    state.results = [[book('user-manager')], [{ id: EMP, code: '000068' }]];
    await expect(repo.createEmployee(ctx('manager'), BOOK, { code: '68', name: 'X', fromMonth: '2026-04' })).rejects.toMatchObject({ code: 'code_taken' });
  });
});

describe('updateEmployee', () => {
  it('a line move needs a from-month and writes a period row', async () => {
    state.results = [[employee()], [book('user-manager')], lines];
    await expect(repo.updateEmployee(ctx('manager'), EMP, { serviceLineId: LINE_BSS })).rejects.toMatchObject({ code: 'from_month_required' });
    state.results = [[employee()], [book('user-manager')], lines, [employee({ serviceLineId: LINE_BSS })], []];
    await repo.updateEmployee(ctx('manager'), EMP, { serviceLineId: LINE_BSS, fromMonth: '2026-06' });
    expect(inserts()[0].values).toMatchObject({ employeeId: EMP, fromMonth: '2026-06-01', serviceLineId: LINE_BSS });
  });

  it('a rename writes no period row', async () => {
    state.results = [[employee()], [book('user-manager')], [employee({ name: 'Asha R' })]];
    await repo.updateEmployee(ctx('manager'), EMP, { name: 'Asha R' });
    expect(inserts()).toHaveLength(0);
  });

  it("someone else's employee reads as not found", async () => {
    state.results = [[employee()], [book('someone-else')], []];
    await expect(repo.updateEmployee(ctx('manager'), EMP, { name: 'X' })).rejects.toMatchObject({ status: 404 });
  });
});

describe('aliases', () => {
  it("an alias already on another person is refused", async () => {
    state.results = [[employee()], [book('user-manager')], [{ employeeId: 'someone-else' }]];
    await expect(repo.addAlias(ctx('manager'), EMP, 'Asha')).rejects.toMatchObject({ status: 409, code: 'alias_taken' });
  });
});

describe('importAllocSheet', () => {
  it('maps categories to lines by code, keeps sub-lines, and lists categories with no line', async () => {
    state.results = [[book('user-manager')], lines, [employee()], [], [{ id: 'new1' }], [], [{ id: 'new2' }], []];
    const out = await repo.importAllocSheet(
      ctx('manager'),
      BOOK,
      [
        { code: '1', name: 'Asha Rao', department: 'HR', category: 'TA', sourceRow: 2 },
        { code: '002', name: 'Ravi Kumar', department: 'Operations', category: 'BSS -  HR Ops', sourceRow: 3 },
        { code: '003', name: 'Meena Iyer', department: 'Sales', category: 'Client management', sourceRow: 4 },
      ],
      '2026-04',
    );
    expect(out).toEqual({ created: 2, updated: 1, left: 0, leftNames: [], rejoined: 0, unassignedCategories: ['Client management'] });
    const created = inserts().filter((c) => (c.values as { name?: string }).name);
    expect(created.map((c) => c.values)).toEqual([
      expect.objectContaining({ name: 'Ravi Kumar', serviceLineId: LINE_BSS, subLine: 'HR Ops' }),
      expect.objectContaining({ name: 'Meena Iyer', serviceLineId: null, category: 'Client management' }),
    ]);
  });

  it('marks as left everyone active who is not in the sheet, from the import month', async () => {
    const gone = employee({ id: 'gone1', employeeCode: '009', name: 'Old Timer' });
    state.results = [[book('user-manager')], lines, [employee(), gone], [], []];
    const out = await repo.importAllocSheet(ctx('manager'), BOOK, [{ code: '001', name: 'Asha Rao', department: 'HR', category: 'TA', sourceRow: 2 }], '2026-06');
    expect(out).toMatchObject({ created: 0, updated: 1, left: 1, leftNames: ['Old Timer'], rejoined: 0 });
    const leftUpdate = calls.filter((c) => c.op === 'update').at(-1)!;
    expect(leftUpdate.set).toMatchObject({ active: false, leftMonth: '2026-06-01' });
  });

  it('brings back someone marked as left who is in the sheet again, and records a line move from the import month', async () => {
    state.results = [[book('user-manager')], lines, [employee({ active: false, leftMonth: '2026-03-01' })], [], [], []];
    const out = await repo.importAllocSheet(ctx('manager'), BOOK, [{ code: '001', name: 'Asha Rao', department: 'HR', category: 'BSS - HR Ops', sourceRow: 2 }], '2026-06');
    expect(out).toMatchObject({ updated: 1, rejoined: 1, left: 0 });
    expect(calls.find((c) => c.op === 'update')!.set).toMatchObject({ active: true, leftMonth: null, serviceLineId: LINE_BSS, subLine: 'HR Ops' });
    expect(inserts()[0].values).toMatchObject({ employeeId: EMP, fromMonth: '2026-06-01', serviceLineId: LINE_BSS, subLine: 'HR Ops' });
  });

  it('refuses an empty sheet, which would mark everyone as left', async () => {
    state.results = [[book('user-manager')]];
    await expect(repo.importAllocSheet(ctx('manager'), BOOK, [], '2026-06')).rejects.toMatchObject({ code: 'no_rows' });
    expect(calls.some((c) => c.op === 'update')).toBe(false);
  });

  it('is for the book manager, not an editor', async () => {
    state.results = [[book('someone-else')], [], [{ userId: 'user-intern' }]];
    await expect(repo.importAllocSheet(ctx('intern'), BOOK, [], '2026-04')).rejects.toMatchObject({ status: 403 });
  });
});

describe('mapTimesheetColumn', () => {
  it('groups site columns under one customer and drops the customer name for internal time', async () => {
    state.results = [[book('user-manager')], []];
    await repo.mapTimesheetColumn(ctx('manager'), BOOK, { name: 'Client K  Site 1', kind: 'customer', customerName: 'Client K' });
    expect(inserts()[0].values).toEqual({ bookId: BOOK, columnKey: 'client k site 1', columnName: 'Client K  Site 1', kind: 'customer', customerName: 'Client K' });
    resetDb([[book('user-manager')], []]);
    await repo.mapTimesheetColumn(ctx('manager'), BOOK, { name: 'Acme-Internal', kind: 'internal', customerName: 'ignored' });
    expect(inserts()[0].values).toMatchObject({ kind: 'internal', customerName: null });
  });

  it('refuses an unknown kind', async () => {
    state.results = [[book('user-manager')]];
    await expect(repo.mapTimesheetColumn(ctx('manager'), BOOK, { name: 'X', kind: 'other' as never })).rejects.toMatchObject({ code: 'bad_column' });
  });
});
