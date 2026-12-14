import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';
import {
  complianceEvidenceFiles,
  complianceImports,
  engagementLeads,
  engagementManagers,
  engagementOnboarding,
  profiles,
} from '@/db/schema';
import type { BulkCreateInput } from '@/lib/onboarding/bulk/types';

/**
 * The onboarding register repository (client onboarding M5): who may read the register and create
 * in bulk, how the register joins onboarding, team, imports and evidence, and what bulk create
 * hands `createProjectWithClient` (a standalone company unless a parent is named, a password
 * nobody is told, the folder link, and nothing sent).
 */

/** Rows each table returns to the next select. */
const tableRows = new Map<unknown, unknown[]>();

function chain(rows: () => unknown[]): unknown {
  const self: Record<string, unknown> = { then: (resolve: (value: unknown[]) => unknown) => resolve(rows()) };
  for (const m of ['where', 'limit', 'orderBy', 'groupBy', 'leftJoin']) self[m] = () => self;
  return self;
}

vi.mock('@/lib/password/client-temp-password', () => ({ clientTempPassword: async () => 'Test-Client-Temp-1' }));
vi.mock('@/db/client', () => ({
  db: {
    select: () => ({ from: (table: unknown) => chain(() => tableRows.get(table) ?? []) }),
  },
}));

const engagements = {
  listEngagements: vi.fn(),
  createProjectWithClient: vi.fn(),
  setSharepointFolder: vi.fn(),
};
vi.mock('@/db/repositories/engagements', () => ({
  listEngagements: (...a: unknown[]) => engagements.listEngagements(...a),
  createProjectWithClient: (...a: unknown[]) => engagements.createProjectWithClient(...a),
  setSharepointFolder: (...a: unknown[]) => engagements.setSharepointFolder(...a),
}));
const listInternOptions = vi.fn();
const listManagerOptions = vi.fn();
vi.mock('@/db/repositories/profiles', () => ({
  listInternOptions: (...a: unknown[]) => listInternOptions(...a),
  listManagerOptions: (...a: unknown[]) => listManagerOptions(...a),
}));
const requestComplianceRegenerate = vi.fn();
vi.mock('@/lib/compliance/regenerate-event', () => ({ requestComplianceRegenerate: (...a: unknown[]) => requestComplianceRegenerate(...a) }));

const repo = await import('./onboarding-register');

const admin: AuthContext = { userId: 'u-admin', email: 'a@sbcllp.in', name: 'Asha', role: 'admin' };
const manager: AuthContext = { userId: 'u-mgr', email: 'm@sbcllp.in', name: 'Mira', role: 'manager' };
const lead: AuthContext = { userId: 'u-lead', email: 'l@sbcllp.in', name: 'Lena', role: 'intern', internId: 'i-lena' };

const ENG = {
  id: '11111111-1111-4111-8111-111111111111',
  slug: 'nimbus',
  companyName: 'Nimbus Softworks India Private Limited',
  stage: 'Operational Readiness',
  complianceStartOn: '2026-04-01',
  internId: 'i-lena',
  managerId: 'u-mgr',
  sharepointFolderId: 'f-nimbus',
  sharepointFolderName: 'Nimbus (Nimbus Softworks India Private limited)',
};

const INPUT: BulkCreateInput = {
  companyName: 'Nimbus Softworks India Private Limited',
  clientEmail: 'name+nimbus@sbcllp.in',
  startPoint: 'compliances',
  incorporationDate: '2019-03-15',
  trackFrom: '2026-04-01',
  cin: null,
  leadIds: ['i-lena'],
  managerIds: ['u-mgr'],
  parentCompany: null,
  registeredAddress: null,
  folder: { id: 'f-nimbus', name: 'Nimbus (Nimbus Softworks India Private limited)' },
};

beforeEach(() => {
  vi.clearAllMocks();
  tableRows.clear();
  engagements.listEngagements.mockResolvedValue([ENG]);
  engagements.createProjectWithClient.mockResolvedValue({
    engagement: { id: 'eng-new', slug: 'nimbus', companyName: 'Nimbus Softworks India Private Limited' },
    clientId: 'cl-1',
    clientUserId: 'cu-1',
    existingClient: false,
  });
});

describe('listRegisterProjects', () => {
  it('refuses a project lead and a client', async () => {
    await expect(repo.listRegisterProjects(lead)).rejects.toThrow('not_permitted');
    await expect(repo.listRegisterProjects({ ...lead, role: 'client' })).rejects.toThrow('not_permitted');
    expect(engagements.listEngagements).not.toHaveBeenCalled();
  });

  it('reads the projects the scoped engagements list gives the manager, with onboarding, team, latest imports and evidence', async () => {
    tableRows.set(engagementOnboarding, [{ engagementId: ENG.id, startPhase: 'compliances', status: 'in_progress', steps: { start: { status: 'done' } }, liveAt: null }]);
    tableRows.set(engagementLeads, [{ engagementId: ENG.id, internId: 'i-ravi' }]);
    tableRows.set(engagementManagers, [{ engagementId: ENG.id, managerId: 'u-mgr' }]);
    tableRows.set(complianceImports, [
      { engagementId: ENG.id, kind: 'tracker', fileName: 'Compliance_Acme_v2.xlsx', status: 'preview', createdAt: new Date('2026-12-09T10:00:00Z'), publishedAt: null },
      { engagementId: ENG.id, kind: 'tracker', fileName: 'Compliance_Acme_v1.xlsx', status: 'failed', createdAt: new Date('2026-12-08T10:00:00Z'), publishedAt: null },
    ]);
    tableRows.set(complianceEvidenceFiles, [{ engagementId: ENG.id, files: 40, attached: 12 }]);
    tableRows.set(profiles, [
      { id: 'p-lena', internId: 'i-lena', name: 'Lena Lead', email: 'l@sbcllp.in' },
      { id: 'p-ravi', internId: 'i-ravi', name: 'Ravi', email: 'r@sbcllp.in' },
      { id: 'u-mgr', internId: null, name: 'Mira', email: 'm@sbcllp.in' },
    ]);
    const [p] = await repo.listRegisterProjects(manager);
    expect(engagements.listEngagements).toHaveBeenCalledWith(manager);
    expect(p).toEqual({
      id: ENG.id,
      slug: 'nimbus',
      companyName: 'Nimbus Softworks India Private Limited',
      stage: 'Operational Readiness',
      startPoint: 'compliances',
      complianceStartOn: '2026-04-01',
      leads: ['Lena Lead', 'Ravi'],
      managers: ['Mira'],
      sharepointFolderId: 'f-nimbus',
      sharepointFolderName: 'Nimbus (Nimbus Softworks India Private limited)',
      onboarding: { status: 'in_progress', steps: { start: { status: 'done' } }, liveAt: null },
      tracker: { fileName: 'Compliance_Acme_v2.xlsx', status: 'preview', createdAt: '2026-12-09T10:00:00.000Z', publishedAt: null },
      evidence: null,
      evidenceAttached: 12,
      evidenceFiles: 40,
    });
  });

  it('reads nothing more when the person has no projects', async () => {
    engagements.listEngagements.mockResolvedValue([]);
    expect(await repo.listRegisterProjects(admin)).toEqual([]);
  });
});

describe('bulkCreateLookups', () => {
  it('is for firm admins only, never a manager or a chat read copy', async () => {
    await expect(repo.bulkCreateLookups(manager)).rejects.toThrow('not_permitted');
    await expect(repo.bulkCreateLookups({ ...admin, chat: true })).rejects.toThrow('not_permitted');
  });

  it('gives the leads, managers, projects and every email in use, lower case', async () => {
    listInternOptions.mockResolvedValue([{ id: 'i-lena', profileId: 'p-lena', name: 'Lena', email: 'l@sbcllp.in' }]);
    listManagerOptions.mockResolvedValue([{ id: 'u-mgr', name: 'Mira', email: 'm@sbcllp.in' }]);
    tableRows.set(profiles, [{ email: 'Someone@SBCLLP.in ' }]);
    const out = await repo.bulkCreateLookups(admin);
    expect(out.leads).toEqual([{ id: 'i-lena', name: 'Lena', email: 'l@sbcllp.in' }]);
    expect(out.managers).toEqual([{ id: 'u-mgr', name: 'Mira', email: 'm@sbcllp.in' }]);
    expect(out.projects).toEqual([{ id: ENG.id, companyName: ENG.companyName, sharepointFolderId: 'f-nimbus' }]);
    expect([...out.takenEmails]).toEqual(['someone@sbcllp.in']);
  });
});

describe('createOnboardingProject', () => {
  const link = { driveId: 'drive-1', folderId: 'f-nimbus', folderName: 'Nimbus (Nimbus Softworks India Private limited)' };

  it('is for firm admins only', async () => {
    await expect(repo.createOnboardingProject(manager, INPUT, link)).rejects.toThrow('not_permitted');
    expect(engagements.createProjectWithClient).not.toHaveBeenCalled();
  });

  it('creates a standalone company at its start with a password nobody is told, then links the folder', async () => {
    const out = await repo.createOnboardingProject(admin, INPUT, link);
    const [ctx, input, opts] = engagements.createProjectWithClient.mock.calls[0]!;
    expect(ctx).toBe(admin);
    expect(input).toMatchObject({
      companyName: 'Nimbus Softworks India Private Limited',
      companyType: 'domestic',
      ownershipType: 'independent',
      clientEmail: 'name+nimbus@sbcllp.in',
      clientName: 'Nimbus Softworks India Private Limited',
      internIds: ['i-lena'],
      managerIds: ['u-mgr'],
      startPoint: 'compliances',
      incorporationDate: '2019-03-15',
      trackFrom: '2026-04-01',
    });
    // The shared client temporary password (Secrets Manager), changed at first sign-in.
    expect(input.clientPassword).toBe('Test-Client-Temp-1');
    expect(opts).toEqual({ origin: 'form' });
    expect(engagements.setSharepointFolder).toHaveBeenCalledWith(admin, 'eng-new', link);
    // A later start builds its calendar inside createProjectWithClient, not here.
    expect(requestComplianceRegenerate).not.toHaveBeenCalled();
    expect(out).toEqual({ engagementId: 'eng-new', slug: 'nimbus', companyName: 'Nimbus Softworks India Private Limited', clientUserId: 'cu-1', folderLinked: true, folderNote: null });
  });

  it('makes a subsidiary when a parent is named, and builds the calendar of an Incorporation start', async () => {
    await repo.createOnboardingProject(admin, { ...INPUT, startPoint: 'incorporation', incorporationDate: null, trackFrom: null, parentCompany: 'Acme Inc', registeredAddress: '1 Main Road' }, null);
    expect(engagements.createProjectWithClient.mock.calls[0]![1]).toMatchObject({
      companyType: 'foreign',
      ownershipType: 'subsidiary',
      parentEntityName: 'Acme Inc',
      subsidiaryLegalName: 'Nimbus Softworks India Private Limited',
      subsidiaryRegisteredAddress: '1 Main Road',
      startPoint: 'incorporation',
    });
    expect(engagements.setSharepointFolder).not.toHaveBeenCalled();
    expect(requestComplianceRegenerate).toHaveBeenCalledWith('eng-new');
  });

  it('keeps the project when the folder link fails, and says so', async () => {
    engagements.setSharepointFolder.mockRejectedValueOnce(new Error('boom'));
    const out = await repo.createOnboardingProject(admin, INPUT, link);
    expect(out).toMatchObject({ folderLinked: false, folderNote: expect.stringMatching(/could not be linked/) });
  });
});
