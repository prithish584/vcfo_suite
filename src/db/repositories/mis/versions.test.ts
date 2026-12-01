import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

vi.mock('server-only', () => ({}));
vi.mock('@/db/client', async () => (await import('./test-db')).dbModule);
const draft = { publishable: true, snapshot: { orgName: 'Acme', month: '2026-04' } };
vi.mock('@/lib/mis/snapshot', async (orig) => ({ ...(await orig<object>()), assembleDraft: () => draft }));
vi.mock('./dashboard', async (orig) => ({ ...(await orig<object>()), loadDraftInput: async () => ({}) }));

const repo = await import('./index');
const { calls, resetDb, state } = await import('./test-db');

const BOOK = '11111111-1111-4111-8111-111111111111';
const VERSION = '99999999-9999-4999-8999-999999999999';
const ctx = (role: AuthContext['role']): AuthContext => ({ userId: `user-${role}`, email: 'x', name: `Name ${role}`, role });
const book = (managerUserId: string) => ({ id: BOOK, orgName: 'Acme', managerUserId, engagementId: null, currency: 'INR', firstMonth: null, settings: {}, createdBy: null, createdAt: new Date(), updatedAt: new Date() });
const month = { id: 'm1', bookId: BOOK, month: '2026-04-01', checkNotes: {} };

beforeEach(() => {
  resetDb();
  draft.publishable = true;
});

describe('publishMonth', () => {
  it('freezes the month as the next version and points the month at it', async () => {
    state.results = [[book('user-manager')], [month], [{ top: 2 }], [{ id: VERSION, monthId: 'm1', seq: 3, note: 'Final', publishedAt: new Date(), publishedByName: 'Name manager' }], []];
    const v = await repo.publishMonth(ctx('manager'), BOOK, '2026-04', '  Final ');
    expect(v.seq).toBe(3);
    const insert = calls.find((c) => c.op === 'insert')!;
    expect(insert.values).toMatchObject({ bookId: BOOK, monthId: 'm1', seq: 3, note: 'Final', snapshot: draft.snapshot, publishedBy: 'user-manager', publishedByName: 'Name manager' });
    expect(calls.find((c) => c.op === 'update')!.set).toMatchObject({ publishedVersionId: VERSION });
  });

  it('the first version of a month is 1', async () => {
    state.results = [[book('user-manager')], [month], [{ top: null }], [{ id: VERSION, monthId: 'm1', seq: 1, note: '', publishedAt: new Date(), publishedByName: '' }], []];
    await repo.publishMonth(ctx('manager'), BOOK, '2026-04');
    expect(calls.find((c) => c.op === 'insert')!.values).toMatchObject({ seq: 1 });
  });

  it('refuses while a check fails, and writes nothing', async () => {
    draft.publishable = false;
    state.results = [[book('user-manager')], [month]];
    await expect(repo.publishMonth(ctx('manager'), BOOK, '2026-04')).rejects.toMatchObject({ status: 409, code: 'checks_failing' });
    expect(calls.some((c) => c.op === 'insert')).toBe(false);
  });

  it('an editor runs the close but cannot publish', async () => {
    state.results = [[book('someone-else')], [], [{ userId: 'user-intern' }]];
    await expect(repo.publishMonth(ctx('intern'), BOOK, '2026-04')).rejects.toMatchObject({ status: 403 });
  });
});

describe('getVersion', () => {
  it("a version of someone else's book reads as not found", async () => {
    state.results = [[{ id: VERSION, bookId: BOOK, snapshot: {} }], [book('someone-else')], []];
    await expect(repo.getVersion(ctx('manager'), VERSION)).rejects.toMatchObject({ status: 404 });
  });

  it('an editor reads a version with its snapshot', async () => {
    state.results = [[{ id: VERSION, bookId: BOOK, monthId: 'm1', seq: 1, note: '', publishedAt: new Date(), publishedByName: '', snapshot: { orgName: 'Acme' } }], [book('someone-else')], [], [{ userId: 'user-intern' }]];
    expect((await repo.getVersion(ctx('intern'), VERSION)).snapshot).toEqual({ orgName: 'Acme' });
  });
});
