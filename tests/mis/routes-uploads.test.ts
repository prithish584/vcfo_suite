// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const guard = vi.fn();
vi.mock('@/auth/guards', () => ({ requireAnyRole: () => guard() }));
const repo = { listUploads: vi.fn(), stageTbUpload: vi.fn(), stageTimesheetUpload: vi.fn(), stageMonthFiles: vi.fn(), applyUpload: vi.fn(), discardUpload: vi.fn(), updateTimesheetRow: vi.fn() };
vi.mock('@/db/repositories/mis', async () => {
  const { MisError } = await vi.importActual<typeof import('@/db/repositories/mis/shared')>('@/db/repositories/mis/shared');
  return { ...repo, MisError };
});
vi.mock('server-only', () => ({}));

const uploads = await import('../../app/api/mis/books/[id]/uploads/route');
const rows = await import('../../app/api/mis/timesheet-rows/[id]/route');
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

describe('POST /api/mis/books/:id/uploads with two timesheet files', () => {
  const named = (name: string, bytes: number[]) => new File([new Uint8Array(bytes)], name);

  it('passes the second file through beside the first', async () => {
    repo.stageTimesheetUpload.mockResolvedValue({ month: '2026-04' });
    const res = await uploads.POST(form({ file: named('pay.xlsx', [1, 2]), file2: named('log.xlsx', [3]), kind: 'timesheet', month: '2026-04' }), params('b1'));
    expect(res.status).toBe(201);
    expect(repo.stageTimesheetUpload).toHaveBeenCalledWith(ctx, 'b1', {
      fileName: 'pay.xlsx',
      bytes: new Uint8Array([1, 2]),
      files: [
        { fileName: 'pay.xlsx', bytes: new Uint8Array([1, 2]) },
        { fileName: 'log.xlsx', bytes: new Uint8Array([3]) },
      ],
      month: '2026-04',
      sheet: undefined,
      source: undefined,
    });
  });

  it('one file, or an empty second part, is a single-file upload', async () => {
    repo.stageTimesheetUpload.mockResolvedValue({ month: '2026-04' });
    await uploads.POST(form({ file: xlsx(), kind: 'timesheet' }), params('b1'));
    expect(repo.stageTimesheetUpload).toHaveBeenLastCalledWith(ctx, 'b1', expect.objectContaining({ fileName: 'tb.xlsx', files: undefined }));
    await uploads.POST(form({ file: xlsx(), file2: new File([], ''), kind: 'timesheet' }), params('b1'));
    expect(repo.stageTimesheetUpload).toHaveBeenLastCalledWith(ctx, 'b1', expect.objectContaining({ files: undefined }));
  });

  it('refuses an oversized second file, and a second file on any other kind', async () => {
    const big = await uploads.POST(form({ file: xlsx(), file2: xlsx(10 * 1024 * 1024 + 1), kind: 'timesheet' }), params('b1'));
    expect([big.status, (await big.json()).error]).toEqual([400, 'too_large']);
    const tb = await uploads.POST(form({ file: xlsx(), file2: xlsx(), kind: 'tb' }), params('b1'));
    expect([tb.status, (await tb.json()).error]).toEqual([400, 'one_file_only']);
    expect(repo.stageTimesheetUpload).not.toHaveBeenCalled();
    expect(repo.stageTbUpload).not.toHaveBeenCalled();
  });

  it('answers 400 with the code when half of the pair is missing or the month has no hours', async () => {
    for (const code of ['need_timesheet_file', 'need_pay_register', 'no_hours_in_month', 'month_required']) {
      repo.stageTimesheetUpload.mockRejectedValue(new MisError(400, code));
      const res = await uploads.POST(form({ file: xlsx(), kind: 'timesheet' }), params('b1'));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: code });
    }
  });
});

describe('PATCH /api/mis/timesheet-rows/:id', () => {
  const patch = (b: unknown) => new Request('http://x/api/mis/timesheet-rows/r1', { method: 'PATCH', body: typeof b === 'string' ? b : JSON.stringify(b) });

  it('saves the change and answers ok', async () => {
    const res = await rows.PATCH(patch({ gross: 1200.5, kind: 'consultant', timesheetHours: null, hours: { ' Client A ': 6, 'Client B': 0 } }), params('r1'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(repo.updateTimesheetRow).toHaveBeenCalledWith(ctx, 'r1', { gross: 1200.5, kind: 'consultant', timesheetHours: null, hours: { ' Client A ': 6, 'Client B': 0 } });
  });

  it('refuses a bad body with 400 and the code, before the repository', async () => {
    const cases: Array<[unknown, string]> = [
      [{}, 'nothing_to_change'],
      ['not json', 'nothing_to_change'],
      [{ gross: -5 }, 'bad_gross'],
      [{ gross: '100' }, 'bad_gross'],
      [{ kind: 'intern' }, 'bad_kind'],
      [{ timesheetHours: -1 }, 'bad_hours'],
      [{ hours: { 'Client A': -1 } }, 'bad_hours'],
      [{ hours: { 'Client A': 'six' } }, 'bad_hours'],
      [{ hours: [1, 2] }, 'bad_hours'],
      [{ hours: { '   ': 2 } }, 'bad_column'],
      [{ hours: Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`Client ${i}`, 1])) }, 'too_many_columns'],
    ];
    for (const [b, code] of cases) {
      const res = await rows.PATCH(patch(b), params('r1'));
      expect([res.status, (await res.json()).error]).toEqual([400, code]);
    }
    expect(repo.updateTimesheetRow).not.toHaveBeenCalled();
  });

  it("passes the repository's refusals through, and keeps other roles out", async () => {
    repo.updateTimesheetRow.mockRejectedValueOnce(new MisError(404, 'not_found'));
    expect((await rows.PATCH(patch({ gross: 1 }), params('r1'))).status).toBe(404);
    repo.updateTimesheetRow.mockRejectedValueOnce(new MisError(400, 'discarded'));
    expect(await (await rows.PATCH(patch({ gross: 1 }), params('r1'))).json()).toEqual({ error: 'discarded' });
    guard.mockResolvedValue({ ok: false, status: 403, error: 'forbidden' });
    expect((await rows.PATCH(patch({ gross: 1 }), params('r1'))).status).toBe(403);
  });
});

describe('POST /api/mis/uploads/:id/apply', () => {
  it('applies the upload', async () => {
    repo.applyUpload.mockResolvedValue({ id: 'up1', status: 'applied' });
    const res = await apply.POST(new Request('http://x', { method: 'POST' }), params('up1'));
    expect(await res.json()).toEqual({ upload: { id: 'up1', status: 'applied' } });
  });
});

describe('POST /api/mis/books/:id/uploads with a zip', () => {
  const zipOf = async (entries: Record<string, number[]>) => {
    const { zipSync } = await import('fflate');
    return new File([zipSync(Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, new Uint8Array(v)])))], 'October.zip');
  };
  const tb = { upload: { id: 'u-tb', kind: 'tb' }, month: '2026-10' };
  const sales = { upload: { id: 'u-sales', kind: 'sales' }, month: '2026-10' };
  const hours = { upload: { id: 'u-ts', kind: 'timesheet' }, month: '2026-10' };
  type Sent = { files: Array<{ fileName: string; bytes: Uint8Array }>; month?: string };
  const sentFiles = () => (repo.stageMonthFiles.mock.calls[0][2] as Sent).files.map((f) => [f.fileName, [...f.bytes]]);

  it('opens a zip from the entomo import and hands every Excel file inside to be sorted', async () => {
    repo.stageMonthFiles.mockResolvedValue({ staged: [hours], skipped: [] });
    const file = await zipOf({ 'October/timesheet.xlsx': [3], 'October/Pay Register.xlsx': [1, 2], 'October/readme.txt': [9] });
    const res = await uploads.POST(form({ file, kind: 'timesheet', month: '2026-10' }), params('b1'));
    expect(res.status).toBe(201);
    // One staged upload answers exactly as a single upload does.
    expect(await res.json()).toEqual(hours);
    expect(sentFiles()).toEqual([
      ['Pay Register.xlsx', [1, 2]],
      ['timesheet.xlsx', [3]],
    ]);
    expect((repo.stageMonthFiles.mock.calls[0][2] as Sent).month).toBe('2026-10');
    expect(repo.stageTimesheetUpload).not.toHaveBeenCalled();
  });

  it('takes the same zip from the Tally / Zoho Books import, and answers with every staged upload and the files left out', async () => {
    repo.stageMonthFiles.mockResolvedValue({ staged: [tb, sales, hours], skipped: [{ fileName: 'notes.xlsx', error: 'not_accounts_file' }] });
    const file = await zipOf({ 'tb.xlsx': [1], 'sales.csv': [2], 'pay.xlsx': [3], 'timesheet.xlsx': [4], 'notes.xlsx': [5] });
    const res = await uploads.POST(form({ file, kind: 'accounts' }), params('b1'));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ...tb, others: [sales, hours], skipped: [{ fileName: 'notes.xlsx', error: 'not_accounts_file' }] });
    expect(sentFiles().map((f) => f[0])).toEqual(['notes.xlsx', 'pay.xlsx', 'sales.csv', 'tb.xlsx', 'timesheet.xlsx']);
  });

  it('sorts two accounts files picked together the same way, and a zip of one file too', async () => {
    repo.stageMonthFiles.mockResolvedValue({ staged: [tb, sales], skipped: [] });
    const two = await uploads.POST(form({ file: new File([new Uint8Array([1])], 'tb.xlsx'), file2: new File([new Uint8Array([2])], 'sales.xlsx'), kind: 'accounts' }), params('b1'));
    expect(await two.json()).toEqual({ ...tb, others: [sales] });
    expect(sentFiles()).toEqual([
      ['tb.xlsx', [1]],
      ['sales.xlsx', [2]],
    ]);
    repo.stageMonthFiles.mockClear();
    repo.stageMonthFiles.mockResolvedValue({ staged: [tb], skipped: [] });
    const one = await uploads.POST(form({ file: await zipOf({ 'tb.xlsx': [7] }), kind: 'accounts' }), params('b1'));
    expect(await one.json()).toEqual(tb);
    expect(sentFiles()).toEqual([['tb.xlsx', [7]]]);
  });

  it('passes a refusal from the sorter through, and refuses an empty zip or a zip beside a second file', async () => {
    repo.stageMonthFiles.mockRejectedValue(new MisError(400, 'need_pay_register'));
    const alone = await uploads.POST(form({ file: await zipOf({ 'timesheet.xlsx': [1] }), kind: 'accounts' }), params('b1'));
    expect([alone.status, (await alone.json()).error]).toEqual([400, 'need_pay_register']);
    const empty = await uploads.POST(form({ file: await zipOf({ 'readme.txt': [1] }), kind: 'timesheet' }), params('b1'));
    expect([empty.status, (await empty.json()).error]).toEqual([400, 'empty_zip']);
    const beside = await uploads.POST(form({ file: await zipOf({ 'a.xlsx': [1] }), file2: xlsx(), kind: 'timesheet' }), params('b1'));
    expect([beside.status, (await beside.json()).error]).toEqual([400, 'one_file_only']);
  });

  it('keeps the older single-kind imports to one file: a zip of one is opened, a zip of several is refused', async () => {
    repo.stageTbUpload.mockResolvedValue({ month: '2026-10' });
    const one = await uploads.POST(form({ file: await zipOf({ 'tb.xlsx': [7] }), kind: 'tb' }), params('b1'));
    expect(one.status).toBe(201);
    expect(repo.stageTbUpload).toHaveBeenCalledWith(ctx, 'b1', { fileName: 'tb.xlsx', bytes: new Uint8Array([7]), month: undefined });
    const many = await uploads.POST(form({ file: await zipOf({ 'a.xlsx': [1], 'b.xlsx': [2] }), kind: 'tb' }), params('b1'));
    expect([many.status, (await many.json()).error]).toEqual([400, 'one_file_only']);
    expect(repo.stageMonthFiles).not.toHaveBeenCalled();
  });
});
