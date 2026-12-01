// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const guard = vi.fn();
vi.mock('@/auth/guards', () => ({ requireAnyRole: () => guard() }));
const repo = { listMisTeam: vi.fn(), addMisTeamMember: vi.fn(), removeMisTeamMember: vi.fn() };
vi.mock('@/db/repositories/mis', async () => {
  const { MisError } = await vi.importActual<typeof import('@/db/repositories/mis/shared')>('@/db/repositories/mis/shared');
  return { ...repo, MisError };
});
vi.mock('server-only', () => ({}));

const team = await import('../../app/api/mis/team/route');
const { MisError } = await import('@/db/repositories/mis/shared');
const ctx = { userId: 'u1', role: 'admin', email: 'x', name: 'X' };
const USER = '99999999-9999-4999-8999-999999999999';

beforeEach(() => {
  vi.clearAllMocks();
  guard.mockResolvedValue({ ok: true, ctx });
});

describe('/api/mis/team', () => {
  it('lists, adds and removes', async () => {
    repo.listMisTeam.mockResolvedValue([{ userId: USER }]);
    expect(await (await team.GET()).json()).toEqual({ members: [{ userId: USER }] });
    repo.addMisTeamMember.mockResolvedValue({ userId: USER });
    const added = await team.POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ email: 'a@sbc.example' }) }));
    expect(added.status).toBe(201);
    expect(repo.addMisTeamMember).toHaveBeenCalledWith(ctx, 'a@sbc.example');
    await team.DELETE(new Request(`http://x?user=${USER}`, { method: 'DELETE' }));
    expect(repo.removeMisTeamMember).toHaveBeenCalledWith(ctx, USER);
  });

  it('passes on no_account and admin_only', async () => {
    repo.addMisTeamMember.mockRejectedValueOnce(new MisError(400, 'no_account'));
    const res = await team.POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ email: 'n@sbc.example' }) }));
    expect([res.status, (await res.json()).error]).toEqual([400, 'no_account']);
    repo.listMisTeam.mockRejectedValueOnce(new MisError(403, 'admin_only'));
    expect((await team.GET()).status).toBe(403);
  });
});
