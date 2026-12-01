// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const guard = vi.fn();
vi.mock('@/auth/guards', () => ({ requireAnyRole: () => guard() }));
vi.mock('server-only', () => ({}));
const sync = vi.fn();
vi.mock('@/lib/mis/sources/zoho', () => ({ syncTimesheetFromZoho: (...a: unknown[]) => sync(...a) }));
vi.mock('@/db/repositories/mis', async () => {
  const { MisError } = await vi.importActual<typeof import('@/db/repositories/mis/shared')>('@/db/repositories/mis/shared');
  return { MisError };
});

const route = await import('../../app/api/mis/books/[id]/months/[month]/zoho-sync/route');
const { MisError } = await import('@/db/repositories/mis/shared');
const ctx = { userId: 'u1', role: 'manager', email: 'x', name: 'X' };
const params = { params: Promise.resolve({ id: 'b1', month: '2026-04' }) };

beforeEach(() => {
  vi.clearAllMocks();
  guard.mockResolvedValue({ ok: true, ctx });
});

describe('POST zoho-sync', () => {
  it('stages the sheet and answers 201', async () => {
    sync.mockResolvedValue({ month: '2026-04', upload: { id: 'u9' } });
    const res = await route.POST(new Request('http://x', { method: 'POST' }), params);
    expect(res.status).toBe(201);
    expect(sync).toHaveBeenCalledWith(ctx, 'b1', '2026-04');
  });

  it('answers 409 zoho_not_set_up, and 400 for a bad month', async () => {
    sync.mockRejectedValueOnce(new MisError(409, 'zoho_not_set_up'));
    const res = await route.POST(new Request('http://x', { method: 'POST' }), params);
    expect([res.status, (await res.json()).error]).toEqual([409, 'zoho_not_set_up']);
    expect((await route.POST(new Request('http://x', { method: 'POST' }), { params: Promise.resolve({ id: 'b1', month: 'April' }) })).status).toBe(400);
  });
});
