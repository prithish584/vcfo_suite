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

vi.mock('@/db/client', () => {
  const d: Record<string, unknown> = {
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
  };
  d.transaction = (fn: (tx: unknown) => Promise<unknown>) => fn(d);
  return { db: d };
});
const recordAuditEvent = vi.fn();
vi.mock('@/db/repositories/audit-events', () => ({ recordAuditEvent: (...a: unknown[]) => recordAuditEvent(...a) }));
const createNotificationsForUsers = vi.fn(async () => []);
vi.mock('@/db/repositories/notifications', () => ({ createNotificationsForUsers: (...a: unknown[]) => createNotificationsForUsers(...(a as [])) }));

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
  recordAuditEvent.mockReset();
  createNotificationsForUsers.mockClear();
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
    // loadPerson, then the wanted role (system rows, role), then the current role (system rows, role).
    results = [[leadRow], SYSTEM_ROWS, [leadRole], SYSTEM_ROWS, [leadRole]];
    await expect(repo.setPersonAccess(ADMIN, 'lead-1', { accessRoleId: 'r-lead', keys: ['mis.view', 'receivables.view'] })).rejects.toMatchObject({
      status: 403,
    });
    expect(updates).toHaveLength(0);
  });

  it('lets the super admin give any box and stores only the difference', async () => {
    results = [[leadRow], SYSTEM_ROWS, [leadRole], SYSTEM_ROWS, [leadRole], [leadRow], SYSTEM_ROWS, [leadRole], []];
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

  it('refuses to delete a custom profile in use when no move target is given', async () => {
    results = [[{ ...leadRole, id: 'r-mis', systemKey: null, name: 'MIS viewer' }], [{ id: 'p1' }, { id: 'p2' }]];
    await expect(repo.deleteAccessRole(ADMIN, 'r-mis')).rejects.toMatchObject({ status: 409 });
    expect(deletes).toHaveLength(0);
  });

  it('lets only the super admin move people off a profile before deleting it', async () => {
    results = [[{ ...leadRole, id: 'r-mis', systemKey: null, name: 'MIS viewer' }], [{ id: 'p1' }]];
    await expect(repo.deleteAccessRole(ADMIN, 'r-mis', { moveTo: 'default' })).rejects.toMatchObject({ status: 403 });
    expect(updates).toHaveLength(0);
    expect(deletes).toHaveLength(0);
  });

  it('moves people to their role default, deletes the profile and audits each person', async () => {
    results = [[{ ...leadRole, id: 'r-mis', systemKey: null, name: 'MIS viewer' }], [{ id: 'p1' }, { id: 'p2' }]];
    await expect(repo.deleteAccessRole(SUPER, 'r-mis', { moveTo: 'default' })).resolves.toEqual({ moved: 2 });
    expect(updates[0]).toEqual({ accessRoleId: null });
    expect(deletes).toHaveLength(1);
    expect(recordAuditEvent.mock.calls[0][1]).toMatchObject({ metadata: { roleId: 'r-mis', movedTo: null, movedUserIds: ['p1', 'p2'] } });
  });

  it('moves people to another custom profile', async () => {
    const target = { ...leadRole, id: '7c9e6679-7425-40de-944b-e07fc1f90ae7', systemKey: null, name: 'MIS lead' };
    results = [[{ ...leadRole, id: 'r-mis', systemKey: null, name: 'MIS viewer' }], [{ id: 'p1' }], [target]];
    await repo.deleteAccessRole(SUPER, 'r-mis', { moveTo: target.id });
    expect(updates[0]).toEqual({ accessRoleId: target.id });
    expect(deletes).toHaveLength(1);
  });

  it('deletes an unused custom profile without a move target', async () => {
    results = [[{ ...leadRole, id: 'r-mis', systemKey: null, name: 'MIS viewer' }], []];
    await expect(repo.deleteAccessRole(ADMIN, 'r-mis')).resolves.toEqual({ moved: 0 });
    expect(updates).toHaveLength(0);
    expect(deletes).toHaveLength(1);
  });

  it('refuses a custom role named like a system role, or with keys the admin lacks', async () => {
    await expect(repo.createAccessRole(ADMIN, { name: 'manager', keys: [] })).rejects.toMatchObject({ status: 409 });
    results = [[]];
    await expect(repo.createAccessRole(ADMIN, { name: 'MIS viewer', keys: ['receivables.view'] })).rejects.toMatchObject({ status: 403 });
    expect(inserts).toHaveLength(0);
  });
});

/* ---------------- Roles plus (owner Q4) ---------------- */

const ENG_A = '0b8d1c3e-0000-4000-8000-00000000000a';
const ENG_B = '0b8d1c3e-0000-4000-8000-00000000000b';
const adminRow = { ...leadRow, id: 'adm-2', role: 'admin' };
const adminRole = { ...leadRole, id: 'r-admin', name: 'Admin', systemKey: 'admin' };
const mgrRow = { ...leadRow, id: 'mgr-1', role: 'manager' };
const mgrRole = { ...leadRole, id: 'r-mgr', name: 'Manager', systemKey: 'manager', keys: [] as string[] };
const payload = { accessRoleId: 'r-lead', roleName: 'Project lead', keys: ['mis.view'], clientIds: [ENG_A], gained: [], lost: [], clientsBefore: null };
const pendingReq = { id: 'req-1', targetUserId: 'lead-1', requestedBy: 'admin-1', kind: 'set', cloneFrom: null, payload, status: 'pending', note: null, createdAt: new Date(), decidedAt: null };

describe('approval step for access changes', () => {
  it("holds a firm admin's change for the super admin and tells them in the bell", async () => {
    results = [[leadRow], SYSTEM_ROWS, [leadRole], SYSTEM_ROWS, [leadRole], [{ id: ENG_A }], [{ id: 'super-1' }], [leadRow], SYSTEM_ROWS, [leadRole], [pendingReq], []];
    const out = await repo.setPersonAccess(ADMIN, 'lead-1', { accessRoleId: 'r-lead', keys: ['mis.view'], clientIds: [ENG_A, ENG_B] });
    // No profile write: only the older waiting request is marked replaced.
    expect(updates).toEqual([expect.objectContaining({ status: 'replaced' })]);
    expect(inserts[0]).toMatchObject({ targetUserId: 'lead-1', requestedBy: 'admin-1', payload: { clientIds: [ENG_A] } });
    expect(createNotificationsForUsers).toHaveBeenCalledWith([expect.objectContaining({ userId: 'super-1', kind: 'access.change' })]);
    expect(recordAuditEvent).toHaveBeenCalledWith(ADMIN, expect.objectContaining({ action: 'access.person.request' }));
    expect(out.pending?.id).toBe('req-1');
  });

  it('lets only the super admin decide, never on their own request, and only once', async () => {
    await expect(repo.decideAccessChange(ADMIN, 'req-1', 'approve')).rejects.toMatchObject({ status: 403 });
    results = [[{ ...pendingReq, requestedBy: 'super-1' }]];
    await expect(repo.decideAccessChange(SUPER, 'req-1', 'approve')).rejects.toMatchObject({ status: 403 });
    results = [[{ ...pendingReq, status: 'approved' }]];
    await expect(repo.decideAccessChange(SUPER, 'req-1', 'approve')).rejects.toMatchObject({ status: 409 });
    expect(updates).toHaveLength(0);
  });

  it('applies the change as asked when the super admin approves', async () => {
    results = [[pendingReq], [leadRow], SYSTEM_ROWS, [leadRole], SYSTEM_ROWS, [leadRole], [{ id: ENG_A }], [pendingReq], []];
    await repo.decideAccessChange(SUPER, 'req-1', 'approve');
    expect(updates[0]).toMatchObject({ accessRoleId: null, accessClientIds: [ENG_A] });
    expect(updates[1]).toMatchObject({ status: 'approved', decidedBy: 'super-1' });
    expect(createNotificationsForUsers).toHaveBeenCalledWith([expect.objectContaining({ userId: 'admin-1', title: 'Access change approved' })]);
  });

  it('changes nothing on a reject', async () => {
    results = [[pendingReq], [pendingReq], []];
    await repo.decideAccessChange(SUPER, 'req-1', 'reject', 'Not now');
    expect(updates).toEqual([expect.objectContaining({ status: 'rejected', note: 'Not now' })]);
  });
});

describe('client limit', () => {
  it('refuses a limit for a whole-firm person', async () => {
    results = [[adminRow], SYSTEM_ROWS, [adminRole], SYSTEM_ROWS, [adminRole]];
    await expect(repo.setPersonAccess(SUPER, 'adm-2', { accessRoleId: 'r-admin', clientIds: [ENG_A] })).rejects.toThrow('whole-firm');
    expect(updates).toHaveLength(0);
  });

  it('keeps only live clients and clears with null', async () => {
    results = [[leadRow], SYSTEM_ROWS, [leadRole], SYSTEM_ROWS, [leadRole], [{ id: ENG_B }], [leadRow], SYSTEM_ROWS, [leadRole], []];
    await repo.setPersonAccess(SUPER, 'lead-1', { accessRoleId: 'r-lead', clientIds: [ENG_A, ENG_B, ENG_B] });
    expect(updates[0]).toMatchObject({ accessClientIds: [ENG_B] });
    updates.length = 0;
    results = [[{ ...leadRow, clientIds: [ENG_B] }], SYSTEM_ROWS, [leadRole], SYSTEM_ROWS, [leadRole], [leadRow], SYSTEM_ROWS, [leadRole], []];
    await repo.setPersonAccess(SUPER, 'lead-1', { accessRoleId: 'r-lead', clientIds: null });
    expect(updates[0]).toMatchObject({ accessClientIds: null });
  });
});

describe('clone a person', () => {
  it("copies boxes across levels onto the target level's system role", async () => {
    results = [
      [{ ...leadRow, clientIds: [ENG_A] }], SYSTEM_ROWS, [leadRole], [], // the source
      [mgrRow], [{ systemKey: 'intern' }], SYSTEM_ROWS, [mgrRole], // the target and its system role
      [mgrRow], SYSTEM_ROWS, [mgrRole], SYSTEM_ROWS, [mgrRole], [{ id: ENG_A }], // the plan
      [mgrRow], SYSTEM_ROWS, [mgrRole], [], // the answer
    ];
    await repo.clonePersonAccess(SUPER, 'mgr-1', 'lead-1');
    expect(updates[0]).toMatchObject({ accessRoleId: null, accessAdded: ['mis.view'], accessClientIds: [ENG_A] });
    expect(recordAuditEvent).toHaveBeenCalledWith(SUPER, expect.objectContaining({ metadata: expect.objectContaining({ clonedFrom: 'lead-1' }) }));
  });

  it('refuses copying a person onto themselves', async () => {
    await expect(repo.clonePersonAccess(SUPER, 'lead-1', 'lead-1')).rejects.toThrow('another person');
  });
});

describe('view as', () => {
  it('lets a firm admin view a lead, audited', async () => {
    results = [[{ ...leadRow, status: 'active' }]];
    await expect(repo.startViewAs(ADMIN, 'lead-1')).resolves.toMatchObject({ userId: 'lead-1', role: 'intern' });
    expect(recordAuditEvent).toHaveBeenCalledWith(ADMIN, expect.objectContaining({ action: 'access.view_as.start' }));
  });

  it('refuses another admin, the super admin, oneself, a second view and anyone below admin', async () => {
    results = [[{ ...adminRow, status: 'active' }]];
    await expect(repo.startViewAs(ADMIN, 'adm-2')).rejects.toMatchObject({ status: 403 });
    results = [[{ ...leadRow, id: 'super-1', role: 'super_admin', status: 'active' }]];
    await expect(repo.startViewAs(ADMIN, 'super-1')).rejects.toMatchObject({ status: 403 });
    await expect(repo.startViewAs(ADMIN, ADMIN.userId)).rejects.toThrow('someone else');
    await expect(repo.startViewAs({ ...ADMIN, viewAs: { userId: 'x', name: 'X', email: 'x', role: 'admin' } }, 'lead-1')).rejects.toMatchObject({ status: 409 });
    await expect(repo.startViewAs({ ...ADMIN, role: 'manager' }, 'lead-1')).rejects.toMatchObject({ status: 403 });
    expect(recordAuditEvent).not.toHaveBeenCalled();
  });

  it('refuses a disabled person', async () => {
    results = [[{ ...leadRow, status: 'disabled' }]];
    await expect(repo.startViewAs(SUPER, 'lead-1')).rejects.toMatchObject({ status: 404 });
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
    results = [[leadRow], SYSTEM_ROWS, [clientRow]];
    await expect(repo.setPersonAccess(ADMIN, 'lead-1', { accessRoleId: 'r-client' })).rejects.toMatchObject({ status: 400 });
  });
});
