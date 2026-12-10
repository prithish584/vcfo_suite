import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import type { AuthContext } from '@/auth/guards';
import { checklistViewerForRole, redactChecklistStateForViewer } from '@/lib/checklist/checklist-visibility';

/**
 * Scoping of the registration documents (no IDOR):
 *   client — its own engagement only; a foreign id is a 403 before any document query; nothing
 *            before the step is released; only shared rows or its own side's uploads;
 *   staff  — an engagement id is required and must pass `assertEngagementAccess`;
 *   developer — refused before any query.
 * Every query is filtered by the approved engagement id, never by the id the caller sent.
 */

type Call = { op: string; where?: SQL };
const calls: Call[] = [];
let results: unknown[][] = [];

function chain(call: Call): unknown {
  const c: Record<string, unknown> = {
    from: () => c,
    leftJoin: () => c,
    innerJoin: () => c,
    orderBy: () => c,
    limit: () => c,
    where: (w: SQL) => {
      call.where = w;
      return c;
    },
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(results.shift() ?? []).then(res, rej),
  };
  return c;
}
vi.mock('@/db/client', () => ({
  db: {
    select: () => {
      const call: Call = { op: 'select' };
      calls.push(call);
      return chain(call);
    },
  },
}));

const assertEngagementAccess = vi.fn();
const getMyEngagement = vi.fn();
vi.mock('@/db/repositories/engagements', () => ({
  assertEngagementAccess: (...a: unknown[]) => assertEngagementAccess(...a),
  getMyEngagement: (...a: unknown[]) => getMyEngagement(...a),
  listScopedEngagementIds: vi.fn(),
  checklistStateForViewer: (c: AuthContext, s: never) => redactChecklistStateForViewer(checklistViewerForRole(c.role), s),
}));
vi.mock('@/db/repositories/documents', () => ({ documentStorageKey: (k: string) => `store/${k}` }));
vi.mock('@/db/repositories/audit-events', () => ({ recordAuditEvent: vi.fn() }));
vi.mock('@/storage/s3', () => ({ bucketKey: (b: string, p: string) => `${b}/${p}` }));

const { listRegistrationDocuments } = await import('@/db/repositories/credentials/registration-documents');

const dialect = new PgDialect();
const OWN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01';
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02';
const CERT_PATH = `${OWN}/gstCertificateUrl/1712000000000-gst.pdf`;

function ctx(role: string): AuthContext {
  return { userId: `user-${role}`, email: `${role}@vcfo.local`, name: role, role: role as AuthContext['role'] };
}

const released = { status: 'completed', responses: { gstinNumber: '29ABCDE1234F1Z5', gstCertificateUrl: CERT_PATH } };

function engagementRow(slice: unknown) {
  return { id: OWN, companyName: 'Ember Technologies', checklistState: { 'reg-4': slice } };
}

const docRow = (over: Record<string, unknown> = {}) => ({
  id: 'd1',
  fileName: 'gst.pdf',
  objectKey: CERT_PATH,
  sizeBytes: 10,
  sharedWithClient: false,
  replacedAt: null,
  createdAt: new Date('2026-11-05T06:00:00Z'),
  uploaderRole: 'intern',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  results = [];
  getMyEngagement.mockResolvedValue({ id: OWN });
  assertEngagementAccess.mockImplementation(async (_c: AuthContext, id: string) =>
    id === OWN ? { ok: true, dbId: OWN, row: engagementRow(released) } : { ok: false, dbId: id, forbidden: true },
  );
});

describe('listRegistrationDocuments', () => {
  it('refuses a developer and a non-registration step before any query', async () => {
    await expect(listRegistrationDocuments(ctx('developer'), { engagementId: OWN, stepId: 'reg-4' })).rejects.toMatchObject({ status: 403 });
    await expect(listRegistrationDocuments(ctx('admin'), { engagementId: OWN, stepId: 'pre-1' })).rejects.toMatchObject({ status: 400 });
    expect(calls).toHaveLength(0);
  });

  it("refuses a client asking for another client's engagement, before any document query", async () => {
    await expect(listRegistrationDocuments(ctx('client'), { engagementId: OTHER, stepId: 'reg-4' })).rejects.toMatchObject({ status: 403 });
    expect(calls).toHaveLength(0);
  });

  it.each(['manager', 'intern'])('%s cannot read an engagement outside their scope', async (role) => {
    await expect(listRegistrationDocuments(ctx(role), { engagementId: OTHER, stepId: 'reg-4' })).rejects.toMatchObject({ status: 403 });
    expect(calls).toHaveLength(0);
  });

  it('staff must name the engagement', async () => {
    await expect(listRegistrationDocuments(ctx('admin'), { stepId: 'reg-4' })).rejects.toMatchObject({ status: 400 });
  });

  it('gives a client nothing before the step is released to it', async () => {
    assertEngagementAccess.mockResolvedValue({ ok: true, dbId: OWN, row: engagementRow({ status: 'in-progress', responses: {} }) });
    const out = await listRegistrationDocuments(ctx('client'), { stepId: 'reg-4' });
    expect(out.files).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('lists every file and version for staff, filtered by the approved engagement id', async () => {
    results = [
      [docRow(), docRow({ id: 'd0', objectKey: `${OWN}/gstCertificateUrl/1711000000000-old.pdf`, fileName: 'old.pdf', replacedAt: new Date(), createdAt: new Date('2026-10-01T00:00:00Z') })],
      [{ id: 'r1' }],
      [{ id: 'f1', fileName: 'pan.pdf', objectKey: 'engagement-documents/x/requests/r1/pan.pdf', sizeBytes: 5, uploadedAt: new Date('2026-09-01T00:00:00Z'), replacedAt: null }],
    ];
    const out = await listRegistrationDocuments(ctx('admin'), { engagementId: OWN, stepId: 'reg-4' });
    expect(out.files.map((f) => [f.fileName, f.certificate, f.current, f.source])).toEqual([
      ['gst.pdf', true, true, 'sbc'],
      ['old.pdf', false, false, 'sbc'],
      ['pan.pdf', false, true, 'client'],
    ]);
    expect(out.files[0]!.downloadUrl).toBe('/api/documents/d1/preview?download=1');
    expect(out.files[2]!.downloadUrl).toBe('/api/documents/preview?requestFileId=f1&download=1');
    for (const c of calls) {
      const q = dialect.sqlToQuery(c.where!);
      expect(q.params).toContain(OWN);
      expect(q.params).not.toContain(OTHER);
    }
  });

  it("shows a client only shared rows and its own side's uploads, by path", async () => {
    results = [
      [
        docRow({ id: 'staff-only', objectKey: `${OWN}/other/1712000000001-internal.pdf`, fileName: 'internal.pdf' }),
        docRow({ id: 'mine', objectKey: `${OWN}/gstDocs/1712000000002-rent.pdf`, fileName: 'rent.pdf', uploaderRole: 'client' }),
        docRow({ id: 'shared', objectKey: 'engagement-documents/x/shared.pdf', fileName: 'shared.pdf', sharedWithClient: true }),
      ],
      [],
    ];
    const out = await listRegistrationDocuments(ctx('client'), { stepId: 'reg-4' });
    const names = out.files.map((f) => f.fileName);
    expect(names).not.toContain('internal.pdf');
    expect(names).toEqual(expect.arrayContaining(['rent.pdf', 'shared.pdf', 'gst.pdf']));
    expect(out.files.find((f) => f.fileName === 'rent.pdf')!.downloadUrl).toContain('/api/documents/preview?path=');
    expect(out.files.find((f) => f.fileName === 'shared.pdf')!.downloadUrl).toBe('/api/documents/shared/preview?download=1');
  });

  it('ignores an answer path that points at another engagement', async () => {
    assertEngagementAccess.mockResolvedValue({
      ok: true,
      dbId: OWN,
      row: engagementRow({ ...released, responses: { gstCertificateUrl: `${OTHER}/gstCertificateUrl/1712000000000-theirs.pdf` } }),
    });
    results = [[], []];
    const out = await listRegistrationDocuments(ctx('admin'), { engagementId: OWN, stepId: 'reg-4' });
    expect(out.files).toEqual([]);
  });
});
