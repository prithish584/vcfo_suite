import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';
import type { Draft } from '@/lib/mis/snapshot';

vi.mock('server-only', () => ({}));
vi.mock('@/db/client', async () => (await import('./test-db')).dbModule);

const repo = await import('./index');
const { calls, resetDb, state } = await import('./test-db');

const BOOK = '11111111-1111-4111-8111-111111111111';
const ctx = (role: AuthContext['role']): AuthContext => ({ userId: `user-${role}`, email: 'x', name: 'X', role });
const book = (managerUserId: string) => ({ id: BOOK, orgName: 'Acme', managerUserId, engagementId: null, currency: 'INR', firstMonth: null, settings: {}, createdBy: null, createdAt: new Date(), updatedAt: new Date() });

const draft = {
  splits: [{ employeeId: 'e1', name: 'Asha Rao', serviceLineId: 'ta', gross: 6000, timesheetHours: 10, bookedHours: 10, costPerHour: 600, cost: { 'Client A': 6000 }, unallocated: 0, flags: [] }],
  unmatched: [{ sourceRow: 3, rawCode: null, rawName: 'New Person', gross: 5000, timesheetHours: 10, hours: {} }],
} as unknown as Draft;

beforeEach(() => resetDb());

describe('per-employee salaries', () => {
  it('the book manager and firm-wide admins see each person’s split', () => {
    const r = repo.redactDraft(draft, true);
    expect(r.splits).toHaveLength(1);
    expect(r.unmatched[0].gross).toBe(5000);
  });

  it('an editor sees no per-employee split and no gross on unmatched rows', () => {
    const r = repo.redactDraft(draft, false);
    expect(r.splits).toBeNull();
    expect(r.unmatched[0]).toMatchObject({ rawName: 'New Person', gross: null });
  });
});

describe('getDraftMonth access', () => {
  it('a client is refused before any query', async () => {
    await expect(repo.getDraftMonth(ctx('client'), BOOK, '2026-04')).rejects.toMatchObject({ status: 404 });
    expect(calls).toHaveLength(0);
  });

  it("another manager reads someone else's month as not found", async () => {
    state.results = [[book('someone-else')], []];
    await expect(repo.getDraftMonth(ctx('manager'), BOOK, '2026-04')).rejects.toMatchObject({ status: 404 });
  });
});

describe('updateMonthChecks', () => {
  it('merges check notes, drops an empty one, and stores Tally net profit', async () => {
    state.results = [[book('user-manager')], [{ id: 'm1', bookId: BOOK, month: '2026-04-01', checkNotes: { net_profit: 'old', salary_reconcile: 'keep' } }], []];
    await repo.updateMonthChecks(ctx('manager'), BOOK, '2026-04', { tallyNetProfit: 1234.5, checkNotes: { net_profit: '  ', oh_alloc: 'Agreed with CFO' } });
    const update = calls.find((c) => c.op === 'update')!;
    expect(update.set).toMatchObject({ tallyNetProfit: '1234.5', checkNotes: { salary_reconcile: 'keep', oh_alloc: 'Agreed with CFO' } });
  });
});
