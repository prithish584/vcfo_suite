// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The late entries routes (owner, 7 Dec 2026): read and ask on a month, decide on a request. */

const guard = vi.fn();
vi.mock('@/auth/guards', () => ({ requireAnyRole: () => guard() }));
const repo = { getLateEntries: vi.fn(), requestLateApproval: vi.fn(), decideLateRequest: vi.fn() };
vi.mock('@/db/repositories/mis', async () => {
  const { MisError } = await vi.importActual<typeof import('@/db/repositories/mis/shared')>('@/db/repositories/mis/shared');
  return { ...repo, MisError };
});
vi.mock('server-only', () => ({}));

const late = await import('../../app/api/mis/books/[id]/months/[month]/late/route');
const decide = await import('../../app/api/mis/late-requests/[id]/route');
const { MisError } = await import('@/db/repositories/mis/shared');
const ctx = { userId: 'u1', role: 'intern', email: 'x', name: 'X' };
const params = { params: Promise.resolve({ id: 'b1', month: '2026-12' }) };
const json = (body: unknown, method = 'POST') => new Request('http://x', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  guard.mockResolvedValue({ ok: true, ctx });
});

describe('late entries routes', () => {
  it('reads the month’s late entries', async () => {
    repo.getLateEntries.mockResolvedValue({ month: '2026-12', items: [] });
    const res = await late.GET(new Request('http://x'), params);
    expect(res.status).toBe(200);
    expect(repo.getLateEntries).toHaveBeenCalledWith(ctx, 'b1', '2026-12');
  });

  it('asks for approval with the chosen items and the reason, and needs at least one item', async () => {
    repo.requestLateApproval.mockResolvedValue({ id: 'r1' });
    const res = await late.POST(json({ keys: ['head:rent'], reason: 'Bill came on the 8th' }), params);
    expect(res.status).toBe(201);
    expect(repo.requestLateApproval).toHaveBeenCalledWith(ctx, 'b1', '2026-12', ['head:rent'], 'Bill came on the 8th');
    expect((await late.POST(json({ keys: [], reason: 'x' }), params)).status).toBe(400);
  });

  it('passes the repository’s refusals through', async () => {
    repo.requestLateApproval.mockRejectedValue(new MisError(409, 'not_closed'));
    const res = await late.POST(json({ keys: ['head:rent'], reason: 'x' }), params);
    expect([res.status, (await res.json()).error]).toEqual([409, 'not_closed']);
  });

  it('decides a request item by item, and refuses anyone who is not an admin', async () => {
    repo.decideLateRequest.mockResolvedValue({ id: 'r1' });
    const p = { params: Promise.resolve({ id: 'r1' }) };
    expect((await decide.PATCH(json({ decisions: { 'head:rent': 'approved' } }, 'PATCH'), p)).status).toBe(200);
    expect(repo.decideLateRequest).toHaveBeenCalledWith(ctx, 'r1', { 'head:rent': 'approved' });
    expect((await decide.PATCH(json({ decisions: { 'head:rent': 'maybe' } }, 'PATCH'), p)).status).toBe(400);
    repo.decideLateRequest.mockRejectedValue(new MisError(403, 'admin_only'));
    expect((await decide.PATCH(json({ decisions: {} }, 'PATCH'), p)).status).toBe(403);
  });
});
