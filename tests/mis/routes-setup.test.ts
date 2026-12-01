// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const guard = vi.fn();
vi.mock('@/auth/guards', () => ({ requireAnyRole: () => guard() }));
const repo = {
  columnsOf: vi.fn(),
  getLedgerMap: vi.fn(),
  listReportHeads: vi.fn(),
  listServiceLines: vi.fn(),
  saveReportHeads: vi.fn(),
  saveServiceLines: vi.fn(),
};
vi.mock('@/db/repositories/mis', async () => {
  const { MisError } = await vi.importActual<typeof import('@/db/repositories/mis/shared')>('@/db/repositories/mis/shared');
  return { ...repo, MisError };
});
vi.mock('server-only', () => ({}));

const { MisError } = await import('@/db/repositories/mis/shared');
const setup = await import('../../app/api/mis/books/[id]/setup/route');

const ctx = { userId: 'u1', role: 'manager', email: 'x', name: 'X' };
const p = { params: Promise.resolve({ id: 'b1' }) };
const put = (b: unknown) => new Request('http://x', { method: 'PUT', body: JSON.stringify(b), headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  vi.clearAllMocks();
  guard.mockResolvedValue({ ok: true, ctx });
});

describe('PUT /api/mis/books/:id/setup (the Service lines dialog)', () => {
  it('saves the lines with their full names, kinds and order', async () => {
    const lines = [
      { code: 'TA', name: 'Talent Acquisition', kind: 'line', sort: 0 },
      { code: 'CORP', name: 'Corporate', kind: 'overhead_pool', sort: 1 },
    ];
    repo.saveServiceLines.mockResolvedValue(lines.map((l, i) => ({ id: `l${i}`, ...l })));
    const res = await setup.PUT(put({ serviceLines: lines }), p);
    expect(res.status).toBe(200);
    expect(repo.saveServiceLines).toHaveBeenCalledWith(ctx, 'b1', lines);
    expect(repo.saveReportHeads).not.toHaveBeenCalled();
    expect((await res.json()).serviceLines).toHaveLength(2);
  });

  it('passes on the repository refusing a duplicate code', async () => {
    repo.saveServiceLines.mockRejectedValue(new MisError(400, 'duplicate_service_line'));
    const res = await setup.PUT(put({ serviceLines: [{ code: 'TA', name: 'A', kind: 'line', sort: 0 }, { code: 'ta', name: 'B', kind: 'line', sort: 1 }] }), p);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'duplicate_service_line' });
  });

  it('refuses a line with no code or an unknown kind before the repository', async () => {
    const res = await setup.PUT(put({ serviceLines: [{ code: '', kind: 'other', sort: 0 }] }), p);
    expect(res.status).toBe(400);
    expect(repo.saveServiceLines).not.toHaveBeenCalled();
  });
});
