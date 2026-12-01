// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** /api/mis/books routes: the guard, body checks and error mapping. Access rules are the repository's. */

const guard = vi.fn();
vi.mock('@/auth/guards', () => ({ requireAnyRole: () => guard() }));
const repo = {
  canStartBook: vi.fn(),
  deleteBook: vi.fn(),
  listMyBooks: vi.fn(),
  createBook: vi.fn(),
  getDraftMonth: vi.fn(),
  updateBookSettings: vi.fn(),
};
vi.mock('@/db/repositories/mis', async () => {
  const { MisError } = await vi.importActual<typeof import('@/db/repositories/mis/shared')>('@/db/repositories/mis/shared');
  return { ...repo, MisError };
});
vi.mock('server-only', () => ({}));

const books = await import('../../app/api/mis/books/route');
const book = await import('../../app/api/mis/books/[id]/route');
const { MisError } = await import('@/db/repositories/mis/shared');

const ctx = { userId: 'u1', role: 'manager', email: 'x', name: 'X' };
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (body: unknown) => new Request('http://x/api/mis/books', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  vi.clearAllMocks();
  guard.mockResolvedValue({ ok: true, ctx });
});

describe('/api/mis/books', () => {
  it('a role outside MIS gets the guard’s answer and the repository is not called', async () => {
    guard.mockResolvedValue({ ok: false, status: 403, error: 'Forbidden' });
    const res = await books.GET();
    expect(res.status).toBe(403);
    expect(repo.listMyBooks).not.toHaveBeenCalled();
  });

  it('lists the books', async () => {
    repo.listMyBooks.mockResolvedValue([{ id: 'b1', orgName: 'Acme' }]);
    repo.canStartBook.mockResolvedValue(true);
    const res = await books.GET();
    expect(await res.json()).toEqual({ books: [{ id: 'b1', orgName: 'Acme' }], canStart: true, managesTeam: false });
    expect(repo.listMyBooks).toHaveBeenCalledWith(ctx);
  });

  it('creates a book and answers 201; a missing name is 400 before the repository', async () => {
    repo.createBook.mockResolvedValue({ id: 'b1' });
    expect((await books.POST(post({ orgName: 'Acme', firstMonth: '2026-04' }))).status).toBe(201);
    const bad = await books.POST(post({ orgName: '' }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: 'org_name_required' });
    expect(repo.createBook).toHaveBeenCalledTimes(1);
  });

  it("maps the repository's errors to their status and code", async () => {
    repo.createBook.mockRejectedValue(new MisError(403, 'manager_only'));
    const res = await books.POST(post({ orgName: 'Acme' }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'manager_only' });
  });
});

describe('/api/mis/books/:id', () => {
  it('needs a YYYY-MM month', async () => {
    const res = await book.GET(new Request('http://x/api/mis/books/b1?month=April'), params('b1'));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'bad_month' });
    expect(repo.getDraftMonth).not.toHaveBeenCalled();
  });

  it('answers the draft month', async () => {
    repo.getDraftMonth.mockResolvedValue({ monthId: 'm1' });
    const res = await book.GET(new Request('http://x/api/mis/books/b1?month=2026-04'), params('b1'));
    expect(await res.json()).toEqual({ monthId: 'm1' });
    expect(repo.getDraftMonth).toHaveBeenCalledWith(ctx, 'b1', '2026-04');
  });

  it('a not-found book is 404', async () => {
    repo.getDraftMonth.mockRejectedValue(new MisError(404, 'not_found'));
    expect((await book.GET(new Request('http://x/api/mis/books/b1?month=2026-04'), params('b1'))).status).toBe(404);
  });

  it('DELETE passes the typed name to the repository and answers its refusals', async () => {
    const { MisError } = await import('@/db/repositories/mis/shared');
    repo.deleteBook.mockResolvedValue({ deleted: true, files: 1 });
    const del = (b: unknown) => book.DELETE(new Request('http://x', { method: 'DELETE', body: JSON.stringify(b) }), { params: Promise.resolve({ id: 'b1' }) });
    expect(await (await del({ confirmName: 'asdf' })).json()).toEqual({ deleted: true, files: 1 });
    expect(repo.deleteBook).toHaveBeenCalledWith(ctx, 'b1', 'asdf');
    repo.deleteBook.mockRejectedValueOnce(new MisError(403, 'admin_only'));
    expect((await del({ confirmName: 'asdf' })).status).toBe(403);
  });
});
