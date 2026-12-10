// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The registration documents routes and the filing proofs ZIP route: a signed-out caller gets 401
 * before any read, a bad id is a 400, a record of another client is refused with the
 * repository's status (the repository scopes by the caller), storage keys never reach the
 * browser, and the ZIP is bounded.
 */

type Ctx = { userId: string; role: string };
let caller: Ctx | null = { userId: 'c1', role: 'client' };
vi.mock('@/auth/guards', () => ({
  requireAuth: async () => (caller ? { ok: true, ctx: caller } : { ok: false, status: 401, error: 'Unauthorized' }),
}));

class CredentialsError extends Error {
  constructor(
    public code: string,
    public status: number,
    public extra: Record<string, unknown> = {},
  ) {
    super(code);
  }
}
const listRegistrationDocuments = vi.fn();
vi.mock('@/db/repositories/credentials', () => ({
  CredentialsError,
  listRegistrationDocuments: (...a: unknown[]) => listRegistrationDocuments(...a),
}));

class ComplianceNotFoundError extends Error {}
const listFilingProofFiles = vi.fn();
vi.mock('@/db/repositories/client-compliances', () => ({
  listFilingProofFiles: (...a: unknown[]) => listFilingProofFiles(...a),
  complianceErrorStatus: (e: unknown) => (e instanceof ComplianceNotFoundError ? 404 : null),
}));
const recordAuditEvent = vi.fn();
vi.mock('@/db/repositories/audit-events', () => ({ recordAuditEvent: (...a: unknown[]) => recordAuditEvent(...a) }));

const openObjectStream = vi.fn(async () => ({ body: new Blob([new Uint8Array([1, 2, 3])]).stream(), length: '3' }));
vi.mock('../../../app/api/documents/_lib/object-response', () => ({
  openObjectStream: (...a: unknown[]) => openObjectStream(...(a as [])),
  contentDisposition: (kind: string, name: string) => `${kind}; filename="${name}"`,
}));

const listRoute = await import('../../../app/api/registrations/[stepId]/documents/route');
const zipRoute = await import('../../../app/api/registrations/[stepId]/documents/zip/route');
const proofsZipRoute = await import('../../../app/api/client/compliances/[id]/proofs/zip/route');

const OWN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01';
const FILING = 'cccccccc-cccc-4ccc-8ccc-cccccccccc03';

const file = (over: Record<string, unknown> = {}) => ({
  id: 'doc:1',
  fileName: 'GST certificate.pdf',
  uploadedAt: '2026-11-05T06:00:00.000Z',
  source: 'sbc',
  certificate: true,
  current: true,
  downloadUrl: '/api/documents/1/preview?download=1',
  openUrl: '/api/documents/1/preview',
  sizeBytes: 3,
  storageKey: 'milestone-documents/secret/key.pdf',
  ...over,
});

const list = (stepId: string, q = '') => listRoute.GET(new Request(`http://x/api/registrations/${stepId}/documents${q}`), { params: Promise.resolve({ stepId }) });
const zip = (stepId: string, q = '') => zipRoute.GET(new Request(`http://x/api/registrations/${stepId}/documents/zip${q}`), { params: Promise.resolve({ stepId }) });
const proofsZip = (id: string) => proofsZipRoute.GET(new Request(`http://x/api/client/compliances/${id}/proofs/zip`), { params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  caller = { userId: 'c1', role: 'client' };
  listRegistrationDocuments.mockResolvedValue({ engagementId: OWN, companyName: 'Ember Technologies', stepId: 'reg-4', files: [file()] });
  listFilingProofFiles.mockResolvedValue({ engagementId: OWN, companyName: 'Ember Technologies', files: [{ fileName: 'ack.pdf', storageKey: 'k1', sizeBytes: 3, uploadedAt: null }] });
});

describe('GET /api/registrations/:stepId/documents', () => {
  it('is 401 for a signed-out caller, before any read', async () => {
    caller = null;
    expect((await list('reg-4')).status).toBe(401);
    expect(listRegistrationDocuments).not.toHaveBeenCalled();
  });

  it('is 400 for a step id that is not a registration step', async () => {
    expect((await list('step-1')).status).toBe(400);
    expect((await list('reg-4', `?engagementId=${'x'.repeat(81)}`)).status).toBe(400);
    expect(listRegistrationDocuments).not.toHaveBeenCalled();
  });

  it("refuses another client's engagement with the repository's status", async () => {
    listRegistrationDocuments.mockRejectedValue(new CredentialsError('forbidden', 403));
    const res = await list('reg-4', '?engagementId=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02');
    expect(res.status).toBe(403);
    expect(listRegistrationDocuments.mock.calls[0]![0]).toEqual(caller);
  });

  it('lists the files with their routes and never the storage key', async () => {
    const res = await list('reg-4', `?engagementId=${OWN}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { documents: Array<Record<string, unknown>> };
    expect(body.documents[0]).toMatchObject({ fileName: 'GST certificate.pdf', certificate: true, downloadUrl: '/api/documents/1/preview?download=1' });
    expect(JSON.stringify(body)).not.toContain('secret');
    expect(listRegistrationDocuments).toHaveBeenCalledWith(caller, { stepId: 'reg-4', engagementId: OWN });
  });
});

describe('GET /api/registrations/:stepId/documents/zip', () => {
  it('is 401 signed out and refuses another client', async () => {
    caller = null;
    expect((await zip('reg-4')).status).toBe(401);
    caller = { userId: 'c1', role: 'client' };
    listRegistrationDocuments.mockRejectedValue(new CredentialsError('forbidden', 403));
    expect((await zip('reg-4', '?engagementId=other')).status).toBe(403);
    expect(openObjectStream).not.toHaveBeenCalled();
  });

  it('sends a ZIP attachment of the listed files and audits it', async () => {
    const res = await zip('reg-4');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename=".*\.zip"/);
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(openObjectStream).toHaveBeenCalledWith('milestone-documents/secret/key.pdf');
    expect(recordAuditEvent).toHaveBeenCalled();
  });

  it('is 404 with no files and 413 over the bounds', async () => {
    listRegistrationDocuments.mockResolvedValue({ engagementId: OWN, companyName: null, stepId: 'reg-4', files: [] });
    expect((await zip('reg-4')).status).toBe(404);
    const many = Array.from({ length: 101 }, (_, i) => file({ id: `doc:${i}` }));
    listRegistrationDocuments.mockResolvedValue({ engagementId: OWN, companyName: null, stepId: 'reg-4', files: many });
    expect((await zip('reg-4')).status).toBe(413);
    listRegistrationDocuments.mockResolvedValue({ engagementId: OWN, companyName: null, stepId: 'reg-4', files: [file({ sizeBytes: 300 * 1024 * 1024 })] });
    expect((await zip('reg-4')).status).toBe(413);
    expect(openObjectStream).not.toHaveBeenCalled();
  });
});

describe('GET /api/client/compliances/:id/proofs/zip', () => {
  it('is 401 signed out and 400 for a bad id, before any read', async () => {
    caller = null;
    expect((await proofsZip(FILING)).status).toBe(401);
    caller = { userId: 'c1', role: 'client' };
    expect((await proofsZip('../etc')).status).toBe(400);
    expect(listFilingProofFiles).not.toHaveBeenCalled();
  });

  it("is 404 for another client's filing", async () => {
    listFilingProofFiles.mockRejectedValue(new ComplianceNotFoundError());
    expect((await proofsZip(FILING)).status).toBe(404);
    expect(listFilingProofFiles.mock.calls[0]![0]).toEqual(caller);
  });

  it('sends the proofs as one ZIP attachment', async () => {
    const res = await proofsZip(FILING);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="Filing-proofs_/);
    await res.arrayBuffer();
    expect(openObjectStream).toHaveBeenCalledWith('k1');
  });

  it('audits the download like the registration ZIP', async () => {
    const res = await proofsZip(FILING);
    await res.arrayBuffer();
    expect(recordAuditEvent).toHaveBeenCalledWith(caller, expect.objectContaining({ engagementId: OWN, action: 'compliances.proofs_zip' }));
  });
});

describe('ZIP routes rate limit', () => {
  it('answers 429 after 10 ZIPs a minute from one person, before any read', async () => {
    caller = { userId: 'zip-heavy', role: 'client' };
    for (let i = 0; i < 10; i += 1) {
      const res = i % 2 ? await zip('reg-4') : await proofsZip(FILING);
      expect(res.status).toBe(200);
      await res.arrayBuffer();
    }
    listRegistrationDocuments.mockClear();
    listFilingProofFiles.mockClear();
    expect((await zip('reg-4')).status).toBe(429);
    expect((await proofsZip(FILING)).status).toBe(429);
    expect(listRegistrationDocuments).not.toHaveBeenCalled();
    expect(listFilingProofFiles).not.toHaveBeenCalled();
    // Another person is not held back.
    caller = { userId: 'zip-light', role: 'client' };
    expect((await proofsZip(FILING)).status).toBe(200);
  });
});
