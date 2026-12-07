// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The MIS export route: the PDF and the Excel report of a published version, drawn the viewer's way. */

const guard = vi.fn();
vi.mock('@/auth/guards', () => ({ requireAnyRole: () => guard() }));
const repo = { resolveReport: vi.fn(), getDraftMonth: vi.fn() };
vi.mock('@/db/repositories/mis', async () => {
  const { MisError } = await vi.importActual<typeof import('@/db/repositories/mis/shared')>('@/db/repositories/mis/shared');
  return { ...repo, MisError };
});
vi.mock('server-only', () => ({}));
const pdf = vi.fn(async () => new Uint8Array([37, 80, 68, 70]));
vi.mock('@/lib/mis/report/pdf', () => ({ misReportPdf: pdf, reportPdfFileName: () => 'MIS Report Acme Nov-26.pdf' }));
const workbook = vi.fn(async () => new Uint8Array([80, 75]));
vi.mock('@/lib/mis/report/workbook', () => ({ misReportWorkbook: workbook, reportFileName: () => 'MIS Report Acme Nov-26.xlsx' }));

const route = await import('../../app/api/mis/books/[id]/export/route');

describe('a month under the close', () => {
  it('asks for the month report by month, with no version', async () => {
    repo.resolveReport.mockResolvedValue({ versionId: null, seq: null, snapshot });
    const res = await route.GET(new Request('http://x/api/mis/books/b1/export?kind=pdf&month=2026-12'), params);
    expect(res.status).toBe(200);
    expect(repo.resolveReport).toHaveBeenCalledWith(ctx, 'b1', { versionId: null, month: '2026-12' });
    expect(pdf).toHaveBeenCalledWith(snapshot, expect.objectContaining({ versionSeq: null }));
  });
});
const ctx = { userId: 'u1', role: 'manager', email: 'x', name: 'X' };
const snapshot = { orgName: 'Acme', month: '2026-11', serviceLines: [] };
const params = { params: Promise.resolve({ id: 'b1' }) };

beforeEach(() => {
  vi.clearAllMocks();
  guard.mockResolvedValue({ ok: true, ctx });
  repo.resolveReport.mockResolvedValue({ versionId: 'v1', seq: 3, snapshot });
  repo.getDraftMonth.mockResolvedValue({ manages: false, splits: null, snapshot });
});

describe('GET /api/mis/books/:id/export', () => {
  it('passes each section chart type to the files', async () => {
    await route.GET(new Request('http://x/api/mis/books/b1/export?kind=pdf&version=v1&views=org:contribution&charts=org:bar,lines:line'), params);
    // Sections left out of `views` keep the default, the three cost views.
    expect(pdf).toHaveBeenCalledWith(snapshot, { views: { org: 'contribution', clients: 'cost', lines: 'cost' }, charts: { org: 'bar', lines: 'line' }, versionSeq: 3 });
  });

  it('kind=pdf answers a PDF attachment drawn with the views, without reading the draft', async () => {
    const res = await route.GET(new Request('http://x/api/mis/books/b1/export?kind=pdf&version=v1&views=org:mvy,clients:ebitda,lines:pct'), params);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    expect(res.headers.get('Content-Disposition')).toContain('MIS Report Acme Nov-26.pdf');
    expect(pdf).toHaveBeenCalledWith(snapshot, { views: { org: 'mvy', clients: 'ebitda', lines: 'pct' }, charts: {}, versionSeq: 3 });
    expect(repo.getDraftMonth).not.toHaveBeenCalled();
  });

  it('kind=report passes the views to the Excel report', async () => {
    const res = await route.GET(new Request('http://x/api/mis/books/b1/export?kind=report&version=v1&views=org:composition'), params);
    expect(res.headers.get('Content-Type')).toContain('spreadsheetml');
    expect(workbook).toHaveBeenCalledWith(snapshot, expect.objectContaining({ splits: null, views: { org: 'composition', clients: 'cost', lines: 'cost' } }));
  });

  it('a version of another book is 404', async () => {
    const { MisError } = await import('@/db/repositories/mis/shared');
    repo.resolveReport.mockRejectedValue(new MisError(404, 'not_found'));
    const res = await route.GET(new Request('http://x/api/mis/books/b1/export?kind=pdf&version=v1'), params);
    expect(res.status).toBe(404);
    expect(pdf).not.toHaveBeenCalled();
  });
});
