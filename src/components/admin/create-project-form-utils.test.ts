import { afterEach, describe, expect, it } from 'vitest';
import {
  createProjectReducer,
  incorporationDateMissing,
  loadCreateProjectDraft,
  parentIndianRelationshipForSubmit,
  parentIndianRelationshipMissing,
  startPointFieldsForSubmit,
  withHeldRegistration,
  type CreateProjectState,
} from './create-project-form-utils';

afterEach(() => {
  window.localStorage.clear();
});

describe('create-project draft', () => {
  it('an old draft without the field still loads, with no parent role', () => {
    window.localStorage.setItem(
      'vcfo.create-project.draft.v3',
      JSON.stringify({
        companyName: 'Acme',
        ownershipType: 'subsidiary',
        companyType: 'domestic',
        internIds: ['intern-1'],
      }),
    );
    const draft = loadCreateProjectDraft();
    expect(draft?.companyName).toBe('Acme');
    expect(draft?.parentIndianRelationship).toBeNull();
  });

  it('restores a saved parent role and drops junk values', () => {
    window.localStorage.setItem(
      'vcfo.create-project.draft.v3',
      JSON.stringify({ companyName: 'Acme', parentIndianRelationship: 'name_only' }),
    );
    expect(loadCreateProjectDraft()?.parentIndianRelationship).toBe('name_only');
    window.localStorage.setItem(
      'vcfo.create-project.draft.v3',
      JSON.stringify({ companyName: 'Acme', parentIndianRelationship: 'owner' }),
    );
    expect(loadCreateProjectDraft()?.parentIndianRelationship).toBeNull();
  });
});

describe('Indian parent role validity', () => {
  it.each([
    ['independent', 'domestic', null, false],
    ['subsidiary', 'foreign', null, false],
    ['subsidiary', 'domestic', null, true],
    ['subsidiary', 'domestic', 'name_only', false],
    ['subsidiary', 'domestic', 'investing', false],
  ] as const)('%s / %s / %s → missing=%s', (ownershipType, companyType, rel, missing) => {
    expect(
      parentIndianRelationshipMissing({
        ownershipType,
        companyType,
        parentIndianRelationship: rel,
      }),
    ).toBe(missing);
  });

  it('is only sent for Indian subsidiary', () => {
    expect(
      parentIndianRelationshipForSubmit({
        ownershipType: 'subsidiary',
        companyType: 'foreign',
        parentIndianRelationship: 'investing',
      }),
    ).toBeNull();
    expect(
      parentIndianRelationshipForSubmit({
        ownershipType: 'subsidiary',
        companyType: 'domestic',
        parentIndianRelationship: 'investing',
      }),
    ).toBe('investing');
  });
});

describe('reducer', () => {
  const base = {
    ownershipType: 'subsidiary',
    companyType: 'domestic',
    parentIndianRelationship: 'investing',
  } as CreateProjectState;

  it('switching to a Foreign parent clears the role', () => {
    const next = createProjectReducer(base, { type: 'patch', patch: { companyType: 'foreign' } });
    expect(next.parentIndianRelationship).toBeNull();
  });

  it('switching to Standalone clears the role', () => {
    const next = createProjectReducer(base, {
      type: 'patch',
      patch: { ownershipType: 'independent', companyType: 'domestic' },
    });
    expect(next.parentIndianRelationship).toBeNull();
  });

  it('unrelated patches keep the role', () => {
    const next = createProjectReducer(base, { type: 'patch', patch: { companyName: 'X' } });
    expect(next.parentIndianRelationship).toBe('investing');
  });
});

describe('start point fields (client onboarding)', () => {
  it('an old draft loads with no start point fields, and malformed ones are dropped', () => {
    window.localStorage.setItem(
      'vcfo.create-project.draft.v3',
      JSON.stringify({
        companyName: 'Acme',
        stage: 'Operational Readiness',
        incorporationDate: '14-06-2021',
        trackFrom: '2026-04',
        registrations: [{ kind: 'gst', number: '29AAICW1234A1Z5' }, { kind: 'gst' }, { kind: 'vat' }, 'pf'],
      }),
    );
    const draft = loadCreateProjectDraft();
    expect(draft?.incorporationDate).toBe('');
    expect(draft?.trackFrom).toBe('2026-04');
    expect(draft?.registrations).toEqual([{ kind: 'gst', number: '29AAICW1234A1Z5' }]);
  });

  it('asks for the date of incorporation only for a later start', () => {
    expect(incorporationDateMissing({ stage: 'Pre-Incorporation', incorporationDate: '' })).toBe(false);
    expect(incorporationDateMissing({ stage: 'Post-Incorporation', incorporationDate: '' })).toBe(true);
    expect(incorporationDateMissing({ stage: 'Operational Readiness', incorporationDate: '2021-06-14' })).toBe(false);
  });

  it('adds, edits and removes a registration held', () => {
    let list = withHeldRegistration([], 'gst', { held: true });
    expect(list).toEqual([{ kind: 'gst' }]);
    list = withHeldRegistration(list, 'gst', { number: '29AAICW1234A1Z5' });
    list = withHeldRegistration(list, 'pf', { date: '2022-01-10' });
    expect(list).toEqual([{ kind: 'gst', number: '29AAICW1234A1Z5' }, { kind: 'pf', date: '2022-01-10' }]);
    expect(withHeldRegistration(list, 'gst', { held: false })).toEqual([{ kind: 'pf', date: '2022-01-10' }]);
  });

  it('sends nothing for an Incorporation start, and the trimmed fields for a later one', () => {
    const base = { incorporationDate: '2021-06-14', trackFrom: '2026-04', registrations: [{ kind: 'gst' as const, number: ' 29AAICW1234A1Z5 ' }] };
    expect(startPointFieldsForSubmit({ ...base, stage: 'Pre-Incorporation' })).toEqual({});
    expect(startPointFieldsForSubmit({ ...base, stage: 'Operational Readiness' })).toEqual({
      startPoint: 'compliances',
      incorporationDate: '2021-06-14',
      trackFrom: '2026-04-01',
      registrations: [{ kind: 'gst', number: '29AAICW1234A1Z5' }],
    });
    expect(startPointFieldsForSubmit({ ...base, trackFrom: '', stage: 'Post-Incorporation' })).not.toHaveProperty('trackFrom');
  });
});
