import { describe, expect, it } from 'vitest';
import { mergeRegister, registerCells, registerCounts, type RegisterProject } from './register';

const project = (over: Partial<RegisterProject> & Pick<RegisterProject, 'id' | 'companyName'>): RegisterProject => ({
  slug: over.id,
  stage: 'Operational Readiness',
  startPoint: 'compliances',
  complianceStartOn: '2026-04-01',
  leads: ['Asha Rao'],
  managers: ['Meera Iyer'],
  sharepointFolderId: null,
  sharepointFolderName: null,
  onboarding: null,
  tracker: null,
  evidence: null,
  evidenceAttached: 0,
  evidenceFiles: 0,
  ...over,
});

const FOLDERS = [
  { id: 'f-acme', name: 'Acme Robotics' },
  { id: 'f-kestrel', name: 'Kestrel Analytics' },
  { id: 'f-nimbus', name: 'Nimbus (Nimbus Softworks India Private limited)' },
];

describe('mergeRegister', () => {
  it('puts each folder next to the project linked to it, or the one its name matches', () => {
    const rows = mergeRegister(FOLDERS, [
      project({ id: 'p-nimbus', companyName: 'Nimbus Softworks India Private Limited', sharepointFolderId: 'f-nimbus', sharepointFolderName: 'Nimbus (Nimbus Softworks India Private limited)' }),
      project({ id: 'p-kestrel', companyName: 'Kestrel Analytics Pvt Ltd' }),
    ]);
    expect(rows.map((r) => [r.folder?.name, r.project?.id ?? null, r.match])).toEqual([
      ['Acme Robotics', null, 'none'],
      ['Kestrel Analytics', 'p-kestrel', 'name'],
      ['Nimbus (Nimbus Softworks India Private limited)', 'p-nimbus', 'linked'],
    ]);
  });

  it('lists projects no folder holds after the folders, including links to folders outside Clients', () => {
    const rows = mergeRegister(FOLDERS, [
      project({ id: 'p-zeta', companyName: 'Zeta Foods' }),
      project({ id: 'p-moved', companyName: 'Moved Co', sharepointFolderId: 'f-elsewhere', sharepointFolderName: 'Moved Co (old)' }),
    ]);
    expect(rows.slice(3).map((r) => [r.project?.id, r.folder?.name ?? null, r.match])).toEqual([
      ['p-moved', 'Moved Co (old)', 'linked'],
      ['p-zeta', null, 'none'],
    ]);
  });

  it('never gives one folder to two projects', () => {
    const rows = mergeRegister(FOLDERS, [
      project({ id: 'p-a', companyName: 'Acme Robotics Pvt Ltd', sharepointFolderId: 'f-acme' }),
      project({ id: 'p-b', companyName: 'Acme Robotics Private Limited' }),
    ]);
    expect(rows.find((r) => r.folder?.id === 'f-acme')!.project!.id).toBe('p-a');
    expect(rows.find((r) => r.project?.id === 'p-b')!.folder).toBeNull();
  });

  it('lists the projects only when SharePoint was not read', () => {
    const rows = mergeRegister(null, [
      project({ id: 'p-b', companyName: 'Beta', sharepointFolderId: 'f-b', sharepointFolderName: 'Beta' }),
      project({ id: 'p-a', companyName: 'Alpha' }),
    ]);
    expect(rows.map((r) => [r.project?.id, r.match])).toEqual([
      ['p-a', 'unchecked'],
      ['p-b', 'linked'],
    ]);
  });
});

describe('registerCells', () => {
  it('says "No project" for a folder alone', () => {
    const [row] = mergeRegister([{ id: 'f', name: 'Folder' }], []);
    expect(registerCells(row!).live).toEqual({ text: 'No project', tone: 'idle' });
  });

  it('shows the tracker file, the import status, the evidence attached and live', () => {
    const [row] = mergeRegister(null, [
      project({
        id: 'p',
        companyName: 'Acme',
        onboarding: { status: 'live', steps: {}, liveAt: '2026-12-09T10:00:00Z' },
        tracker: { fileName: 'Compliance_Acme.xlsx', status: 'published', createdAt: '2026-12-09T09:00:00Z', publishedAt: '2026-12-09T09:30:00Z' },
        evidenceAttached: 12,
        evidenceFiles: 40,
      }),
    ]);
    const cells = registerCells(row!);
    expect(cells.phase.text).toBe('Compliances');
    expect(cells.trackFrom).toBe('2026-04-01');
    expect(cells.tracker).toEqual({ text: 'Compliance_Acme.xlsx', tone: 'ok' });
    expect(cells.importStatus).toEqual({ text: 'Published', tone: 'ok' });
    expect(cells.evidence).toEqual({ text: '12 attached', tone: 'ok' });
    expect(cells.live).toEqual({ text: 'Live', tone: 'ok' });
  });

  it('falls back to the onboarding steps when nothing was imported', () => {
    const [row] = mergeRegister(null, [
      project({
        id: 'p',
        companyName: 'Client B',
        onboarding: { status: 'in_progress', steps: { import: { status: 'skipped' }, evidence: { status: 'done' } }, liveAt: null },
      }),
    ]);
    const cells = registerCells(row!);
    expect(cells.tracker.text).toBe('Not used');
    expect(cells.importStatus.text).toBe('Skipped');
    expect(cells.evidence.text).toBe('Done');
    expect(cells.live.text).toBe('In progress');
  });

  it('has no track-from month for an Incorporation start', () => {
    const [row] = mergeRegister(null, [project({ id: 'p', companyName: 'New Co', startPoint: 'incorporation', complianceStartOn: null })]);
    expect(registerCells(row!).trackFrom).toBeNull();
    expect(registerCells(row!).live.text).toBe('Not started');
  });
});

describe('registerCounts', () => {
  it('counts folders, projects and where onboarding stands', () => {
    const rows = mergeRegister(FOLDERS, [
      project({ id: 'p1', companyName: 'Acme Robotics', onboarding: { status: 'live', steps: {}, liveAt: null } }),
      project({ id: 'p2', companyName: 'Kestrel Analytics', onboarding: { status: 'in_progress', steps: {}, liveAt: null } }),
      project({ id: 'p3', companyName: 'Zeta Foods' }),
    ]);
    expect(registerCounts(rows)).toEqual({ rows: 4, folders: 3, withProject: 3, noProject: 1, live: 1, inProgress: 1, notStarted: 1 });
  });
});
