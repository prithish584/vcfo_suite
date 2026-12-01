import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

vi.mock('server-only', () => ({}));
vi.mock('@/db/client', async () => (await import('./test-db')).dbModule);
const deleteObject = vi.fn(async () => undefined);
vi.mock('@/storage/s3', () => ({ deleteObject: (...a: unknown[]) => deleteObject(...(a as [])), putObject: vi.fn() }));

const repo = await import('./index');
const { calls, resetDb, state } = await import('./test-db');

const BOOK = '11111111-1111-4111-8111-111111111111';
const ctx = (role: AuthContext['role']): AuthContext => ({ userId: `user-${role}`, email: 'x', name: 'X', role });
const book = { id: BOOK, orgName: 'Test  Client', managerUserId: 'user-manager', engagementId: null, currency: 'INR', firstMonth: null, settings: {}, createdBy: null, createdAt: new Date(), updatedAt: new Date() };

beforeEach(() => {
  resetDb();
  deleteObject.mockClear();
});

describe('deleteBook', () => {
  it('a firm-wide admin deletes the book once the name matches, then removes its files', async () => {
    state.results = [[book], [{ key: 'mis/a.xlsx' }, { key: 'mis/b.xlsx' }], []];
    expect(await repo.deleteBook(ctx('admin'), BOOK, ' test client ')).toEqual({ deleted: true, files: 2 });
    expect(calls.map((c) => c.op)).toEqual(['select', 'select', 'delete']);
    expect(deleteObject).toHaveBeenCalledTimes(2);
  });

  it('refuses a wrong name, and anyone who is not a firm-wide admin, before deleting anything', async () => {
    state.results = [[book]];
    await expect(repo.deleteBook(ctx('admin'), BOOK, 'Other')).rejects.toMatchObject({ status: 400, code: 'name_mismatch' });
    await expect(repo.deleteBook(ctx('manager'), BOOK, 'Test Client')).rejects.toMatchObject({ status: 403, code: 'admin_only' });
    expect(calls.some((c) => c.op === 'delete')).toBe(false);
    expect(deleteObject).not.toHaveBeenCalled();
  });

  it('keeps the delete when a file cannot be removed', async () => {
    deleteObject.mockRejectedValueOnce(new Error('gone'));
    state.results = [[book], [{ key: 'mis/a.xlsx' }], []];
    expect(await repo.deleteBook(ctx('super_admin'), BOOK, 'Test Client')).toEqual({ deleted: true, files: 0 });
  });
});
