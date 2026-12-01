import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

vi.mock('server-only', () => ({}));
const repo = { getBook: vi.fn(), stageTimesheetUpload: vi.fn() };
vi.mock('@/db/repositories/mis', async () => {
  const { MisError } = await vi.importActual<typeof import('@/db/repositories/mis/shared')>('@/db/repositories/mis/shared');
  return { ...repo, MisError };
});

const { syncTimesheetFromZoho } = await import('./zoho');
const ctx: AuthContext = { userId: 'u1', email: 'x', name: 'X', role: 'manager' };
const book = (settings: object) => ({ book: { id: 'b1', settings }, manages: true });

beforeEach(() => vi.clearAllMocks());

describe('syncTimesheetFromZoho', () => {
  it('says Zoho is not set up while the book has no Zoho source', async () => {
    repo.getBook.mockResolvedValue(book({}));
    await expect(syncTimesheetFromZoho(ctx, 'b1', '2026-04')).rejects.toMatchObject({ status: 409, code: 'zoho_not_set_up' });
    expect(repo.stageTimesheetUpload).not.toHaveBeenCalled();
  });

  it('says the source is not ready when no reader is written for its kind', async () => {
    repo.getBook.mockResolvedValue(book({ zohoTimesheet: { kind: 'workdrive_file', ref: 'f1', label: 'Cost centre' } }));
    await expect(syncTimesheetFromZoho(ctx, 'b1', '2026-04', {})).rejects.toMatchObject({ code: 'zoho_source_not_ready' });
  });

  it('stages the fetched sheet like an upload, marked as from Zoho, for the month on screen', async () => {
    const source = { kind: 'workdrive_file' as const, ref: 'f1', label: 'Cost centre' };
    repo.getBook.mockResolvedValue(book({ zohoTimesheet: source }));
    repo.stageTimesheetUpload.mockResolvedValue({ month: '2026-04' });
    const bytes = new Uint8Array([1, 2]);
    const read = vi.fn(async () => ({ fileName: 'Cost centre.xlsx', bytes }));
    await syncTimesheetFromZoho(ctx, 'b1', '2026-04', { workdrive_file: read });
    expect(read).toHaveBeenCalledWith(ctx, source);
    expect(repo.stageTimesheetUpload).toHaveBeenCalledWith(ctx, 'b1', { fileName: 'Cost centre.xlsx', bytes, month: '2026-04', source: 'zoho' });
  });
});
