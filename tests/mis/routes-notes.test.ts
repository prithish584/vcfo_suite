// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const guard = vi.fn();
vi.mock('@/auth/guards', () => ({ requireAnyRole: () => guard() }));
const repo = { listNotes: vi.fn(), createManualNote: vi.fn(), updateNote: vi.fn(), startNotesJob: vi.fn() };
vi.mock('@/db/repositories/mis', async () => {
  const { MisError } = await vi.importActual<typeof import('@/db/repositories/mis/shared')>('@/db/repositories/mis/shared');
  return { ...repo, MisError };
});
vi.mock('server-only', () => ({}));
const provider = vi.fn();
vi.mock('@/lib/ask/provider', () => ({ getAskProvider: () => provider() }));
const queue = vi.fn();
vi.mock('@/lib/mis/notes/run', () => ({ queueMisNotes: (...a: unknown[]) => queue(...a) }));

const notes = await import('../../app/api/mis/books/[id]/months/[month]/notes/route');
const generate = await import('../../app/api/mis/books/[id]/months/[month]/notes/generate/route');
const note = await import('../../app/api/mis/notes/[id]/route');
const { MisError } = await import('@/db/repositories/mis/shared');
const ctx = { userId: 'u1', role: 'manager', email: 'x', name: 'X' };
const params = { params: Promise.resolve({ id: 'b1', month: '2026-04' }) };
const post = (b: unknown) => new Request('http://x', { method: 'POST', body: JSON.stringify(b) });

beforeEach(() => {
  vi.clearAllMocks();
  guard.mockResolvedValue({ ok: true, ctx });
  provider.mockResolvedValue({ name: 'fake' });
  delete process.env.ASK_KILL_PATHS;
});

describe('notes routes', () => {
  it('lists notes with the job, and adds a hand-written note', async () => {
    repo.listNotes.mockResolvedValue({ notes: [], job: { status: 'running' } });
    expect(await (await notes.GET(new Request('http://x'), params)).json()).toEqual({ notes: [], job: { status: 'running' } });
    repo.createManualNote.mockResolvedValue({ id: 'n1' });
    const res = await notes.POST(post({ category: 'cash', flag: 'info', text: 'Cash is fine.' }), params);
    expect(res.status).toBe(201);
    expect(repo.createManualNote).toHaveBeenCalledWith(ctx, 'b1', '2026-04', { category: 'cash', flag: 'info', text: 'Cash is fine.' });
  });

  it('Generate queues the job with the options and answers 202', async () => {
    repo.startNotesJob.mockResolvedValue({ bookId: 'b1', monthId: 'm1', month: '2026-04' });
    queue.mockResolvedValue('queued');
    const res = await generate.POST(post({ tone: 'board', count: 3 }), params);
    expect(res.status).toBe(202);
    expect(queue).toHaveBeenCalledWith({ bookId: 'b1', monthId: 'm1', month: '2026-04', options: { tone: 'board', count: 3, focus: [] }, requestedBy: 'u1' });
  });

  it('Generate is 503 ai_unavailable with no model or the path off, and 409 while a run is going', async () => {
    provider.mockResolvedValue(null);
    expect((await generate.POST(post({}), params)).status).toBe(503);
    provider.mockResolvedValue({ name: 'fake' });
    process.env.ASK_KILL_PATHS = 'mis_notes';
    expect(await (await generate.POST(post({}), params)).json()).toEqual({ error: 'ai_unavailable' });
    delete process.env.ASK_KILL_PATHS;
    repo.startNotesJob.mockRejectedValue(new MisError(409, 'notes_running'));
    expect((await generate.POST(post({}), params)).status).toBe(409);
    expect(queue).not.toHaveBeenCalled();
  });

  it('accept, edit and drop go to the repository; an unchecked draft is 409', async () => {
    repo.updateNote.mockResolvedValue({ id: 'n1' });
    const p = { params: Promise.resolve({ id: 'n1' }) };
    await note.PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify({ action: 'edit', text: 'New words' }) }), p);
    expect(repo.updateNote).toHaveBeenCalledWith(ctx, 'n1', { action: 'edit', text: 'New words' });
    repo.updateNote.mockRejectedValue(new MisError(409, 'numbers_unchecked'));
    const res = await note.PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify({ action: 'accept' }) }), { params: Promise.resolve({ id: 'n1' }) });
    expect([res.status, (await res.json()).error]).toEqual([409, 'numbers_unchecked']);
    expect((await note.PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify({ action: 'nope' }) }), p)).status).toBe(400);
  });
});
