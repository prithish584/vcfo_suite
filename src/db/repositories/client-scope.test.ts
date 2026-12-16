import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthContext } from '@/auth/guards';

/**
 * The client Scope tab: staff who reach the project read it; only admins and managers switch
 * items; a client never reads it. Refusals happen before any query.
 */

const calls: string[] = [];
const getEngagementById = vi.fn();

vi.mock('server-only', () => ({}));
vi.mock('@/db/client', () => {
  const op = (name: string) => () => {
    calls.push(name);
    throw new Error('no query expected');
  };
  return { db: { select: op('select'), insert: op('insert'), update: op('update'), delete: op('delete') } };
});
vi.mock('@/db/repositories/engagements/read', () => ({ getEngagementById }));
vi.mock('@/db/repositories/engagement-obligations', () => ({ getEngagementObligations: vi.fn() }));

const repo = await import('@/db/repositories/client-scope');

const ENG = '11111111-1111-4111-8111-111111111111';

function ctx(role: AuthContext['role']): AuthContext {
  return { userId: `user-${role}`, email: `${role}@vcfo.local`, name: `Name ${role}`, role };
}

beforeEach(() => {
  calls.length = 0;
  getEngagementById.mockReset();
});

describe('client scope access', () => {
  it('a client cannot read the scope', async () => {
    expect(await repo.getClientScope(ctx('client'), ENG)).toBeNull();
    expect(getEngagementById).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });

  it.each(['intern', 'client'] as const)('%s cannot switch items', async (role) => {
    await expect(repo.setScopeItems(ctx(role), ENG, 'registration', [{ id: 'reg-15', on: false }])).rejects.toThrow('not_permitted');
    expect(getEngagementById).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });

  it('a manager cannot reach a project outside their own', async () => {
    getEngagementById.mockResolvedValue(null);
    await expect(repo.setScopeItems(ctx('manager'), ENG, 'registration', [{ id: 'reg-15', on: false }])).rejects.toThrow('not_found');
    expect(calls).toHaveLength(0);
  });

  it('refuses an unknown registration, post-incorporation step or service before writing', async () => {
    getEngagementById.mockResolvedValue({ id: ENG });
    await expect(repo.setScopeItems(ctx('admin'), ENG, 'registration', [{ id: 'mca-msme-1-apr', on: false }])).rejects.toThrow('unknown_registration');
    await expect(repo.setScopeItems(ctx('admin'), ENG, 'service', [{ id: 'labour-registers', on: false }])).rejects.toThrow('unknown_service');
    await expect(repo.setScopeItems(ctx('admin'), ENG, 'step', [{ id: 'pre-1', on: false }])).rejects.toThrow('unknown_step');
    expect(calls).toHaveLength(0);
  });

  it('ignores a bad project id', async () => {
    expect(await repo.getClientScope(ctx('admin'), 'not-a-project')).toBeNull();
    expect(getEngagementById).not.toHaveBeenCalled();
  });
});

describe('copy scope from another client', () => {
  const OTHER = '22222222-2222-4222-8222-222222222222';

  it.each(['intern', 'client'] as const)('%s cannot copy', async (role) => {
    await expect(repo.copyScopeFrom(ctx(role), ENG, OTHER)).rejects.toThrow('not_permitted');
    expect(getEngagementById).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });

  it('needs both clients in reach', async () => {
    getEngagementById.mockImplementation(async (_c: unknown, id: string) => (id === ENG ? { id: ENG, companyName: 'A' } : null));
    await expect(repo.copyScopeFrom(ctx('manager'), ENG, OTHER)).rejects.toThrow('not_found');
    expect(calls).toHaveLength(0);
  });

  it('refuses to copy a client onto itself', async () => {
    getEngagementById.mockResolvedValue({ id: ENG, companyName: 'A' });
    await expect(repo.copyScopeFrom(ctx('admin'), ENG, ENG)).rejects.toThrow('same_client');
    expect(calls).toHaveLength(0);
  });
});
