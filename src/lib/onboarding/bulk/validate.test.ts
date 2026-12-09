import { describe, expect, it } from 'vitest';
import { readOnboardingCsv } from './csv';
import type { BulkLookups } from './types';
import { companyFromFolder, matchPeople, planBulkRows, previewBulk } from './validate';

const HEADER = 'Folder,Company,Client email,Start phase,Track from,Incorporation date,CIN,Lead,Manager';

const lookups = (over: Partial<BulkLookups> = {}): BulkLookups => ({
  leads: [
    { id: 'i-asha', name: 'Asha Rao', email: 'asha@sbcllp.in' },
    { id: 'i-ravi', name: 'Ravi Kumar', email: 'ravi@sbcllp.in' },
    { id: 'i-ravi2', name: 'Ravi Kumar', email: 'ravi.k@sbcllp.in' },
  ],
  managers: [{ id: 'm-meera', name: 'Meera Iyer', email: 'meera@sbcllp.in' }],
  projects: [{ id: 'eng-old', companyName: 'Kestrel Analytics Pvt Ltd', sharepointFolderId: 'f-linked' }],
  takenEmails: new Set(['asha@sbcllp.in', 'taken+client@sbcllp.in']),
  folders: [
    { id: 'f-nimbus', name: 'Nimbus (Nimbus Softworks India Private limited)' },
    { id: 'f-acme', name: 'Acme Robotics' },
    { id: 'f-linked', name: 'Kestrel Analytics' },
  ],
  today: '2026-12-09',
  firmDomains: ['sbcllp.in'],
  clientMessagesOn: false,
  ...over,
});

const plan = (lines: string[], over: Partial<BulkLookups> = {}) => planBulkRows(readOnboardingCsv([HEADER, ...lines].join('\n')), lookups(over));

const NIMBUS = 'Nimbus (Nimbus Softworks India Private limited),Nimbus Softworks India Private Limited,name+nimbus@sbcllp.in,Compliances,Apr 2026,15-03-2019,U72200TG2019PTC000001,asha@sbcllp.in,Meera Iyer';

describe('planBulkRows: a ready row', () => {
  it('turns the Acme row into a Compliances start from April 2026, linked to its folder', () => {
    const [row] = plan([NIMBUS]);
    expect(row!.status).toBe('ready');
    expect(row!.reasons).toEqual([]);
    expect(row!.warnings).toEqual([]);
    expect(row!.create).toEqual({
      companyName: 'Nimbus Softworks India Private Limited',
      clientEmail: 'name+nimbus@sbcllp.in',
      startPoint: 'compliances',
      incorporationDate: '2019-03-15',
      trackFrom: '2026-04-01',
      cin: 'U72200TG2019PTC000001',
      leadIds: ['i-asha'],
      managerIds: ['m-meera'],
      parentCompany: null,
      registeredAddress: null,
      folder: { id: 'f-nimbus', name: 'Nimbus (Nimbus Softworks India Private limited)' },
    });
  });

  it('defaults the track-from month to 1 April of this financial year, and says so', () => {
    const [row] = plan(['Acme Robotics,Acme Robotics Pvt Ltd,name+acme@sbcllp.in,Registrations,,01-04-2020,,asha@sbcllp.in,meera@sbcllp.in']);
    expect(row!.status).toBe('ready');
    expect(row!.create!.trackFrom).toBe('2026-04-01');
    expect(row!.warnings.join(' ')).toMatch(/tracked from 2026-04/);
  });

  it('ignores the dates of an Incorporation start, with a warning', () => {
    const [row] = plan(['Acme Robotics,Acme Robotics Pvt Ltd,name+acme@sbcllp.in,Incorporation,Apr 2026,01-04-2020,,asha@sbcllp.in,meera@sbcllp.in']);
    expect(row!.status).toBe('ready');
    expect(row!.create).toMatchObject({ startPoint: 'incorporation', incorporationDate: null, trackFrom: null });
    expect(row!.warnings).toContain('The dates are not used for an Incorporation start.');
  });

  it('takes the company from the folder when the column is empty', () => {
    const [row] = plan(['Nimbus (Nimbus Softworks India Private limited),,name+nimbus@sbcllp.in,Compliances,Apr 2026,15-03-2019,,asha@sbcllp.in,meera@sbcllp.in']);
    expect(row!.status).toBe('ready');
    expect(row!.create!.companyName).toBe('Nimbus Softworks India Private limited');
  });

  it('finds the folder by the company name when the folder column is empty', () => {
    const [row] = plan([',Acme Robotics Private Limited,name+acme@sbcllp.in,Compliances,Apr 2026,01-04-2020,,asha@sbcllp.in,meera@sbcllp.in']);
    expect(row!.create!.folder).toEqual({ id: 'f-acme', name: 'Acme Robotics' });
    expect(row!.warnings.join(' ')).toMatch(/found by the company name/);
  });

  it('creates without a link when SharePoint could not be read, and says the folder was not checked', () => {
    const [row] = plan([NIMBUS], { folders: null });
    expect(row!.status).toBe('ready');
    expect(row!.create!.folder).toBeNull();
    expect(row!.warnings.join(' ')).toMatch(/not checked/);
  });

  it('warns when a client email is outside the firm while client messages are off, and not when they are on', () => {
    const line = 'Acme Robotics,Acme Robotics Pvt Ltd,accounts@acme.example,Compliances,Apr 2026,01-04-2020,,asha@sbcllp.in,meera@sbcllp.in';
    expect(plan([line])[0]!.warnings.join(' ')).toMatch(/Client messages are off/);
    expect(plan([line], { clientMessagesOn: true })[0]!.warnings.join(' ')).not.toMatch(/Client messages are off/);
    expect(plan([line])[0]!.status).toBe('ready');
  });

  it('accepts several leads separated by semicolons', () => {
    const [row] = plan(['Acme Robotics,Acme Robotics Pvt Ltd,name+acme@sbcllp.in,Compliances,Apr 2026,01-04-2020,,"asha@sbcllp.in; ravi@sbcllp.in",meera@sbcllp.in']);
    expect(row!.create!.leadIds).toEqual(['i-asha', 'i-ravi']);
  });

  it('makes a subsidiary when a parent company is named, with its registered address', () => {
    const csv = [
      `${HEADER},Parent company,Registered address`,
      'Acme Robotics,Acme Robotics Pvt Ltd,name+acme@sbcllp.in,Compliances,Apr 2026,01-04-2020,,asha@sbcllp.in,meera@sbcllp.in,Acme Inc,"1 Main Road, Pune"',
    ].join('\n');
    const [row] = planBulkRows(readOnboardingCsv(csv), lookups());
    expect(row!.status).toBe('ready');
    expect(row!.create).toMatchObject({ parentCompany: 'Acme Inc', registeredAddress: '1 Main Road, Pune' });
  });
});

describe('planBulkRows: drafts, existing projects and errors', () => {
  it('keeps a row with no client email as a draft, with the reason', () => {
    const [row] = plan(['Acme Robotics,Acme Robotics Pvt Ltd,,Compliances,Apr 2026,01-04-2020,,asha@sbcllp.in,meera@sbcllp.in']);
    expect(row!.status).toBe('draft');
    expect(row!.reasons[0]).toMatch(/No client email/);
    expect(row!.create).toBeNull();
  });

  it('skips a folder already linked to a project', () => {
    const [row] = plan(['Kestrel Analytics,Kestrel Holdings,name+k@sbcllp.in,Compliances,Apr 2026,01-04-2020,,asha@sbcllp.in,meera@sbcllp.in']);
    expect(row!.status).toBe('exists');
    expect(row!.existingProjectId).toBe('eng-old');
    expect(row!.reasons[0]).toMatch(/already linked/);
  });

  it('skips a company already in the app, whatever its suffix', () => {
    const [row] = plan([',Kestrel Analytics Private Limited,name+k@sbcllp.in,Compliances,Apr 2026,01-04-2020,,asha@sbcllp.in,meera@sbcllp.in'], { folders: null });
    expect(row!.status).toBe('exists');
    expect(row!.reasons[0]).toMatch(/already in the app/);
  });

  it.each([
    ['a missing start phase', 'Acme,Acme Pvt Ltd,name+a@sbcllp.in,,Apr 2026,01-04-2020,,asha@sbcllp.in,meera@sbcllp.in', /start phase is missing/],
    ['an unknown start phase', 'Acme,Acme Pvt Ltd,name+a@sbcllp.in,Audit,Apr 2026,01-04-2020,,asha@sbcllp.in,meera@sbcllp.in', /not a start phase/],
    ['a later start with no incorporation date', 'Acme,Acme Pvt Ltd,name+a@sbcllp.in,Compliances,Apr 2026,,,asha@sbcllp.in,meera@sbcllp.in', /needs the incorporation date/],
    ['an impossible incorporation date', 'Acme,Acme Pvt Ltd,name+a@sbcllp.in,Compliances,Apr 2026,31-06-2020,,asha@sbcllp.in,meera@sbcllp.in', /not a date/],
    ['an incorporation date in the future', 'Acme,Acme Pvt Ltd,name+a@sbcllp.in,Compliances,Apr 2026,01-01-2027,,asha@sbcllp.in,meera@sbcllp.in', /in the future/],
    ['an unreadable track-from month', 'Acme,Acme Pvt Ltd,name+a@sbcllp.in,Compliances,someday,01-04-2020,,asha@sbcllp.in,meera@sbcllp.in', /not a month/],
    ['a wrong CIN', 'Acme,Acme Pvt Ltd,name+a@sbcllp.in,Compliances,Apr 2026,01-04-2020,ABC123,asha@sbcllp.in,meera@sbcllp.in', /not a CIN/],
    ['a bad email', 'Acme,Acme Pvt Ltd,not-an-email,Compliances,Apr 2026,01-04-2020,,asha@sbcllp.in,meera@sbcllp.in', /not an email/],
    ['an email that already signs in', 'Acme,Acme Pvt Ltd,Taken+Client@sbcllp.in,Compliances,Apr 2026,01-04-2020,,asha@sbcllp.in,meera@sbcllp.in', /already signs in/],
    ['an unknown lead', 'Acme,Acme Pvt Ltd,name+a@sbcllp.in,Compliances,Apr 2026,01-04-2020,,nobody@sbcllp.in,meera@sbcllp.in', /No project lead matches/],
    ['a lead name two people share', 'Acme,Acme Pvt Ltd,name+a@sbcllp.in,Compliances,Apr 2026,01-04-2020,,Ravi Kumar,meera@sbcllp.in', /Two project leads/],
    ['no manager', 'Acme,Acme Pvt Ltd,name+a@sbcllp.in,Compliances,Apr 2026,01-04-2020,,asha@sbcllp.in,', /No manager is named/],
    ['no company and no folder', ',,name+a@sbcllp.in,Compliances,Apr 2026,01-04-2020,,asha@sbcllp.in,meera@sbcllp.in', /company name is missing/],
  ])('refuses %s', (_what, line, reason) => {
    const [row] = plan([line]);
    expect(row!.status).toBe('error');
    expect(row!.reasons.join(' ')).toMatch(reason);
    expect(row!.create).toBeNull();
  });

  it('refuses a subsidiary that starts after incorporation without its registered address', () => {
    const csv = [`${HEADER},Parent company`, 'Acme,Acme Pvt Ltd,name+a@sbcllp.in,Compliances,Apr 2026,01-04-2020,,asha@sbcllp.in,meera@sbcllp.in,Acme Inc'].join('\n');
    const [row] = planBulkRows(readOnboardingCsv(csv), lookups());
    expect(row!.status).toBe('error');
    expect(row!.reasons.join(' ')).toMatch(/registered address/);
  });

  it('reports an error ahead of the missing email, so a draft row still gets fixed', () => {
    const [row] = plan(['Acme,Acme Pvt Ltd,,Compliances,Apr 2026,01-04-2020,,nobody@sbcllp.in,meera@sbcllp.in']);
    expect(row!.status).toBe('error');
  });

  it('refuses a later row that repeats a company, a folder or a client email', () => {
    const rows = plan([
      'Acme Robotics,Acme Robotics Pvt Ltd,name+acme@sbcllp.in,Compliances,Apr 2026,01-04-2020,,asha@sbcllp.in,meera@sbcllp.in',
      'Acme Robotics,Acme Robotics Private Limited,name+acme2@sbcllp.in,Compliances,Apr 2026,01-04-2020,,asha@sbcllp.in,meera@sbcllp.in',
      'Other,Other Co Pvt Ltd,name+acme@sbcllp.in,Compliances,Apr 2026,01-04-2020,,asha@sbcllp.in,meera@sbcllp.in',
    ]);
    expect(rows.map((r) => r.status)).toEqual(['ready', 'error', 'error']);
    expect(rows[1]!.reasons).toEqual(['The same company as row 2.', 'The same folder as row 2.']);
    expect(rows[2]!.reasons).toEqual(['The same client email as row 2.']);
  });
});

describe('previewBulk', () => {
  it('counts each status', () => {
    const read = readOnboardingCsv(
      [
        HEADER,
        NIMBUS,
        'Acme Robotics,Acme Robotics Pvt Ltd,,Compliances,Apr 2026,01-04-2020,,asha@sbcllp.in,meera@sbcllp.in',
        'Kestrel Analytics,Kestrel,name+k@sbcllp.in,Compliances,Apr 2026,01-04-2020,,asha@sbcllp.in,meera@sbcllp.in',
        'X,X Pvt Ltd,name+x@sbcllp.in,Audit,Apr 2026,01-04-2020,,asha@sbcllp.in,meera@sbcllp.in',
      ].join('\n'),
    );
    const preview = previewBulk(read, lookups(), null);
    expect(preview.counts).toEqual({ ready: 1, draft: 1, exists: 1, error: 1 });
    expect(preview.headerMode).toBe('names');
  });

  it('plans no rows while a required column is missing', () => {
    const preview = previewBulk(readOnboardingCsv('Company,Start phase\nAcme,Compliances\n'), lookups(), 'Connect Microsoft 365.');
    expect(preview.rows).toEqual([]);
    expect(preview.missing).toEqual(['clientEmail', 'lead', 'manager']);
    expect(preview.sharepointNote).toBe('Connect Microsoft 365.');
  });
});

describe('matchPeople', () => {
  const people = lookups().leads;
  it('matches by email first, then by name, without case or extra spaces', () => {
    expect(matchPeople('ASHA@sbcllp.in', people, 'lead')).toEqual({ ok: true, ids: ['i-asha'] });
    expect(matchPeople('  asha   rao ', people, 'lead')).toEqual({ ok: true, ids: ['i-asha'] });
    expect(matchPeople('ravi.k@sbcllp.in', people, 'lead')).toEqual({ ok: true, ids: ['i-ravi2'] });
  });

  it('names each person once', () => {
    expect(matchPeople('asha@sbcllp.in; Asha Rao', people, 'lead')).toEqual({ ok: true, ids: ['i-asha'] });
  });
});

describe('companyFromFolder', () => {
  it('takes the name in brackets, else the folder name', () => {
    expect(companyFromFolder('Nimbus (Nimbus Softworks India Private limited)')).toBe('Nimbus Softworks India Private limited');
    expect(companyFromFolder('Acme Robotics')).toBe('Acme Robotics');
  });
});
