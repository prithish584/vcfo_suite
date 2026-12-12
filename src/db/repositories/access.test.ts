import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/**
 * The safety rules of access control (docs/specs/access-control/PLAN.md, "Who can do what with
 * access"): only firm admins edit, nobody edits themselves or the super admin, an admin cannot give
 * what they do not hold, system roles keep their names, and a role in use cannot be deleted.
 *
 * The db stub answers each `select` chain with the next queued result.
 */
vi.mock('server-only', () => ({}));

let results: unknown[][] = [];
const updates: unknown[] = [];
const inserts: unknown[] = [];
const deletes: unknown[] = [];

function selectChain() {
  const next = () => Promise.resolve(results.shift() ?? []);
  const chain: Record<string, unknown> = {};
  for (const k of ['from', 'where', 'orderBy']) chain[k] = () => chain;
  chain.limit = next;
  chain.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => next().then(ok, bad);
  return chain;
}

vi.mock('@/db/client', () => ({
  db: {
    select: () => selectChain(),
    insert: () => ({
      values: (v: unknown) => {
        inserts.push(v);
        return { onConflictDoNothing: () => Promise.resolve(), returning: () => Promise.resolve([{ id: 'new', name: 'X', description: null, systemKey: null, keys: [], updatedAt: new Date() }]) };
      },
    }),
    update: () => ({
      set: (v: unknown) => {
        updates.push(v);
        return { where: () => ({ returning: () => Promise.resolve([{ id: 'r1', name: 'Manager', systemKey: 'manager', keys: [], updatedAt: new Date() }]), then: (ok: (v: unknown) => unknown) => Promise.resolve().then(ok) }) };
      },
    }),
    delete: () => ({ where: () => { deletes.push(true); return Promise.resolve(); } }),
  },
}));
vi.mock('@/db/repositories/audit-events', () => ({ recordAuditEvent: vi.fn() }));

const repo = await import('./access');

const ADMIN: AuthContext = { userId: 'admin-1', email: 'a@x', name: 'A', role: 'admin', access: ['mis.view', 'access.view', 'access.edit'] };
const SUPER: AuthContext = { userId: 'super-1', email: 's@x', name: 'S', role: 'super_admin', access: [] };
const SYSTEM_ROWS = [{ systemKey: 'admin' }, { systemKey: 'manager' }, { systemKey: 'intern' }];
const leadRow = { id: 'lead-1', name: 'Lead', email: 'l@x', role: 'intern', accessRoleId: null, added: [], removed: [] };
const leadRole = { id: 'r-lead', name: 'Project lead', systemKey: 'intern', keys: ['mis.view'], description: null, updatedAt: new Date() };

beforeEach(() => {
  results = [];
  updates.length = 0;
  inserts.length = 0;
  deletes.length = 0;
});

describe('access repository rules', () => {
  it('refuses anyone below firm admin', async () => {
    const manager: AuthContext = { ...ADMIN, role: 'manager' };
    await expect(repo.listAccessRoles(manager)).rejects.toMatchObject({ status: 403 });
    await expect(repo.setPersonAccess(manager, 'lead-1', { accessRoleId: 'r-lead' })).rejects.toMatchObject({ status: 403 });
  });

  it('refuses a demo login', async () => {
    await expect(repo.listAccessRoles({ ...ADMIN, demo: true })).rejects.toThrow();
  });

  it('never lets a person change their own access', async () => {
    await expect(repo.setPersonAccess(ADMIN, ADMIN.userId, { accessRoleId: 'r-lead' })).rejects.toMatchObject({ status: 403 });
    expect(updates).toHaveLength(0);
  });

  it('never changes the super admin', async () => {
    results = [[{ ...leadRow, id: 'super-1', role: 'super_admin' }]];
    await expect(repo.setPersonAccess(ADMIN, 'super-1', { accessRoleId: 'r-lead' })).rejects.toMatchObject({ status: 403 });
    expect(updates).toHaveLength(0);
  });

  it('stops an admin from giving a box they do not hold', async () => {
    // loadPerson, then getPersonAccess (loadPerson, system rows, role), then roleFor (system rows, role).
    results = [[leadRow], [leadRow], SYSTEM_ROWS, [leadRole], SYSTEM_ROWS, [leadRole]];
    await expect(repo.setPersonAccess(ADMIN, 'lead-1', { accessRoleId: 'r-lead', keys: ['mis.view', 'receivables.view'] })).rejects.toMatchObject({
      status: 403,
    });
    expect(updates).toHaveLength(0);
  });

  it('lets the super admin give any box and stores only the difference', async () => {
    results = [[leadRow], [leadRow], SYSTEM_ROWS, [leadRole], SYSTEM_ROWS, [leadRole], [leadRow], SYSTEM_ROWS, [leadRole]];
    await repo.setPersonAccess(SUPER, 'lead-1', { accessRoleId: 'r-lead', keys: ['mis.view', 'receivables.view'] });
    expect(updates[0]).toMatchObject({ accessRoleId: null, accessAdded: ['receivables.view'], accessRemoved: [] });
  });

  it('keeps system role names and refuses to delete a system role', async () => {
    results = [[{ ...leadRole, createdAt: new Date() }]];
    await expect(repo.updateAccessRole(ADMIN, 'r-lead', { name: 'Leads' })).rejects.toThrow('cannot be renamed');
    results = [[leadRole]];
    await expect(repo.deleteAccessRole(ADMIN, 'r-lead')).rejects.toThrow('cannot be deleted');
    expect(deletes).toHaveLength(0);
  });

  it('refuses to delete a custom role while people use it', async () => {
    results = [[{ ...leadRole, id: 'r-mis', systemKey: null, name: 'MIS viewer' }], [{ n: 2 }]];
    await expect(repo.deleteAccessRole(ADMIN, 'r-mis')).rejects.toMatchObject({ status: 409 });
    expect(deletes).toHaveLength(0);
  });

  it('refuses a custom role named like a system role, or with keys the admin lacks', async () => {
    await expect(repo.createAccessRole(ADMIN, { name: 'manager', keys: [] })).rejects.toMatchObject({ status: 409 });
    results = [[]];
    await expect(repo.createAccessRole(ADMIN, { name: 'MIS viewer', keys: ['receivables.view'] })).rejects.toMatchObject({ status: 403 });
    expect(inserts).toHaveLength(0);
  });
});

describe('owner powers (docs/specs/access-control/ONE-APP.md)', () => {
  const adminRole = { ...leadRole, id: 'r-admin', name: 'Admin', systemKey: 'admin', createdAt: new Date() };

  it('lets only the super admin change the Admin role', async () => {
    results = [[adminRole]];
    await expect(repo.updateAccessRole(ADMIN, 'r-admin', { keys: [] })).rejects.toMatchObject({ status: 403 });
    expect(updates).toHaveLength(0);
  });

  it("lets only the super admin change another admin's boxes", async () => {
    const otherAdmin = { ...leadRow, id: 'admin-2', role: 'admin' };
    results = [[otherAdmin]];
    await expect(repo.setPersonAccess(ADMIN, 'admin-2', { accessRoleId: 'r-admin' })).rejects.toMatchObject({ status: 403 });
    expect(updates).toHaveLength(0);
  });

  it('refuses owner actions to a firm admin', async () => {
    await expect(repo.listSuperAdmins(ADMIN)).rejects.toMatchObject({ status: 403 });
    await expect(repo.promoteToSuperAdmin(ADMIN, 'admin-2')).rejects.toMatchObject({ status: 403 });
    await expect(repo.stepDownFromSuperAdmin(ADMIN)).rejects.toMatchObject({ status: 403 });
    expect(updates).toHaveLength(0);
  });

  it('promotes only an active firm admin', async () => {
    results = [[{ id: 'lead-1', name: 'Lead', email: 'l@x', role: 'intern', status: 'active' }]];
    await expect(repo.promoteToSuperAdmin(SUPER, 'lead-1')).rejects.toThrow('Only an active admin');
    results = [[{ id: 'admin-2', name: 'Krish', email: 'k@x', role: 'admin', status: 'active' }]];
    await expect(repo.promoteToSuperAdmin(SUPER, 'admin-2')).resolves.toMatchObject({ userId: 'admin-2', name: 'Krish' });
    expect(updates[0]).toMatchObject({ role: 'super_admin' });
  });

  it('keeps at least one super admin', async () => {
    results = [[{ n: 0 }]];
    await expect(repo.stepDownFromSuperAdmin(SUPER)).rejects.toMatchObject({ status: 409 });
    expect(updates).toHaveLength(0);
    results = [[{ n: 1 }]];
    await repo.stepDownFromSuperAdmin(SUPER);
    expect(updates[0]).toMatchObject({ role: 'admin', accessRoleId: null });
  });
});

describe('the Client role (ONE-APP.md, P6)', () => {
  const clientRow = { id: 'r-client', name: 'Client', systemKey: 'client', keys: ['portal.ids'], description: null, createdAt: new Date(), updatedAt: new Date() };

  it('day one: no row means every card is on (null)', async () => {
    results = [[]];
    expect(await repo.clientRoleKeys()).toBeNull();
  });

  it('reads the saved cards, known keys only', async () => {
    results = [[{ keys: ['portal.messages', 'mis.view', 'portal.ids'] }]];
    expect(await repo.clientRoleKeys()).toEqual(['portal.ids', 'portal.messages']);
  });

  it('only firm admins save it, and only known card keys are kept', async () => {
    await expect(repo.setClientRoleKeys({ ...ADMIN, role: 'manager' }, ['portal.ids'])).rejects.toMatchObject({ status: 403 });
    results = [[clientRow]];
    expect(await repo.setClientRoleKeys(ADMIN, ['portal.ids', 'mis.view'])).toEqual(['portal.ids']);
    expect(updates[0]).toMatchObject({ keys: ['portal.ids'] });
  });

  it('creates the row on the first save', async () => {
    results = [[], []];
    await repo.setClientRoleKeys(SUPER, ['portal.messages']);
    expect(inserts[0]).toMatchObject({ name: 'Client', systemKey: 'client', keys: ['portal.messages'] });
  });

  it('is never listed, edited or given as a staff role', async () => {
    results = [SYSTEM_ROWS, [clientRow, leadRole], []];
    expect((await repo.listAccessRoles(ADMIN)).map((r) => r.id)).toEqual(['r-lead']);
    results = [[clientRow]];
    await expect(repo.updateAccessRole(ADMIN, 'r-client', { keys: [] })).rejects.toMatchObject({ status: 400 });
    results = [[leadRow], [leadRow], SYSTEM_ROWS, [leadRole], SYSTEM_ROWS, [clientRow]];
    await expect(repo.setPersonAccess(ADMIN, 'lead-1', { accessRoleId: 'r-client' })).rejects.toMatchObject({ status: 400 });
  });
});
