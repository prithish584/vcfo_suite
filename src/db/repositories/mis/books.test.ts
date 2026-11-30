import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/**
 * MIS books: who may see and change a book (docs/specs/mis/PLAN.md, section 3).
 * Firm-wide admins see every book; a manager sees the books they manage; anyone named as an
 * editor sees that book; everybody else reads it as not found. Clients, partners and developers
 * are refused before any query.
 */

type Call = { op: string; values?: unknown; set?: unknown };
const calls: Call[] = [];
let results: unknown[][] = [];

function chain(call: Call): unknown {
  const c: Record<string, unknown> = {
    from: () => c,
    where: () => c,
    orderBy: () => c,
    limit: () => c,
    leftJoin: () => c,
    innerJoin: () => c,
    returning: () => c,
    onConflictDoNothing: () => c,
    values: (v: unknown) => {
      call.values = v;
      return c;
    },
    set: (v: unknown) => {
      call.set = v;
      return c;
    },
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(results.shift() ?? []).then(res, rej),
  };
  return c;
}
function op(name: string) {
  return () => {
    const call: Call = { op: name };
    calls.push(call);
    return chain(call);
  };
}

vi.mock('server-only', () => ({}));
vi.mock('@/db/client', () => ({
  db: { select: op('select'), insert: op('insert'), update: op('update'), delete: op('delete') },
}));

const repo = await import('./index');

const BOOK = '11111111-1111-4111-8111-111111111111';
const OTHER_USER = '22222222-2222-4222-8222-222222222222';

function ctx(role: AuthContext['role'], userId = `user-${role}`): AuthContext {
  return { userId, email: `${role}@vcfo.local`, name: `Name ${role}`, role };
}

function book(managerUserId: string | null) {
  return { id: BOOK, orgName: 'Acme', managerUserId, engagementId: null, currency: 'INR', firstMonth: null, settings: {}, createdBy: null, createdAt: new Date(), updatedAt: new Date() };
}

beforeEach(() => {
  calls.length = 0;
  results = [];
});

describe('refused before any query', () => {
  it.each(['client', 'partner', 'developer'] as const)('%s cannot list, open or create', async (role) => {
    const c = ctx(role as AuthContext['role']);
    await expect(repo.listMyBooks(c)).rejects.toMatchObject({ status: 404 });
    await expect(repo.getBook(c, BOOK)).rejects.toMatchObject({ status: 404 });
    await expect(repo.createBook(c, { orgName: 'X' })).rejects.toMatchObject({ status: 404 });
    expect(calls).toHaveLength(0);
  });

  it('a project lead cannot start a book', async () => {
    await expect(repo.createBook(ctx('intern'), { orgName: 'X' })).rejects.toMatchObject({ status: 403, code: 'manager_only' });
    expect(calls).toHaveLength(0);
  });
});

describe('scopedBook', () => {
  it('a firm-wide admin opens any book and manages it', async () => {
    results = [[book('someone-else')]];
    const access = await repo.scopedBook(ctx('admin'), BOOK);
    expect(access.manages).toBe(true);
  });

  it("the book's manager opens and manages it", async () => {
    results = [[book('user-manager')]];
    expect((await repo.scopedBook(ctx('manager'), BOOK)).manages).toBe(true);
  });

  it("another manager reads someone else's book as not found", async () => {
    results = [[book('someone-else')], []];
    await expect(repo.scopedBook(ctx('manager'), BOOK)).rejects.toMatchObject({ status: 404 });
  });

  it('a lead named as editor opens the book but does not manage it', async () => {
    results = [[book('someone-else')], [{ userId: 'user-intern' }]];
    expect((await repo.scopedBook(ctx('intern'), BOOK)).manages).toBe(false);
  });

  it('a lead who is not an editor reads the book as not found', async () => {
    results = [[book('someone-else')], []];
    await expect(repo.scopedBook(ctx('intern'), BOOK)).rejects.toMatchObject({ status: 404 });
  });

  it('a lead who is somehow the manager of record still does not manage it', async () => {
    results = [[book('user-intern')], []];
    await expect(repo.scopedBook(ctx('intern'), BOOK)).rejects.toMatchObject({ status: 404 });
  });

  it('a bad id is not found without a query', async () => {
    await expect(repo.scopedBook(ctx('admin'), 'nope')).rejects.toMatchObject({ status: 404 });
    expect(calls).toHaveLength(0);
  });
});

describe('createBook', () => {
  it("a manager's new book is always their own", async () => {
    results = [[book('user-manager')]];
    await repo.createBook(ctx('manager'), { orgName: ' Acme ', managerUserId: OTHER_USER });
    const v = calls[0].values as { orgName: string; managerUserId: string; createdBy: string };
    expect(v).toMatchObject({ orgName: 'Acme', managerUserId: 'user-manager', createdBy: 'user-manager' });
  });

  it('a firm-wide admin may name the manager', async () => {
    results = [[book(OTHER_USER)]];
    await repo.createBook(ctx('admin'), { orgName: 'Acme', managerUserId: OTHER_USER, firstMonth: '2026-04' });
    expect(calls[0].values).toMatchObject({ managerUserId: OTHER_USER, firstMonth: '2026-04-01' });
  });

  it('needs a name and a proper month', async () => {
    await expect(repo.createBook(ctx('admin'), { orgName: '  ' })).rejects.toMatchObject({ code: 'org_name_required' });
    await expect(repo.createBook(ctx('admin'), { orgName: 'A', firstMonth: '2026-13' })).rejects.toMatchObject({ code: 'bad_month' });
  });
});

describe('editors and settings', () => {
  it('an editor cannot add editors or change settings', async () => {
    results = [[book('someone-else')], [{ userId: 'user-intern' }]];
    await expect(repo.addEditor(ctx('intern'), BOOK, OTHER_USER)).rejects.toMatchObject({ status: 403 });
    results = [[book('someone-else')], [{ userId: 'user-intern' }]];
    await expect(repo.updateBookSettings(ctx('intern'), BOOK, { orgName: 'X' })).rejects.toMatchObject({ status: 403 });
  });

  it('only a firm-wide admin changes the manager', async () => {
    results = [[book('user-manager')]];
    await expect(repo.updateBookSettings(ctx('manager'), BOOK, { managerUserId: OTHER_USER })).rejects.toMatchObject({ code: 'admin_only' });
  });

  it('settings are merged, not replaced', async () => {
    results = [[{ ...book('user-manager'), settings: { dsoTargetDays: 45 } }], [book('user-manager')]];
    await repo.updateBookSettings(ctx('manager'), BOOK, { settings: { closeDayTarget: 8 } });
    const update = calls.find((c) => c.op === 'update')!;
    expect((update.set as { settings: unknown }).settings).toEqual({ dsoTargetDays: 45, closeDayTarget: 8 });
  });

  it('the manager adds an editor', async () => {
    results = [[book('user-manager')], []];
    await repo.addEditor(ctx('manager'), BOOK, OTHER_USER);
    expect(calls.find((c) => c.op === 'insert')!.values).toMatchObject({ bookId: BOOK, userId: OTHER_USER, addedBy: 'user-manager' });
  });
});

describe('ensureMonth / monthDate', () => {
  it('turns YYYY-MM into the first day and refuses anything else', () => {
    expect(repo.monthDate('2026-04')).toBe('2026-04-01');
    expect(() => repo.monthDate('April')).toThrow('bad_month');
  });
});
