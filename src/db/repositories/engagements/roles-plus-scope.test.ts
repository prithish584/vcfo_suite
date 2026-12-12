import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { AuthContext } from '@/auth/guards';

/**
 * Roles plus: the engagement scope (the seam every repository reads through) applies a person's
 * client limit (owner Q4) and lets a manager named project lead reach that client (owner Q7).
 */
vi.mock('server-only', () => ({}));

let rows: unknown[] = [];
vi.mock('@/db/client', () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ limit: () => Promise.resolve(rows) }) }) }),
  },
}));
const leadMembers = vi.fn(async (_id: string) => [] as string[]);
const managerMembers = vi.fn(async (_id: string) => [] as string[]);
vi.mock('@/db/repositories/engagement-clients', () => ({ listClientMemberEngagementIds: vi.fn(async () => []) }));
vi.mock('@/db/repositories/engagement-leads-membership', () => ({
  listLeadMemberEngagementIds: (id: string) => leadMembers(id),
  listLeadIdsByEngagementIds: vi.fn(async () => new Map()),
}));
vi.mock('@/db/repositories/engagement-managers-membership', () => ({ listManagerMemberEngagementIds: (id: string) => managerMembers(id) }));

const { scopeFor, clientLimitSql } = await import('./scope');
const { assertEngagementAccess, leadContextFor } = await import('./read');
const dialect = new PgDialect();

const A = '0b8d1c3e-0000-4000-8000-00000000000a';
const B = '0b8d1c3e-0000-4000-8000-00000000000b';

const MANAGER: AuthContext = { userId: 'mgr-1', email: 'm@x', name: 'M', role: 'manager' };
const LEAD: AuthContext = { userId: 'lead-1', email: 'l@x', name: 'L', role: 'intern', internId: 'i-lead' };
const ADMIN: AuthContext = { userId: 'adm-1', email: 'a@x', name: 'A', role: 'admin' };

function engRow(id: string, extra: Record<string, unknown> = {}) {
  return { id, slug: 'acme', managerId: 'someone-else', adminId: null, internId: 'i-other', deletedAt: null, ...extra };
}

beforeEach(() => {
  rows = [];
  leadMembers.mockReset().mockResolvedValue([]);
  managerMembers.mockReset().mockResolvedValue([]);
});

describe('client limit (owner Q4)', () => {
  it('adds the chosen engagements to the scope and nothing else', async () => {
    const q = dialect.sqlToQuery((await scopeFor({ ...MANAGER, clientScope: [A] }))!);
    expect(q.params).toContain(A);
    expect(q.params).not.toContain(B);
  });

  it('matches nothing for an empty limit and adds no filter without one', () => {
    expect(dialect.sqlToQuery(clientLimitSql({ clientScope: [] })!).params).toContain('__none__');
    expect(clientLimitSql({})).toBeUndefined();
  });

  it('keeps the limit for a firm-wide read too (the chat)', async () => {
    const q = dialect.sqlToQuery((await scopeFor({ ...LEAD, chat: true, clientScope: [A] }))!);
    expect(q.params).toContain(A);
  });

  it('refuses a client outside the limit even when the level reaches it', async () => {
    rows = [engRow(B, { internId: 'i-lead' })];
    const res = await assertEngagementAccess({ ...LEAD, clientScope: [A] }, B);
    expect(res).toMatchObject({ ok: false, forbidden: true });
  });

  it('lets a client inside the limit through the usual role check', async () => {
    rows = [engRow(A, { internId: 'i-lead' })];
    expect(await assertEngagementAccess({ ...LEAD, clientScope: [A] }, A)).toMatchObject({ ok: true, dbId: A });
    rows = [engRow(A)];
    expect(await assertEngagementAccess({ ...LEAD, clientScope: [A] }, A)).toMatchObject({ ok: false, forbidden: true });
  });
});

describe('a manager who is also project lead (owner Q7)', () => {
  it('puts the clients they lead in the manager scope', async () => {
    leadMembers.mockResolvedValue([B]);
    const q = dialect.sqlToQuery((await scopeFor({ ...MANAGER, internId: 'i-mgr' }))!);
    expect(q.params).toContain('i-mgr');
    expect(q.params).toContain(B);
    expect(leadMembers).toHaveBeenCalledWith('i-mgr');
  });

  it('leaves a manager with no lead key as before', async () => {
    const q = dialect.sqlToQuery((await scopeFor(MANAGER))!);
    expect(leadMembers).not.toHaveBeenCalled();
    expect(q.params).toContain('mgr-1');
  });

  it('opens a client they lead, as primary lead or co-lead, and no other', async () => {
    rows = [engRow(A, { internId: 'i-mgr' })];
    expect(await assertEngagementAccess({ ...MANAGER, internId: 'i-mgr' }, A)).toMatchObject({ ok: true });
    rows = [engRow(B)];
    leadMembers.mockResolvedValue([B]);
    expect(await assertEngagementAccess({ ...MANAGER, internId: 'i-mgr' }, B)).toMatchObject({ ok: true });
    rows = [engRow(B)];
    leadMembers.mockResolvedValue([]);
    expect(await assertEngagementAccess({ ...MANAGER, internId: 'i-mgr' }, B)).toMatchObject({ ok: false, forbidden: true });
  });

  it('acts as the lead only on a client they lead', async () => {
    rows = [engRow(A, { internId: 'i-mgr' })];
    expect((await leadContextFor({ ...MANAGER, internId: 'i-mgr' }, A)).role).toBe('intern');
    rows = [engRow(B, { managerId: 'mgr-1' })];
    expect((await leadContextFor({ ...MANAGER, internId: 'i-mgr' }, B)).role).toBe('manager');
    expect((await leadContextFor(ADMIN, A)).role).toBe('admin');
  });
});
