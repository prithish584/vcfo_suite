import { describe, expect, it } from 'vitest';
import { createProjectBodySchema } from './schemas';

/** The create body for client onboarding: start point, dates, registrations held, existing client. */

const base = {
  companyName: 'Nimbus Softworks India Private Limited',
  companyType: 'foreign',
  parentEntityName: 'Acme Inc.',
  parentEntityAddress: '20 N Central Ave, Phoenix, Arizona, USA',
  clientEmail: 'ops+acme@sbcllp.in',
  internIds: ['lead-1'],
};

const laterStart = {
  ...base,
  startPoint: 'compliances',
  incorporationDate: '2019-06-14',
  subsidiaryLegalName: 'Nimbus Softworks India Private Limited',
  subsidiaryRegisteredAddress: 'Hitech City, Hyderabad, Telangana',
};

function issues(body: Record<string, unknown>): string[] {
  const parsed = createProjectBodySchema.safeParse(body);
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message);
}

describe('createProjectBodySchema: start point', () => {
  it('keeps an Incorporation create valid without any onboarding field', () => {
    expect(issues(base)).toEqual([]);
    expect(issues({ ...base, startPoint: 'incorporation' })).toEqual([]);
  });

  it('requires the incorporation date for a Registrations or Compliances start', () => {
    const { incorporationDate: _date, ...noDate } = laterStart;
    expect(issues(noDate)).toContain('incorporation_date_required');
    expect(issues({ ...noDate, startPoint: 'registrations' })).toContain('incorporation_date_required');
    // A body that names only the stage (the older form, the Ask card) keeps the old flow.
    const { startPoint: _sp, ...stageOnly } = noDate;
    expect(issues({ ...stageOnly, stage: 'Operational Readiness' })).not.toContain('incorporation_date_required');
    expect(issues(laterStart)).toEqual([]);
  });

  it('asks for the subsidiary details when the start point is later, even without a stage', () => {
    const { subsidiaryLegalName: _n, subsidiaryRegisteredAddress: _a, ...bare } = laterStart;
    expect(issues(bare)).toEqual(expect.arrayContaining(['subsidiary_legal_name_required', 'subsidiary_registered_address_required']));
  });

  it('rejects an unknown start point and a date that does not exist', () => {
    expect(issues({ ...laterStart, startPoint: 'audit' }).length).toBeGreaterThan(0);
    expect(issues({ ...laterStart, incorporationDate: '2026-06-31' })).toContain('invalid_date');
  });

  it('stores "track compliances from" as the first of its month', () => {
    const parsed = createProjectBodySchema.parse({ ...laterStart, trackFrom: '2026-04-17' });
    expect(parsed.trackFrom).toBe('2026-04-01');
  });
});

describe('createProjectBodySchema: registrations held', () => {
  it('accepts each kind with a number and a date', () => {
    const parsed = createProjectBodySchema.parse({
      ...laterStart,
      registrations: [
        { kind: 'gst', number: '36AABCA1234A1Z5', date: '2019-08-01' },
        { kind: 'tan', number: 'HYDW12345F' },
        { kind: 'stpi' },
      ],
    });
    expect(parsed.registrations).toHaveLength(3);
  });

  it('rejects an unknown kind, a bad date and the same kind twice', () => {
    expect(issues({ ...laterStart, registrations: [{ kind: 'vat', number: '1' }] }).length).toBeGreaterThan(0);
    expect(issues({ ...laterStart, registrations: [{ kind: 'pf', date: '01-09-2019' }] })).toContain('invalid_date');
    expect(issues({ ...laterStart, registrations: [{ kind: 'pf' }, { kind: 'pf' }] })).toContain('duplicate_registration');
  });
});

describe('createProjectBodySchema: client and welcome email', () => {
  it('accepts an existing client login by id and the welcome email switch', () => {
    const parsed = createProjectBodySchema.parse({
      ...laterStart,
      existingClientUserId: '3f2b6c1e-8d4a-4f7e-9b1a-2c3d4e5f6a7b',
      sendWelcomeEmail: false,
    });
    expect(parsed.existingClientUserId).toBe('3f2b6c1e-8d4a-4f7e-9b1a-2c3d4e5f6a7b');
    expect(parsed.sendWelcomeEmail).toBe(false);
  });

  it('rejects an existing client id that is not a uuid', () => {
    expect(issues({ ...laterStart, existingClientUserId: 'client-1' }).length).toBeGreaterThan(0);
  });

  it('checks the PAN format', () => {
    expect(issues({ ...laterStart, pan: 'AABCA1234A' })).toEqual([]);
    expect(issues({ ...laterStart, pan: '12345' })).toContain('invalid_pan');
  });
});

describe('createProjectBodySchema: CIN', () => {
  const standalone = { ...base, ownershipType: 'independent', startPoint: 'compliances', incorporationDate: '2015-08-06' };

  it('takes the CIN of a standalone company that already exists, upper-cased', () => {
    const parsed = createProjectBodySchema.safeParse({ ...standalone, cin: 'u93000mh2015ptc267169' });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.cin).toBe('U93000MH2015PTC267169');
  });

  it('refuses a malformed CIN', () => {
    expect(issues({ ...standalone, cin: 'U93000MH2015PTC26716' })).toContain('invalid_cin');
  });
});
