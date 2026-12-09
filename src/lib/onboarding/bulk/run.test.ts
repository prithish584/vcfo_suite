// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppRole, AuthContext } from '@/auth/guards';

/**
 * The register and bulk-create routes and their server module (client onboarding M5): who may call
 * them, SharePoint read as the person with a fallback when they have no Microsoft 365 connection,
 * and a chunk that creates only ready rows, links folders, audits each project and sends nothing.
 */

let caller: AuthContext | null = null;
vi.mock('@/auth/guards', () => {
  const requireAnyRole = async (...roles: AppRole[]) => {
    if (!caller) return { ok: false, status: 401, error: 'Unauthorized' };
    if (roles.includes(caller.role) || (caller.role === 'super_admin' && roles.includes('admin'))) return { ok: true, ctx: caller };
    return { ok: false, status: 403, error: 'Forbidden' };
  };
  return {
    requireAnyRole,
    requireAdmin: () => requireAnyRole('admin'),
    requireAdminOrManager: () => requireAnyRole('super_admin', 'admin', 'manager'),
  };
});

const recordAuditEvent = vi.fn(async () => undefined);
vi.mock('@/db/repositories/audit-events', () => ({ recordAuditEvent: (...a: unknown[]) => recordAuditEvent(...(a as [])) }));

const repo = {
  listRegisterProjects: vi.fn(),
  bulkCreateLookups: vi.fn(),
  createOnboardingProject: vi.fn(),
};
vi.mock('@/db/repositories/onboarding-register', () => ({
  listRegisterProjects: (...a: unknown[]) => repo.listRegisterProjects(...a),
  bulkCreateLookups: (...a: unknown[]) => repo.bulkCreateLookups(...a),
  createOnboardingProject: (...a: unknown[]) => repo.createOnboardingProject(...a),
}));

class SharepointRefused extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
const sharepoint = { openClientsRoot: vi.fn(), listClientFolders: vi.fn() };
vi.mock('@/lib/sharepoint/client-folder', () => ({
  SharepointRefused,
  SHAREPOINT_COPY: { not_connected: 'Connect Microsoft 365 in Settings > Connections first.' },
  openClientsRoot: (...a: unknown[]) => sharepoint.openClientsRoot(...a),
  listClientFolders: (...a: unknown[]) => sharepoint.listClientFolders(...a),
}));

const { GET } = await import('../../../../app/api/onboarding/register/route');
const { POST: PREVIEW } = await import('../../../../app/api/onboarding/bulk/preview/route');
const { POST: CREATE } = await import('../../../../app/api/onboarding/bulk/route');

const admin: AuthContext = { userId: 'u-admin', email: 'a@sbcllp.in', name: 'Asha', role: 'admin' };
const superAdmin: AuthContext = { ...admin, userId: 'u-super', role: 'super_admin' };
const manager: AuthContext = { userId: 'u-mgr', email: 'm@sbcllp.in', name: 'Mira', role: 'manager' };
const lead: AuthContext = { userId: 'u-lead', email: 'l@sbcllp.in', name: 'Lena', role: 'intern', internId: 'i-lena' };

const HEADER = 'Folder,Company,Client email,Start phase,Track from,Incorporation date,CIN,Lead,Manager';
const CSV = [
  HEADER,
  'Nimbus (Nimbus Softworks India Private limited),Nimbus Softworks India Private Limited,name+nimbus@sbcllp.in,Compliances,Apr 2026,15-03-2019,,l@sbcllp.in,m@sbcllp.in',
  'Acme Robotics,Acme Robotics Pvt Ltd,,Registrations,Apr 2026,01-04-2020,,l@sbcllp.in,m@sbcllp.in',
  ',Zeta Foods Pvt Ltd,name+zeta@sbcllp.in,Incorporation,,,,l@sbcllp.in,m@sbcllp.in',
].join('\n');

const post = (handler: (r: Request) => Promise<Response>, body: unknown) =>
  handler(new Request('http://x', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));

beforeEach(() => {
  vi.clearAllMocks();
  caller = admin;
  sharepoint.openClientsRoot.mockResolvedValue({ access: 'token', driveId: 'drive-1', rootId: 'root-1' });
  sharepoint.listClientFolders.mockResolvedValue([
    { id: 'f-nimbus', name: 'Nimbus (Nimbus Softworks India Private limited)' },
    { id: 'f-acme', name: 'Acme Robotics' },
  ]);
  repo.listRegisterProjects.mockResolvedValue([]);
  repo.bulkCreateLookups.mockResolvedValue({
    leads: [{ id: 'i-lena', name: 'Lena', email: 'l@sbcllp.in' }],
    managers: [{ id: 'u-mgr', name: 'Mira', email: 'm@sbcllp.in' }],
    projects: [],
    takenEmails: new Set<string>(),
  });
  repo.createOnboardingProject.mockImplementation(async (_ctx: unknown, input: { companyName: string }, link: unknown) => ({
    engagementId: `eng-${input.companyName.split(' ')[0]!.toLowerCase()}`,
    slug: input.companyName.split(' ')[0]!.toLowerCase(),
    companyName: input.companyName,
    clientUserId: 'cu-1',
    folderLinked: Boolean(link),
    folderNote: null,
  }));
});

describe('GET /api/onboarding/register', () => {
  it('lets admins and managers in, and refuses a lead and a client before reading anything', async () => {
    for (const who of [admin, superAdmin, manager]) {
      caller = who;
      expect((await GET()).status).toBe(200);
    }
    for (const who of [lead, { ...lead, role: 'client' as const }]) {
      caller = who;
      repo.listRegisterProjects.mockClear();
      expect((await GET()).status).toBe(403);
      expect(repo.listRegisterProjects).not.toHaveBeenCalled();
    }
  });

  it('lists every folder beside its project, read with the person’s own SharePoint access', async () => {
    caller = manager;
    repo.listRegisterProjects.mockResolvedValue([
      {
        id: 'eng-nimbus',
        slug: 'nimbus',
        companyName: 'Nimbus Softworks India Private Limited',
        stage: 'Operational Readiness',
        startPoint: 'compliances',
        complianceStartOn: '2026-04-01',
        leads: [],
        managers: [],
        sharepointFolderId: 'f-nimbus',
        sharepointFolderName: 'Nimbus (Nimbus Softworks India Private limited)',
        onboarding: null,
        tracker: null,
        evidence: null,
        evidenceAttached: 0,
        evidenceFiles: 0,
      },
    ]);
    const body = await (await GET()).json();
    expect(sharepoint.openClientsRoot).toHaveBeenCalledWith(manager);
    expect(repo.listRegisterProjects).toHaveBeenCalledWith(manager);
    expect(body.sharepoint).toEqual({ state: 'ok', folders: 2 });
    expect(body.canCreate).toBe(false);
    // Folders keep the order `listClientFolders` gives them.
    expect(body.rows.map((r: { folder: { id: string } | null; project: { id: string } | null }) => [r.folder?.id, r.project?.id ?? null])).toEqual([
      ['f-nimbus', 'eng-nimbus'],
      ['f-acme', null],
    ]);
  });

  it('lists the projects only, with the reason, when the person has no Microsoft 365 connection', async () => {
    sharepoint.openClientsRoot.mockRejectedValue(new SharepointRefused('not_connected'));
    const body = await (await GET()).json();
    expect(body.sharepoint).toEqual({ state: 'off', code: 'not_connected', message: 'Connect Microsoft 365 in Settings > Connections first.' });
    expect(body.canCreate).toBe(true);
    expect(body.rows).toEqual([]);
  });
});

describe('POST /api/onboarding/bulk/preview', () => {
  it('refuses a manager: only firm admins create in bulk', async () => {
    caller = manager;
    expect((await post(PREVIEW, { csv: CSV })).status).toBe(403);
    expect(repo.bulkCreateLookups).not.toHaveBeenCalled();
  });

  it('checks every row and creates nothing', async () => {
    const res = await post(PREVIEW, { csv: CSV });
    expect(res.status).toBe(200);
    const { preview } = await res.json();
    expect(preview.counts).toEqual({ ready: 2, draft: 1, exists: 0, error: 0 });
    expect(preview.rows.map((r: { rowNumber: number; status: string }) => [r.rowNumber, r.status])).toEqual([
      [2, 'ready'],
      [3, 'draft'],
      [4, 'ready'],
    ]);
    expect(repo.createOnboardingProject).not.toHaveBeenCalled();
  });

  it('refuses an empty body', async () => {
    expect((await post(PREVIEW, { csv: '' })).status).toBe(400);
  });
});

describe('POST /api/onboarding/bulk', () => {
  it('creates the ready rows of the chunk, links the folder, audits each one and skips the draft with its reason', async () => {
    const res = await post(CREATE, { csv: CSV, rows: [2, 3, 4] });
    expect(res.status).toBe(200);
    const { results } = await res.json();
    expect(results).toEqual([
      { rowNumber: 2, status: 'created', engagementId: 'eng-nimbus', slug: 'nimbus', companyName: 'Nimbus Softworks India Private Limited', folderLinked: true, note: null },
      { rowNumber: 3, status: 'skipped', reason: 'No client email, so the row stays a draft. Add an email to create it.' },
      { rowNumber: 4, status: 'created', engagementId: 'eng-zeta', slug: 'zeta', companyName: 'Zeta Foods Pvt Ltd', folderLinked: false, note: null },
    ]);
    expect(repo.createOnboardingProject).toHaveBeenCalledTimes(2);
    expect(repo.createOnboardingProject).toHaveBeenNthCalledWith(
      1,
      admin,
      expect.objectContaining({ companyName: 'Nimbus Softworks India Private Limited', startPoint: 'compliances', trackFrom: '2026-04-01', incorporationDate: '2019-03-15' }),
      { driveId: 'drive-1', folderId: 'f-nimbus', folderName: 'Nimbus (Nimbus Softworks India Private limited)' },
    );
    expect(recordAuditEvent).toHaveBeenCalledTimes(2);
    expect(recordAuditEvent).toHaveBeenCalledWith(
      admin,
      expect.objectContaining({ action: 'engagement.create', engagementId: 'eng-nimbus', metadata: expect.objectContaining({ origin: 'onboarding_bulk', welcomeEmailSent: false }) }),
    );
  });

  it('skips a row created by an earlier chunk, because it is checked again first', async () => {
    repo.bulkCreateLookups.mockResolvedValue({
      leads: [{ id: 'i-lena', name: 'Lena', email: 'l@sbcllp.in' }],
      managers: [{ id: 'u-mgr', name: 'Mira', email: 'm@sbcllp.in' }],
      projects: [{ id: 'eng-nimbus', companyName: 'Nimbus Softworks India Private Limited', sharepointFolderId: 'f-nimbus' }],
      takenEmails: new Set(['name+nimbus@sbcllp.in']),
    });
    const { results } = await (await post(CREATE, { csv: CSV, rows: [2] })).json();
    expect(results[0]).toMatchObject({ rowNumber: 2, status: 'skipped' });
    expect(repo.createOnboardingProject).not.toHaveBeenCalled();
  });

  it('reports a failed row in plain words and carries on with the next', async () => {
    repo.createOnboardingProject.mockRejectedValueOnce(new Error('email_already_registered'));
    const { results } = await (await post(CREATE, { csv: CSV, rows: [2, 4] })).json();
    expect(results[0]).toEqual({ rowNumber: 2, status: 'failed', error: 'The client email already signs in to the app.' });
    expect(results[1]).toMatchObject({ rowNumber: 4, status: 'created' });
  });

  it('creates without folder links when SharePoint cannot be read', async () => {
    sharepoint.openClientsRoot.mockRejectedValue(new SharepointRefused('not_connected'));
    const { results } = await (await post(CREATE, { csv: CSV, rows: [2] })).json();
    expect(results[0]).toMatchObject({ status: 'created', folderLinked: false });
    expect(repo.createOnboardingProject).toHaveBeenCalledWith(admin, expect.objectContaining({ folder: null }), null);
  });

  it('takes at most five rows a call and refuses a manager', async () => {
    expect((await post(CREATE, { csv: CSV, rows: [1, 2, 3, 4, 5, 6] })).status).toBe(400);
    caller = manager;
    expect((await post(CREATE, { csv: CSV, rows: [2] })).status).toBe(403);
    expect(repo.createOnboardingProject).not.toHaveBeenCalled();
  });

  it('refuses a file without the required columns', async () => {
    const res = await post(CREATE, { csv: 'Company\nAcme\n', rows: [2] });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'missing_columns' });
  });
});
