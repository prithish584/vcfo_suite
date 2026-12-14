// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppRole, AuthContext } from '@/auth/guards';

let caller: AuthContext | null = null;
const allowed: AppRole[][] = [];
vi.mock('@/auth/guards', () => ({
  requireAnyRole: async (...roles: AppRole[]) => {
    allowed.push(roles);
    if (!caller) return { ok: false, status: 401, error: 'Unauthorized' };
    if (!roles.includes(caller.role)) return { ok: false, status: 403, error: 'Forbidden' };
    return { ok: true, ctx: caller };
  },
}));

const { POST } = await import('../../../../app/api/compliances/filings/export/route');

const row = { dueDate: '2026-11-20', client: 'Sharma Textiles Pvt Ltd', area: 'GST', filing: 'GSTR-3B', period: 'Oct 2026', frequency: 'monthly', filedOn: '2026-11-19', reference: 'AA270911234567Z', status: 'Done', proofFiles: 1 };
const call = (format: string | null, body: unknown) =>
  POST(new Request(`http://x/api/compliances/filings/export${format === null ? '' : `?format=${format}`}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }));

beforeEach(() => {
  allowed.length = 0;
  caller = { userId: 'm1', email: 'm@x.test', name: 'Manager', role: 'manager' };
});

describe('POST /api/compliances/filings/export', () => {
  it('refuses a signed-out caller and a client before reading the body', async () => {
    caller = null;
    expect((await call('csv', { rows: [], fileKey: 'x' })).status).toBe(401);
    caller = { userId: 'c1', email: 'c@x.test', name: 'Client', role: 'client', clientId: 'cl-1' };
    expect((await call('csv', { rows: [], fileKey: 'x' })).status).toBe(403);
    expect(allowed[0]).toEqual(['super_admin', 'admin', 'manager', 'intern']);
  });

  it('rejects an unknown or missing format, bad JSON and bad rows', async () => {
    expect((await call('docx', { rows: [], fileKey: 'x' })).status).toBe(400);
    expect((await call(null, { rows: [], fileKey: 'x' })).status).toBe(400);
    expect((await call('csv', 'not json')).status).toBe(400);
    expect((await call('csv', { rows: [{ ...row, dueDate: 'soon' }], fileKey: 'x' })).status).toBe(400);
    expect((await call('csv', { rows: [row], fileKey: '../x' })).status).toBe(400);
    expect((await call('csv', { rows: [row], fileKey: 'x', ranges: { monthly: { from: 'Apr', to: 'Nov' } } })).status).toBe(400);
    expect((await call('csv', { rows: [row], fileKey: 'x', ranges: { weekly: { from: '1', to: '2' } } })).status).toBe(400);
    expect((await call('csv', { rows: [row], fileKey: 'x', ranges: { monthly: { from: '24320', to: '24321' } } })).status).toBe(200);
  });

  it('caps the real body size even when content-length is missing or lies', async () => {
    const big = JSON.stringify({ rows: [], fileKey: 'x', pad: 'a'.repeat(4_100_000) });
    const res = await POST(new Request('http://x/api/compliances/filings/export?format=csv', { method: 'POST', body: big }));
    expect(res.status).toBe(413);
    const lie = await POST(new Request('http://x/api/compliances/filings/export?format=csv', { method: 'POST', body: big, headers: { 'content-length': '10' } }));
    expect(lie.status).toBe(413);
  });

  it('returns the raw CSV with a BOM and the filings-<key>.csv name', async () => {
    const res = await call('csv', { rows: [row], fileKey: '2026-10_2026-11' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toContain('filings-2026-10_2026-11.csv');
    expect(res.headers.get('content-type')).toContain('text/csv');
    const bytes = Buffer.from(await res.arrayBuffer());
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(bytes.subarray(3).toString().startsWith('Due,Client')).toBe(true);
  });

  it('returns a real PDF and a real Excel file', async () => {
    const pdf = await call('pdf', { rows: [row], filters: ['Status: Overdue'], fyLabel: 'FY 2026-27', fileKey: 'selected-1' });
    expect(pdf.headers.get('content-disposition')).toContain('filings-selected-1.pdf');
    expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
    const xlsx = await call('xlsx', { rows: [row], fileKey: 'selected-1' });
    expect(xlsx.headers.get('content-disposition')).toContain('filings-selected-1.xlsx');
    expect(Buffer.from(await xlsx.arrayBuffer()).subarray(0, 2).toString()).toBe('PK');
  });
});
