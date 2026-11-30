import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

vi.mock('server-only', () => ({}));
vi.mock('@/db/client', async () => (await import('./test-db')).dbModule);

const repo = await import('./index');
const { calls, resetDb, state } = await import('./test-db');

const BOOK = '11111111-1111-4111-8111-111111111111';
const USER = '99999999-9999-4999-8999-999999999999';
const ctx = (role: AuthContext['role']): AuthContext => ({ userId: `user-${role}`, email: 'x', name: 'X', role });
const book = (managerUserId: string) => ({ id: BOOK, orgName: 'Acme', managerUserId, engagementId: null, currency: 'INR', firstMonth: null, settings: {}, createdBy: null, createdAt: new Date(), updatedAt: new Date() });

beforeEach(() => resetDb());

describe('the MIS team manages every book, whatever the role', () => {
  it("a team member who is a project lead manages someone else's book", async () => {
    state.results = [[book('someone-else')], [{ userId: 'user-intern' }]];
    expect(await repo.scopedBook(ctx('intern'), BOOK)).toMatchObject({ manages: true });
  });

  it('lists every book and may start one', async () => {
    state.results = [[{ userId: 'user-manager' }], [{ id: BOOK, orgName: 'Acme' }]];
    expect(await repo.listMyBooks(ctx('manager'))).toEqual([{ id: BOOK, orgName: 'Acme' }]);
    state.results = [[{ userId: 'user-intern' }], [book('user-intern')]];
    await repo.createBook(ctx('intern'), { orgName: 'Beta' });
    expect(calls.find((c) => c.op === 'insert')!.values).toMatchObject({ orgName: 'Beta', managerUserId: 'user-intern' });
  });

  it('a client is refused before any query, team or not', async () => {
    await expect(repo.scopedBook(ctx('client'), BOOK)).rejects.toMatchObject({ status: 404 });
    expect(calls).toHaveLength(0);
  });
});

describe('team list (admins only)', () => {
  it('only a firm-wide admin changes it', async () => {
    await expect(repo.addMisTeamMember(ctx('manager'), 'a@sbc.example')).rejects.toMatchObject({ status: 403, code: 'admin_only' });
    await expect(repo.listMisTeam(ctx('intern'))).rejects.toMatchObject({ status: 403 });
    expect(calls).toHaveLength(0);
  });

  it('adds a staff login by email, case-insensitive; refuses an unknown email and a client', async () => {
    state.results = [[{ id: USER, name: 'A Person', email: 'a@sbc.example', role: 'intern' }], [{ createdAt: new Date() }]];
    expect(await repo.addMisTeamMember(ctx('admin'), ' A@SBC.example ')).toMatchObject({ userId: USER, role: 'intern' });
    expect(calls.find((c) => c.op === 'insert')!.values).toEqual({ userId: USER, addedBy: 'user-admin' });
    state.results = [[]];
    await expect(repo.addMisTeamMember(ctx('admin'), 'nobody@sbc.example')).rejects.toMatchObject({ status: 400, code: 'no_account' });
    state.results = [[{ id: USER, name: 'C', email: 'c@client.example', role: 'client' }]];
    await expect(repo.addMisTeamMember(ctx('super_admin'), 'c@client.example')).rejects.toMatchObject({ code: 'not_staff' });
  });

  it('removes a member', async () => {
    await repo.removeMisTeamMember(ctx('admin'), USER);
    expect(calls.map((c) => c.op)).toEqual(['delete']);
  });
});
