// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const guard = vi.fn();
vi.mock('@/auth/guards', () => ({ requireAnyRole: () => guard() }));
const repo = { listUploads: vi.fn(), stageTbUpload: vi.fn(), stageTimesheetUpload: vi.fn(), applyUpload: vi.fn(), discardUpload: vi.fn() };
vi.mock('@/db/repositories/mis', async () => {
  const { MisError } = await vi.importActual<typeof import('@/db/repositories/mis/shared')>('@/db/repositories/mis/shared');
  return { ...repo, MisError };
});
vi.mock('server-only', () => ({}));

const uploads = await import('../../app/api/mis/books/[id]/uploads/route');
const apply = await import('../../app/api/mis/uploads/[id]/apply/route');
const { MisError } = await import('@/db/repositories/mis/shared');

const ctx = { userId: 'u1', role: 'intern', email: 'x', name: 'X' };
const params = (id: string) => ({ params: Promise.resolve({ id }) });

function form(fields: Record<string, string | File>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return new Request('http://x/api/mis/books/b1/uploads', { method: 'POST', body: fd });
}
const xlsx = (size = 10) => new File([new Uint8Array(size)], 'tb.xlsx');

beforeEach(() => {
  vi.clearAllMocks();
  guard.mockResolvedValue({ ok: true, ctx });
});

describe('POST /api/mis/books/:id/uploads', () => {
  it('stages a trial balance; the month comes from the file unless given', async () => {
    repo.stageTbUpload.mockResolvedValue({ month: '2026-04' });
    const res = await uploads.POST(form({ file: xlsx(), kind: 'tb' }), params('b1'));
    expect(res.status).toBe(201);
    expect(repo.stageTbUpload).toHaveBeenCalledWith(ctx, 'b1', expect.objectContaining({ fileName: 'tb.xlsx', month: undefined }));
  });

  it('stages a timesheet with a chosen month and sheet', async () => {
    repo.stageTimesheetUpload.mockResolvedValue({ month: '2026-05' });
    await uploads.POST(form({ file: xlsx(), kind: 'timesheet', month: '2026-05', sheet: "MAY'26" }), params('b1'));
    expect(repo.stageTimesheetUpload).toHaveBeenCalledWith(ctx, 'b1', expect.objectContaining({ month: '2026-05', sheet: "MAY'26" }));
  });

  it('passes a timesheet source through: zoho for a Zoho export, upload by default', async () => {
    repo.stageTimesheetUpload.mockResolvedValue({ month: '2026-04' });
    const res = await uploads.POST(form({ file: xlsx(), kind: 'timesheet', month: '2026-04', source: 'zoho' }), params('b1'));
    expect(res.status).toBe(201);
    expect(repo.stageTimesheetUpload).toHaveBeenLastCalledWith(ctx, 'b1', expect.objectContaining({ source: 'zoho' }));
    await uploads.POST(form({ file: xlsx(), kind: 'timesheet', month: '2026-04' }), params('b1'));
    expect(repo.stageTimesheetUpload).toHaveBeenLastCalledWith(ctx, 'b1', expect.objectContaining({ source: undefined }));
  });

  it('refuses an unknown source, and a Zoho source on a trial balance', async () => {
    for (const f of [{ file: xlsx(), kind: 'timesheet', source: 'drive' }, { file: xlsx(), kind: 'tb', source: 'zoho' }]) {
      const res = await uploads.POST(form(f), params('b1'));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('bad_source');
    }
    expect(repo.stageTimesheetUpload).not.toHaveBeenCalled();
    expect(repo.stageTbUpload).not.toHaveBeenCalled();
  });

  it('refuses a missing file, a bad kind, a bad month and an oversized file before the repository', async () => {
    const codes = [];
    for (const f of [{ kind: 'tb' }, { file: xlsx(), kind: 'pdf' }, { file: xlsx(), kind: 'tb', month: '26-04' }, { file: xlsx(10 * 1024 * 1024 + 1), kind: 'tb' }]) {
      const res = await uploads.POST(form(f as Record<string, string | File>), params('b1'));
      expect(res.status).toBe(400);
      codes.push((await res.json()).error);
    }
    expect(codes).toEqual(['file_required', 'bad_kind', 'bad_month', 'too_large']);
    expect(repo.stageTbUpload).not.toHaveBeenCalled();
  });

  it("passes the parser's refusal through as 400 with its code", async () => {
    repo.stageTbUpload.mockRejectedValue(new MisError(400, 'not_trial_balance'));
    const res = await uploads.POST(form({ file: xlsx(), kind: 'tb' }), params('b1'));
    expect(await res.json()).toEqual({ error: 'not_trial_balance' });
  });
});

describe('POST /api/mis/uploads/:id/apply', () => {
  it('applies the upload', async () => {
    repo.applyUpload.mockResolvedValue({ id: 'up1', status: 'applied' });
    const res = await apply.POST(new Request('http://x', { method: 'POST' }), params('up1'));
    expect(await res.json()).toEqual({ upload: { id: 'up1', status: 'applied' } });
  });
});
