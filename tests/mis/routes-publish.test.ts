// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const guard = vi.fn();
vi.mock('@/auth/guards', () => ({ requireAnyRole: () => guard() }));
const repo = { publishMonth: vi.fn(), listVersions: vi.fn(), getVersion: vi.fn() };
vi.mock('@/db/repositories/mis', async () => {
  const { MisError } = await vi.importActual<typeof import('@/db/repositories/mis/shared')>('@/db/repositories/mis/shared');
  return { ...repo, MisError };
});
vi.mock('server-only', () => ({}));

const publish = await import('../../app/api/mis/books/[id]/months/[month]/publish/route');
const versions = await import('../../app/api/mis/books/[id]/versions/route');
const { MisError } = await import('@/db/repositories/mis/shared');
const ctx = { userId: 'u1', role: 'manager', email: 'x', name: 'X' };

beforeEach(() => {
  vi.clearAllMocks();
  guard.mockResolvedValue({ ok: true, ctx });
});

describe('publish and versions routes', () => {
  it('publishes the month with the note and answers 201', async () => {
    repo.publishMonth.mockResolvedValue({ id: 'v1', seq: 1 });
    const res = await publish.POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ note: 'Final' }) }), { params: Promise.resolve({ id: 'b1', month: '2026-04' }) });
    expect(res.status).toBe(201);
    expect(repo.publishMonth).toHaveBeenCalledWith(ctx, 'b1', '2026-04', 'Final');
  });

  it('a failing check is 409 checks_failing', async () => {
    repo.publishMonth.mockRejectedValue(new MisError(409, 'checks_failing'));
    const res = await publish.POST(new Request('http://x', { method: 'POST', body: '{}' }), { params: Promise.resolve({ id: 'b1', month: '2026-04' }) });
    expect([res.status, (await res.json()).error]).toEqual([409, 'checks_failing']);
  });

  it('lists versions for a month', async () => {
    repo.listVersions.mockResolvedValue([{ id: 'v1' }]);
    const res = await versions.GET(new Request('http://x/api/mis/books/b1/versions?month=2026-04'), { params: Promise.resolve({ id: 'b1' }) });
    expect(await res.json()).toEqual({ versions: [{ id: 'v1' }] });
    expect(repo.listVersions).toHaveBeenCalledWith(ctx, 'b1', '2026-04');
  });
});
