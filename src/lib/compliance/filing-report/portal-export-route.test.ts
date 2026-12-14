// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PortalFiling } from '@/lib/client-portal/compliances';

let signedIn = true;
vi.mock('@/auth/guards', () => ({
  requireAuth: async () => (signedIn ? { ok: true, ctx: { userId: 'c1', role: 'client', clientId: 'cl-1' } } : { ok: false, status: 401, error: 'Unauthorized' }),
}));
const getPortalFilings = vi.fn();
vi.mock('@/db/repositories/client-compliances', () => ({ getPortalFilings: (...a: unknown[]) => getPortalFilings(...a) }));

const buildSpy = vi.fn();
vi.mock('@/lib/compliance/filing-report/filing-report-files', async (orig) => {
  const actual = await orig<typeof import('@/lib/compliance/filing-report/filing-report-files')>();
  return {
    ...actual,
    buildReportFile: (...a: Parameters<typeof actual.buildReportFile>) => {
      buildSpy(...a);
      return actual.buildReportFile(...a);
    },
  };
});

const { GET } = await import('../../../../app/api/client/compliances/export/route');

const filing = (o: Partial<PortalFiling>): PortalFiling =>
  ({ id: 'f1', engagementId: 'e1', companyName: 'Sharma Textiles Pvt Ltd', particular: 'GSTR-3B Filing', name: 'GSTR-3B', area: 'GST', authority: 'GST', authorityName: 'GSTN', frequency: 'monthly', freqLabel: 'Monthly', dueDate: '2026-11-20', filedOn: '2026-11-19', period: 'Oct 2026', acknowledgementNo: 'AA270911234567Z', amountPaid: null, proofCount: 1, ...o }) as PortalFiling;
const get = (q = '') => GET(new Request(`http://x/api/client/compliances/export${q}`));

beforeEach(() => {
  signedIn = true;
  buildSpy.mockClear();
  getPortalFilings.mockReset().mockResolvedValue([filing({}), filing({ id: 'f2', name: 'GSTR-1', filedOn: null, dueDate: '2026-11-11' })]);
});

describe('GET /api/client/compliances/export', () => {
  it('still defaults to the plain CSV with a BOM', async () => {
    const res = await get('?fy=2026');
    expect(res.headers.get('content-type')).toContain('text/csv');
    expect(res.headers.get('content-disposition')).toMatch(/\.csv"$/);
    expect(await res.text()).toContain('Due date');
  });
  it('gives the PDF and Excel report, with the right extension', async () => {
    const pdf = await get('?fy=2026&format=pdf');
    expect(pdf.headers.get('content-disposition')).toMatch(/\.pdf"$/);
    expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
    const xlsx = await get('?fy=2026&format=xlsx');
    expect(xlsx.headers.get('content-disposition')).toMatch(/\.xlsx"$/);
  });
  it('rejects an unknown format and a signed-out caller, and scopes the query by the caller context', async () => {
    expect((await get('?format=docx')).status).toBe(400);
    signedIn = false;
    expect((await get('?format=pdf')).status).toBe(401);
    expect(getPortalFilings).not.toHaveBeenCalled();
  });
  it('adds the Status filter text only for a status the rows are really filtered by', async () => {
    await get('?format=xlsx&status=over');
    await get('?format=xlsx&status=bogus');
    const filtersOf = (n: number) => (buildSpy.mock.calls[n]![2] as { filters: string[] }).filters;
    expect(filtersOf(0)).toContain('Status: over');
    expect(filtersOf(1)).not.toContain('Status: bogus');
    expect(filtersOf(1)).toEqual([]);
  });
  it('keeps the filings due in the Date Range, loading every financial year it touches', async () => {
    getPortalFilings.mockReset().mockImplementation(async (_ctx: unknown, q: { fyStartYear?: number }) =>
      q.fyStartYear === 2025
        ? [filing({ id: 'old', name: 'GSTR-9', dueDate: '2026-03-31' })]
        : [filing({}), filing({ id: 'late', name: 'TDS', dueDate: '2026-12-07' })],
    );
    const res = await get('?range=custom&from=2026-03-01&to=2026-11-30&format=xlsx');
    expect(getPortalFilings.mock.calls.map((c) => (c[1] as { fyStartYear?: number }).fyStartYear)).toEqual([2025, 2026]);
    const rows = buildSpy.mock.calls[0]![1] as unknown[];
    expect(rows).toHaveLength(2);
    expect((buildSpy.mock.calls[0]![2] as { filters: string[] }).filters).toContain('Date range: 1 Mar – 30 Nov 2026');
    expect(res.headers.get('content-disposition')).toContain('2026-03-01');
  });
  it('passes the caller context to the scoped repository', async () => {
    await get('?format=csv');
    expect(getPortalFilings.mock.calls[0]![0]).toMatchObject({ clientId: 'cl-1' });
  });
});
