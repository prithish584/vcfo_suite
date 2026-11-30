import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

vi.mock('server-only', () => ({}));
vi.mock('@/db/client', async () => (await import('./test-db')).dbModule);

const repo = await import('./index');
const { calls, resetDb, state } = await import('./test-db');

const BOOK = '11111111-1111-4111-8111-111111111111';
const HEAD = '33333333-3333-4333-8333-333333333333';
const LINE_TA = '44444444-4444-4444-8444-444444444444';
const LINE_CORP = '55555555-5555-4555-8555-555555555555';

const ctx = (role: AuthContext['role'], userId = `user-${role}`): AuthContext => ({ userId, email: 'x', name: 'X', role });
const book = (managerUserId: string, settings: object = {}) => ({ id: BOOK, orgName: 'Acme', managerUserId, engagementId: null, currency: 'INR', firstMonth: null, settings, createdBy: null, createdAt: new Date(), updatedAt: new Date() });
const lines = [
  { id: LINE_TA, bookId: BOOK, code: 'TA', name: 'TA', kind: 'line', sort: 0, active: true },
  { id: LINE_CORP, bookId: BOOK, code: 'Corporate', name: 'Corporate', kind: 'overhead_pool', sort: 1, active: true },
];

beforeEach(() => resetDb());

describe('service lines and heads: manager only', () => {
  it('an editor cannot change the service lines or heads', async () => {
    state.results = [[book('someone-else')], [], [{ userId: 'user-intern' }]];
    await expect(repo.saveServiceLines(ctx('intern'), BOOK, [{ code: 'TA', kind: 'line', sort: 0 }])).rejects.toMatchObject({ status: 403 });
    state.results = [[book('someone-else')], [], [{ userId: 'user-intern' }]];
    await expect(repo.saveReportHeads(ctx('intern'), BOOK, [])).rejects.toMatchObject({ status: 403 });
  });

  it('refuses a duplicate or unknown kind of line', async () => {
    state.results = [[book('user-manager')]];
    await expect(
      repo.saveServiceLines(ctx('manager'), BOOK, [
        { code: 'TA', kind: 'line', sort: 0 },
        { code: 'ta', kind: 'line', sort: 1 },
      ]),
    ).rejects.toMatchObject({ code: 'duplicate_service_line' });
  });

  it("refuses a head on another book's line or with an unknown type", async () => {
    state.results = [[book('user-manager')], lines];
    await expect(repo.saveReportHeads(ctx('manager'), BOOK, [{ name: 'X', type: 'revenue', serviceLineId: 'elsewhere', sort: 0 }])).rejects.toMatchObject({
      code: 'unknown_service_line',
    });
    state.results = [[book('user-manager')], lines];
    await expect(repo.saveReportHeads(ctx('manager'), BOOK, [{ name: 'X', type: 'nonsense' as never, serviceLineId: null, sort: 0 }])).rejects.toMatchObject({
      code: 'bad_report_head',
    });
  });

  it('a cash head never keeps a service line', async () => {
    state.results = [[book('user-manager')], lines, [], []];
    await repo.saveReportHeads(ctx('manager'), BOOK, [{ name: 'Cash & Bank', type: 'cash', serviceLineId: LINE_TA, sort: 0 }]);
    expect(calls.find((c) => c.op === 'insert')!.values).toMatchObject({ name: 'Cash & Bank', serviceLineId: null });
  });
});

describe('ledger map: any editor, merged', () => {
  it('an editor maps a new ledger, keyed without case or extra spaces', async () => {
    state.results = [[book('someone-else')], [], [{ userId: 'user-intern' }], [{ id: HEAD }], []];
    const n = await repo.saveLedgerMap(ctx('intern'), BOOK, [{ ledger: '  Legal   Charges ', headId: HEAD }]);
    expect(n).toBe(1);
    const insert = calls.find((c) => c.op === 'insert')!;
    expect(insert.values).toEqual([{ bookId: BOOK, ledgerKey: 'legal charges', ledgerName: 'Legal Charges', reportHeadId: HEAD, updatedBy: 'user-intern' }]);
  });

  it("refuses a head that is not the book's", async () => {
    state.results = [[book('user-manager')], []];
    await expect(repo.saveLedgerMap(ctx('manager'), BOOK, [{ ledger: 'X', headId: HEAD }])).rejects.toMatchObject({ code: 'unknown_report_head' });
    expect(calls.some((c) => c.op === 'insert')).toBe(false);
  });

  it('another manager cannot touch the map', async () => {
    state.results = [[book('someone-else')], []];
    await expect(repo.saveLedgerMap(ctx('manager'), BOOK, [{ ledger: 'X', headId: HEAD }])).rejects.toMatchObject({ status: 404 });
  });
});

describe('OH allocation', () => {
  it('stores only revenue lines with a share above zero, for that month', async () => {
    state.results = [[book('user-manager')], lines, [{ id: 'm1', bookId: BOOK, month: '2026-04-01' }], [], []];
    const out = await repo.setOhAlloc(ctx('manager'), BOOK, '2026-04', { [LINE_TA]: 1 });
    expect(out).toEqual({ [LINE_TA]: 1 });
    expect(calls.find((c) => c.op === 'insert')!.values).toEqual([{ monthId: 'm1', serviceLineId: LINE_TA, pct: '1.000000' }]);
  });

  it('refuses a pool, an unknown line or a share outside 0..1', async () => {
    state.results = [[book('user-manager')], lines];
    await expect(repo.setOhAlloc(ctx('manager'), BOOK, '2026-04', { [LINE_CORP]: 0.5 })).rejects.toMatchObject({ code: 'unknown_service_line' });
    state.results = [[book('user-manager')], lines];
    await expect(repo.setOhAlloc(ctx('manager'), BOOK, '2026-04', { [LINE_TA]: 1.5 })).rejects.toMatchObject({ code: 'bad_pct' });
  });

  it("falls back to the book's default % by line code", async () => {
    state.results = [[], lines];
    expect(await repo.ohAllocationOf(BOOK, 'm1', { TA: 0.6 })).toEqual({ [LINE_TA]: 0.6 });
  });
});
