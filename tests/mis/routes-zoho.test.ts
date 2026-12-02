// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const guard = vi.fn();
vi.mock('@/auth/guards', () => ({ requireAnyRole: () => guard() }));
const repo = { getMisZoho: vi.fn(), setMisZohoOrg: vi.fn(), syncMisFromZoho: vi.fn() };
vi.mock('@/db/repositories/mis', async () => {
  const { MisError } = await vi.importActual<typeof import('@/db/repositories/mis/shared')>('@/db/repositories/mis/shared');
  return { ...repo, MisError };
});
vi.mock('server-only', () => ({}));

const zohoRoute = await import('../../app/api/mis/books/[id]/zoho/route');
const syncRoute = await import('../../app/api/mis/books/[id]/months/[month]/zoho-sync/route');
const { MisError } = await import('@/db/repositories/mis/shared');

const ctx = { userId: 'u1', role: 'manager', email: 'x', name: 'X' };
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const monthParams = (id: string, month: string) => ({ params: Promise.resolve({ id, month }) });
const req = (method: string, body?: unknown) =>
  new Request('http://x/api/mis/books/b1/zoho', { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const state = { configured: true, connected: true, orgId: null, orgName: null, orgs: [{ id: 'org-1', name: 'Client One Books' }], canChoose: true };

beforeEach(() => {
  vi.clearAllMocks();
  guard.mockResolvedValue({ ok: true, ctx });
});

describe('GET and PUT /api/mis/books/:id/zoho', () => {
  it("answers the book's Zoho state as it is", async () => {
    repo.getMisZoho.mockResolvedValue(state);
    const res = await zohoRoute.GET(req('GET'), params('b1'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(state);
    expect(repo.getMisZoho).toHaveBeenCalledWith(ctx, 'b1');
  });

  it('chooses an organisation, or clears it with null', async () => {
    repo.setMisZohoOrg.mockResolvedValue({ ...state, orgId: 'org-1' });
    expect((await zohoRoute.PUT(req('PUT', { orgId: 'org-1' }), params('b1'))).status).toBe(200);
    expect(repo.setMisZohoOrg).toHaveBeenLastCalledWith(ctx, 'b1', 'org-1');
    await zohoRoute.PUT(req('PUT', { orgId: null }), params('b1'));
    expect(repo.setMisZohoOrg).toHaveBeenLastCalledWith(ctx, 'b1', null);
  });

  it('refuses a body without orgId before the repository, and passes coded refusals through', async () => {
    expect((await zohoRoute.PUT(req('PUT', {}), params('b1'))).status).toBe(400);
    expect(repo.setMisZohoOrg).not.toHaveBeenCalled();
    repo.setMisZohoOrg.mockRejectedValue(new MisError(403, 'manager_only'));
    const res = await zohoRoute.PUT(req('PUT', { orgId: 'org-1' }), params('b1'));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'manager_only' });
  });

  it('keeps out a role that cannot open MIS', async () => {
    guard.mockResolvedValue({ ok: false, status: 403, error: 'Forbidden' });
    expect((await zohoRoute.GET(req('GET'), params('b1'))).status).toBe(403);
    expect(repo.getMisZoho).not.toHaveBeenCalled();
  });
});

describe('POST /api/mis/books/:id/months/:month/zoho-sync', () => {
  it('stages client revenue and answers 201 with the staged upload', async () => {
    repo.syncMisFromZoho.mockResolvedValue({ month: '2026-10', upload: { id: 'up1', kind: 'sales' } });
    const res = await syncRoute.POST(req('POST', { what: 'sales' }), monthParams('b1', '2026-10'));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ month: '2026-10', upload: { id: 'up1', kind: 'sales' } });
    expect(repo.syncMisFromZoho).toHaveBeenCalledWith(ctx, 'b1', '2026-10', 'sales');
  });

  it('refuses a bad what or month before the repository', async () => {
    const bad = await syncRoute.POST(req('POST', { what: 'pl' }), monthParams('b1', '2026-10'));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: 'bad_what' });
    const month = await syncRoute.POST(req('POST', { what: 'sales' }), monthParams('b1', '26-10'));
    expect(await month.json()).toEqual({ error: 'bad_month' });
    expect(repo.syncMisFromZoho).not.toHaveBeenCalled();
  });

  it('answers the coded refusals with their status: tb not available, not connected, read failed', async () => {
    for (const [status, code] of [
      [409, 'zoho_tb_not_available'],
      [409, 'zoho_not_connected'],
      [502, 'zoho_read_failed'],
    ] as const) {
      repo.syncMisFromZoho.mockRejectedValueOnce(new MisError(status, code));
      const res = await syncRoute.POST(req('POST', { what: 'tb' }), monthParams('b1', '2026-10'));
      expect(res.status).toBe(status);
      expect(await res.json()).toEqual({ error: code });
    }
  });
});
