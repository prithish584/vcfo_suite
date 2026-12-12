import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/**
 * `keepLeadOwned`: a lead gets only the items assigned to them plus the shared ones; manager,
 * admin and Ask VCFO's firm-wide reads get every row back without a query.
 */

let tables: Record<string, unknown[]> = {};
const selects = vi.fn();
vi.mock('@/db/client', () => ({
  db: {
    select: (shape: Record<string, unknown>) => {
      selects(shape);
      let table = '';
      const chain = {
        from: (t: { __name: string }) => {
          table = t.__name;
          return chain;
        },
        where: () => Promise.resolve(tables[table] ?? []),
      };
      return chain;
    },
  },
}));
vi.mock('@/db/schema', () => ({
  engagements: { __name: 'engagements', id: 'e.id', internId: 'e.intern' },
  engagementLeads: { __name: 'leads', engagementId: 'l.eng', internId: 'l.intern' },
  profiles: { __name: 'profiles', id: 'p.id', internId: 'p.intern' },
}));

const { keepLeadOwned } = await import('@/db/repositories/lead-ownership');

const ctx = (role: AuthContext['role'], extra: Partial<AuthContext> = {}): AuthContext => ({
  userId: `user-${role}`,
  email: `${role}@vcfo.local`,
  name: role,
  role,
  ...extra,
});
const leadA = ctx('intern', { userId: 'user-a', internId: 'intern-a' });

type Row = { id: string; eng: string; owner: string | null };
const rows: Row[] = [
  { id: 'mine', eng: 'E1', owner: 'user-a' },
  { id: 'colead', eng: 'E1', owner: 'user-b' },
  { id: 'shared', eng: 'E1', owner: null },
  { id: 'manager', eng: 'E1', owner: 'user-manager' },
  { id: 'left', eng: 'E1', owner: 'user-gone' },
  { id: 'other-client', eng: 'E2', owner: null },
];
const keyOf = (r: Row) => ({ engagementDbId: r.eng, ownerProfileId: r.owner });

beforeEach(() => {
  selects.mockClear();
  tables = {
    engagements: [
      { id: 'E1', internId: 'intern-a' },
      { id: 'E2', internId: 'intern-z' },
    ],
    leads: [{ engagementId: 'E1', internId: 'intern-b' }],
    profiles: [
      { id: 'user-a', internId: 'intern-a' },
      { id: 'user-b', internId: 'intern-b' },
      { id: 'user-manager', internId: null },
      { id: 'user-gone', internId: 'intern-gone' },
    ],
  };
});

describe('keepLeadOwned', () => {
  it('gives a lead their own items and the shared ones, never a co-lead’s', async () => {
    const kept = await keepLeadOwned(leadA, rows, keyOf);
    expect(kept.map((r) => r.id)).toEqual(['mine', 'shared', 'manager', 'left']);
  });

  it('gives the co-lead their item and the shared ones', async () => {
    const kept = await keepLeadOwned(ctx('intern', { userId: 'user-b', internId: 'intern-b' }), rows, keyOf);
    expect(kept.map((r) => r.id)).toEqual(['colead', 'shared', 'manager', 'left']);
  });

  it('returns nothing for a lead without an intern id', async () => {
    expect(await keepLeadOwned(ctx('intern'), rows, keyOf)).toEqual([]);
  });

  it.each(['manager', 'admin', 'super_admin'] as const)('leaves %s rows untouched without a query', async (role) => {
    expect(await keepLeadOwned(ctx(role), rows, keyOf)).toBe(rows);
    expect(selects).not.toHaveBeenCalled();
  });

  it('leaves an Ask VCFO firm-wide read untouched', async () => {
    expect(await keepLeadOwned({ ...leadA, chat: true }, rows, keyOf)).toBe(rows);
  });
});
