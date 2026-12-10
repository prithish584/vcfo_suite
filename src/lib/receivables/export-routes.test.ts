// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SnapshotRow } from './model';

/**
 * The receivables export and statement routes answer Excel by default and PDF with `?format=pdf`;
 * an unknown format is a 400; the public share keeps its token checks. Repositories are mocked.
 */

const guard = vi.fn();
const getSummarySource = vi.fn();
const sheetStatement = vi.fn();
const systemOpenShareLink = vi.fn();
vi.mock('@/auth/guards', () => ({ requireAnyRole: () => guard(), optionalViewer: async () => null }));
vi.mock('@/lib/growth/demo-request', () => ({ clientIp: () => '1.1.1.1', createRateLimiter: () => ({ take: () => true }) }));
vi.mock('@/lib/receivables/external', () => ({ externalOffResponse: () => null }));
vi.mock('@/db/repositories/receivables', async () => {
  const shared = await vi.importActual<typeof import('@/db/repositories/receivables/shared')>('@/db/repositories/receivables/shared');
  return {
    ReceivablesError: shared.ReceivablesError,
    getSummarySource: (...a: unknown[]) => getSummarySource(...a),
    sheetStatement: (...a: unknown[]) => sheetStatement(...a),
    systemOpenShareLink: (...a: unknown[]) => systemOpenShareLink(...a),
  };
});

const { GET: sheetExport } = await import('../../../app/api/receivables/sheets/[id]/export/route');
const { GET: sheetStatementRoute } = await import('../../../app/api/receivables/sheets/[id]/statement/route');
const { GET: shareExport } = await import('../../../app/api/public/receivables/share/[token]/export/route');
const { buildStatement } = await import('./statement');

const row: SnapshotRow = { id: 'a', invoiceMonth: '2026-09-01', clientName: 'Duravant', invoiceNo: 'SC/1', partnerId: null, partnerSlug: null, partnerName: null, dueDate: '2026-10-16', amountInr: 5000, status: 'open', paidOn: null, paidAmount: null, paidVia: null, partPaid: 0, remindersPausedUntil: null, pauseReason: null };
const params = { params: Promise.resolve({ id: 's1' }) };
const get = (url: string) => new Request(`http://x${url}`);
const magic = async (res: Response) => Buffer.from(await res.arrayBuffer()).subarray(0, 5).toString('latin1');

beforeEach(() => {
  vi.clearAllMocks();
  guard.mockResolvedValue({ ok: true, ctx: { userId: 'u1' } });
  getSummarySource.mockResolvedValue({ version: { snapshot: [row] }, sheet: { clientOrgName: 'Duravant India' } });
  sheetStatement.mockResolvedValue({ clientOrgName: 'Duravant India', statement: buildStatement([row], { client: null, from: '2026-09-01', to: '2026-11-03' }) });
});

describe('sheet export route', () => {
  it('gives Excel by default and PDF with format=pdf', async () => {
    const xlsx = await sheetExport(get('/api/receivables/sheets/s1/export'), params);
    expect(xlsx.headers.get('Content-Type')).toContain('spreadsheetml');
    expect(xlsx.headers.get('Content-Disposition')).toMatch(/Receivables_Duravant-India_\d{2}-\d{2}-\d{4}\.xlsx/);
    const pdf = await sheetExport(get('/api/receivables/sheets/s1/export?format=pdf'), params);
    expect(pdf.headers.get('Content-Type')).toBe('application/pdf');
    expect(pdf.headers.get('Content-Disposition')).toMatch(/\.pdf"$/);
    expect(await magic(pdf)).toBe('%PDF-');
  });
  it('rejects an unknown format and keeps the guard', async () => {
    expect((await sheetExport(get('/api/receivables/sheets/s1/export?format=doc'), params)).status).toBe(400);
    guard.mockResolvedValue({ ok: false, status: 403, error: 'forbidden' });
    expect((await sheetExport(get('/api/receivables/sheets/s1/export?format=pdf'), params)).status).toBe(403);
  });
});

describe('sheet statement route', () => {
  it('gives JSON by default, Excel with xlsx and PDF with pdf', async () => {
    expect((await sheetStatementRoute(get('/api/x'), params)).headers.get('Content-Type')).toContain('json');
    expect((await sheetStatementRoute(get('/api/x?format=xlsx'), params)).headers.get('Content-Type')).toContain('spreadsheetml');
    const pdf = await sheetStatementRoute(get('/api/x?format=pdf'), params);
    expect(pdf.headers.get('Content-Disposition')).toMatch(/Statement-2026-09-01-to-2026-11-03_Duravant-India_.*\.pdf"$/);
    expect(await magic(pdf)).toBe('%PDF-');
    expect((await sheetStatementRoute(get('/api/x?format=zip'), params)).status).toBe(400);
  });
});

describe('public share export', () => {
  const ctx = { params: Promise.resolve({ token: 'tok' }) };
  it('serves a PDF only when the link allows downloads', async () => {
    systemOpenShareLink.mockResolvedValue({ status: 'ok', view: { rows: [row], today: '2026-11-03', clientOrgName: 'Duravant India', link: { name: 'Leaders', allowDownload: true } } });
    const res = await shareExport(get('/api/public/receivables/share/tok/export?format=pdf'), ctx);
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(await magic(res)).toBe('%PDF-');
    systemOpenShareLink.mockResolvedValue({ status: 'ok', view: { rows: [row], today: '2026-11-03', clientOrgName: 'X', link: { name: 'L', allowDownload: false } } });
    expect((await shareExport(get('/x?format=pdf'), ctx)).status).toBe(404);
    systemOpenShareLink.mockResolvedValue({ status: 'not_found' });
    expect((await shareExport(get('/x'), ctx)).status).toBe(404);
  });

  it('answers a bad token with format=pdf exactly like format=xlsx, and a blocked download like a bad token', async () => {
    systemOpenShareLink.mockResolvedValue({ status: 'not_found' });
    const pdf = await shareExport(get('/x?format=pdf'), ctx);
    const xlsx = await shareExport(get('/x?format=xlsx'), ctx);
    expect(pdf.status).toBe(404);
    expect(await pdf.json()).toEqual(await xlsx.json());
    systemOpenShareLink.mockResolvedValue({ status: 'ok', view: { rows: [row], today: '2026-11-03', clientOrgName: 'X', link: { name: 'L', allowDownload: false } } });
    const blocked = await shareExport(get('/x?format=pdf'), ctx);
    expect(blocked.status).toBe(404);
    expect(blocked.headers.get('Content-Type')).not.toBe('application/pdf');
  });
});
