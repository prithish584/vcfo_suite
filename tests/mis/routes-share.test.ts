// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The MIS share link routes: staff make and stop the link; anyone with a live link downloads. */

const guard = vi.fn();
vi.mock('@/auth/guards', () => ({ requireAnyRole: () => guard() }));
const repo = { getShareLink: vi.fn(), createShareLink: vi.fn(), revokeShareLink: vi.fn(), systemOpenShareLink: vi.fn() };
vi.mock('@/db/repositories/mis', async () => {
  const { MisError } = await vi.importActual<typeof import('@/db/repositories/mis/shared')>('@/db/repositories/mis/shared');
  return { ...repo, MisError };
});
vi.mock('server-only', () => ({}));
const pdf = vi.fn(async () => new Uint8Array([37, 80, 68, 70]));
vi.mock('@/lib/mis/report/pdf', () => ({ misReportPdf: pdf, reportPdfFileName: () => 'MIS Report Acme Nov-26.pdf' }));
const workbook = vi.fn(async () => new Uint8Array([80, 75]));
vi.mock('@/lib/mis/report/workbook', () => ({ misReportWorkbook: workbook, reportFileName: () => 'MIS Report Acme Nov-26.xlsx' }));

const share = await import('../../app/api/mis/books/[id]/months/[month]/share/route');
const publicExport = await import('../../app/api/public/mis/[token]/export/route');
const { MisError } = await import('@/db/repositories/mis/shared');
const ctx = { userId: 'u1', role: 'manager', email: 'x', name: 'X' };
const params = { params: Promise.resolve({ id: 'b1', month: '2026-11' }) };
const snapshot = { orgName: 'Acme', month: '2026-11' };

beforeEach(() => {
  vi.clearAllMocks();
  guard.mockResolvedValue({ ok: true, ctx });
});

describe('share link routes', () => {
  it('makes the month’s link, and refuses until the month is exported', async () => {
    repo.createShareLink.mockResolvedValue({ id: 'l1', token: 't'.repeat(32) });
    const res = await share.POST(new Request('http://x', { method: 'POST' }), params);
    expect(res.status).toBe(201);
    expect(repo.createShareLink).toHaveBeenCalledWith(ctx, 'b1', '2026-11');
    repo.createShareLink.mockRejectedValue(new MisError(409, 'not_published'));
    const refused = await share.POST(new Request('http://x', { method: 'POST' }), params);
    expect([refused.status, (await refused.json()).error]).toEqual([409, 'not_published']);
  });

  it('reads and stops the link', async () => {
    repo.getShareLink.mockResolvedValue(null);
    expect(await (await share.GET(new Request('http://x'), params)).json()).toEqual({ link: null });
    expect((await share.DELETE(new Request('http://x', { method: 'DELETE' }), params)).status).toBe(200);
    expect(repo.revokeShareLink).toHaveBeenCalledWith(ctx, 'b1', '2026-11');
  });
});

describe('public download of a shared month', () => {
  const tp = { params: Promise.resolve({ token: 'tok' }) };

  it('is 404 for a dead link, and needs no sign-in', async () => {
    repo.systemOpenShareLink.mockResolvedValue(null);
    expect((await publicExport.GET(new Request('http://x?kind=pdf'), tp)).status).toBe(404);
    expect(guard).not.toHaveBeenCalled();
  });

  it('draws the PDF and the Excel in the visitor’s views, never with salary detail', async () => {
    repo.systemOpenShareLink.mockResolvedValue({ snapshot, orgName: 'Acme', month: '2026-11', seq: 4, publishedAt: '', expiresAt: null });
    const res = await publicExport.GET(new Request('http://x?kind=pdf&views=org:mvy&charts=lines:bar'), tp);
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    expect(pdf).toHaveBeenCalledWith(snapshot, { views: { org: 'mvy', clients: 'cost', lines: 'revenue' }, charts: { lines: 'bar' }, versionSeq: 4 });
    await publicExport.GET(new Request('http://x?kind=report'), tp);
    expect(workbook).toHaveBeenCalledWith(snapshot, expect.not.objectContaining({ splits: expect.anything() }));
    expect(repo.systemOpenShareLink).toHaveBeenCalledWith('tok');
  });
});
