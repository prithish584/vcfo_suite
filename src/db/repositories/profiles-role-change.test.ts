import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/**
 * Make admin / Remove admin (People). Firm admins and the super admin change a role
 * (`mayManageAdmins`), nobody changes their own, and the firm keeps at least one active firm admin.
 * Every refusal happens before any write.
 */

let target: Record<string, unknown> | undefined;
let activeAdmins: { id: string }[] = [];
const transaction = vi.fn();
const txSets: Record<string, unknown>[] = [];

vi.mock('@/db/client', () => ({
  db: {
    select: () => {
      const chain: Record<string, unknown> = {};
      chain.from = () => chain;
      // The target lookup ends in limit(); the admin count awaits where() itself.
      chain.where = () => {
        const p = Promise.resolve(activeAdmins) as Promise<unknown> & { limit?: () => Promise<unknown> };
        p.limit = async () => (target ? [target] : []);
        return p;
      };
      return chain;
    },
    transaction: (...a: unknown[]) => transaction(...a),
  },
}));

const { changeStaffRole } = await import('@/db/repositories/profiles');

const ctx = (role: AuthContext['role'], userId = `u-${role}`): AuthContext => ({ userId, email: `${role}@x`, name: role, role });

function runTransaction() {
  transaction.mockImplementation(async (fn: (tx: unknown) => Promise<void>) => {
    const tx = {
      update: () => ({
        set: (values: Record<string, unknown>) => {
          txSets.push(values);
          return { where: async () => undefined };
        },
      }),
    };
    await fn(tx);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  target = undefined;
  activeAdmins = [];
  txSets.length = 0;
});

describe('changeStaffRole', () => {
  it.each(['manager', 'intern', 'client', 'developer'] as const)('refuses a %s before any read or write', async (role) => {
    target = { id: 'p1', email: 'p1@x', name: 'P', role: 'manager', status: 'active' };
    await expect(changeStaffRole(ctx(role), 'p1', 'admin')).rejects.toThrow('only_admins_manage_admins');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('refuses a change to your own role', async () => {
    await expect(changeStaffRole(ctx('super_admin', 'me'), 'me', 'manager')).rejects.toThrow('cannot_change_own_role');
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each(['client', 'developer', 'super_admin', 'partner'])('never moves a %s account', async (role) => {
    target = { id: 'p1', email: 'p1@x', name: 'P', role, status: 'active' };
    await expect(changeStaffRole(ctx('super_admin'), 'p1', 'admin')).rejects.toThrow('role_not_changeable');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('refuses an inactive account and a missing one', async () => {
    target = { id: 'p1', email: 'p1@x', name: 'P', role: 'manager', status: 'removed' };
    await expect(changeStaffRole(ctx('super_admin'), 'p1', 'admin')).rejects.toThrow('person_not_active');
    target = undefined;
    await expect(changeStaffRole(ctx('super_admin'), 'p1', 'admin')).rejects.toThrow('not_found');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('keeps the last active firm admin', async () => {
    target = { id: 'a1', email: 'a1@x', name: 'A', role: 'admin', status: 'active' };
    activeAdmins = [{ id: 'a1' }];
    await expect(changeStaffRole(ctx('super_admin'), 'a1', 'manager')).rejects.toThrow('cannot_remove_last_admin');
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each(['manager', 'intern'])('makes a %s a firm admin and resets their access to the Admin role', async (role) => {
    target = { id: 'p1', email: 'p1@x', name: ' Priya ', role, status: 'active' };
    runTransaction();
    const out = await changeStaffRole(ctx('super_admin'), 'p1', 'admin');
    expect(out).toEqual({ id: 'p1', name: 'Priya', email: 'p1@x', previousRole: role, role: 'admin' });
    expect(txSets[0]).toMatchObject({
      role: 'admin',
      accessRoleId: null,
      accessAdded: [],
      accessRemoved: [],
      accessClientIds: null,
      reportsToManagerId: null,
      reportsToAdminId: null,
    });
    // Leads that reported to the new admin are cleared.
    expect(txSets[1]).toMatchObject({ reportsToManagerId: null });
  });

  it('lets a firm admin make a project manager an admin', async () => {
    target = { id: 'p1', email: 'p1@x', name: 'P', role: 'manager', status: 'active' };
    runTransaction();
    const out = await changeStaffRole(ctx('admin'), 'p1', 'admin');
    expect(out.role).toBe('admin');
    expect(transaction).toHaveBeenCalled();
  });

  it('lets a firm admin move another firm admin back, but not the last one', async () => {
    target = { id: 'a2', email: 'a2@x', name: 'A2', role: 'admin', status: 'active' };
    activeAdmins = [{ id: 'a1' }, { id: 'a2' }];
    runTransaction();
    expect((await changeStaffRole(ctx('admin', 'a1'), 'a2', 'manager')).role).toBe('manager');
    activeAdmins = [{ id: 'a2' }];
    transaction.mockClear();
    await expect(changeStaffRole(ctx('super_admin'), 'a2', 'manager')).rejects.toThrow('cannot_remove_last_admin');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('refuses a firm admin changing their own role', async () => {
    await expect(changeStaffRole(ctx('admin', 'a1'), 'a1', 'manager')).rejects.toThrow('cannot_change_own_role');
  });

  it('moves a firm admin back to project manager when another admin remains', async () => {
    target = { id: 'a1', email: 'a1@x', name: 'A', role: 'admin', status: 'active' };
    activeAdmins = [{ id: 'a1' }, { id: 'a2' }];
    runTransaction();
    const out = await changeStaffRole(ctx('super_admin'), 'a1', 'manager');
    expect(out.role).toBe('manager');
    expect(txSets[0]).toMatchObject({ role: 'manager', accessRoleId: null });
    // Managers that reported to the former admin are cleared.
    expect(txSets[1]).toMatchObject({ reportsToAdminId: null });
  });

  it('refuses Make admin for someone already an admin, and Remove admin for a non-admin', async () => {
    target = { id: 'a1', email: 'a1@x', name: 'A', role: 'admin', status: 'active' };
    await expect(changeStaffRole(ctx('super_admin'), 'a1', 'admin')).rejects.toThrow('already_admin');
    target = { id: 'm1', email: 'm1@x', name: 'M', role: 'manager', status: 'active' };
    await expect(changeStaffRole(ctx('super_admin'), 'm1', 'manager')).rejects.toThrow('role_not_changeable');
    expect(transaction).not.toHaveBeenCalled();
  });
});
