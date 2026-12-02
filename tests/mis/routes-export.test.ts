// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The MIS export route: the PDF and the Excel report of a published version, drawn the viewer's way. */

const guard = vi.fn();
vi.mock('@/auth/guards', () => ({ requireAnyRole: () => guard() }));
const repo = { getVersion: vi.fn(), getDraftMonth: vi.fn(), systemUsdRates: vi.fn(), ratesNeededFor: vi.fn(() => ['2026-10', '2026-11']) };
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
const ctx = { userId: 'u1', role: 'manager', email: 'x', name: 'X' };
const snapshot = { orgName: 'Acme', month: '2026-11', serviceLines: [] };
const params = { params: Promise.resolve({ id: 'b1' }) };

beforeEach(() => {
  vi.clearAllMocks();
  guard.mockResolvedValue({ ok: true, ctx });
  repo.getVersion.mockResolvedValue({ id: 'v1', bookId: 'b1', seq: 3, snapshot });
  repo.getDraftMonth.mockResolvedValue({ manages: false, splits: null, snapshot });
});

describe('GET /api/mis/books/:id/export', () => {
  it('passes the chart types and, with currency=USD, a snapshot in dollars at the month’s rates', async () => {
    const usdBase = {
      ...snapshot,
      currency: 'INR',
      statement: { revenue: 840000, direct: 0, grossContribution: 0, directOverheads: 0, corporateOverheads: 0, unallocatedOverheads: 0, ebitda: 420000, ebitdaPct: 0.5, otherIncome: 0, depreciation: 0, interest: 0, pbt: 420000, tax: 0, pat: 420000, cashClosing: 850000, heads: [], lines: [], unmapped: [] },
      kpis: { revenue: 840000, ebitda: 420000, ebitdaPct: 0.5, pat: 420000, cashClosing: 850000, previous: null },
      salary: null,
      notes: [],
      checks: [],
    };
    repo.getVersion.mockResolvedValue({ id: 'v1', bookId: 'b1', seq: 3, snapshot: usdBase });
    repo.systemUsdRates.mockResolvedValue({ '2026-11': { avg: 84, close: 85 } });
    await route.GET(new Request('http://x/api/mis/books/b1/export?kind=pdf&version=v1&views=org:cost&charts=org:bar,lines:line&currency=USD'), params);
    const [sent, opts] = pdf.mock.calls[0] as unknown as [{ currency: string; statement: { revenue: number; cashClosing: number } }, { charts: unknown }];
    expect(opts.charts).toEqual({ org: 'bar', lines: 'line' });
    expect(sent.currency).toBe('USD');
    expect(sent.statement.revenue).toBe(10000);
    expect(sent.statement.cashClosing).toBe(10000);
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
    const res = await route.GET(new Request('http://x/api/mis/books/b1/export?kind=report&version=v1&views=org:cost'), params);
    expect(res.headers.get('Content-Type')).toContain('spreadsheetml');
    expect(workbook).toHaveBeenCalledWith(snapshot, expect.objectContaining({ splits: null, views: { org: 'cost', clients: 'cost', lines: 'revenue' } }));
  });

  it('a version of another book is 404', async () => {
    repo.getVersion.mockResolvedValue({ id: 'v1', bookId: 'other', seq: 1, snapshot });
    const res = await route.GET(new Request('http://x/api/mis/books/b1/export?kind=pdf&version=v1'), params);
    expect(res.status).toBe(404);
    expect(pdf).not.toHaveBeenCalled();
  });
});
