import { describe, expect, it } from 'vitest';
import { getPostIncPhases, getPreIncPhases, getRegistrationPhases } from '@/data/checklist';
import { gateActiveCatalog } from '@/lib/checklist/checklist-step-gate';
import { extractTriggersFromChecklist } from '@/lib/compliance/extract-triggers';
import { isIncorporated } from '@/lib/compliance/incorporation-state';
import { buildRegistrationFacts } from '@/lib/registrations/registration-facts';
import {
  DONE_BEFORE_ONBOARDING,
  NOT_HELD_AT_ONBOARDING,
  defaultTrackFrom,
  heldRegistrationsOf,
  monthStartOf,
  registrationAnswerFields,
  startPointChecklistState,
  startPointOfStage,
  stepHasWork,
  type StartPointInput,
} from '@/lib/projects/start-point';

const preIds = getPreIncPhases().flatMap((p) => p.items.map((i) => i.id));
const postIds = getPostIncPhases().flatMap((p) => p.items.map((i) => i.id));
const regIds = getRegistrationPhases().flatMap((p) => p.items.map((i) => i.id));

/** Acme, the pilot: a Compliances start with its registrations held. */
const acme: StartPointInput = {
  startPoint: 'compliances',
  incorporationDate: '2019-06-14',
  companyName: 'Nimbus Softworks India Private Limited',
  cin: 'U72900TG2019FTC133392',
  pan: 'AABCA1234A',
  registrations: [
    { kind: 'gst', number: '36AABCA1234A1Z5', date: '2019-08-01' },
    { kind: 'tan', number: 'HYDW12345F', date: '2019-06-20' },
    { kind: 'pf', number: 'APHYD1234567000', date: '2019-09-01' },
    { kind: 'pt', number: 'PT36001234', date: '2019-09-10' },
    { kind: 'se', number: 'SEA/HYD/2019/1234', date: '2019-07-01' },
    { kind: 'iec', number: 'AABCA1234A', date: '2019-10-01' },
    { kind: 'stpi', number: 'STPI-H-2019-55' },
  ],
};

describe('startPointChecklistState: Compliances start', () => {
  const state = startPointChecklistState(acme, {});

  it('closes every pre-* and post-* step except pre-12 as done before onboarding', () => {
    for (const id of [...preIds, ...postIds]) {
      if (id === 'pre-12') continue;
      expect(state[id]).toMatchObject({ status: 'not-applicable', notes: DONE_BEFORE_ONBOARDING });
    }
  });

  it('keeps pre-12 completed with the name, CIN, PAN, TAN and incorporation date', () => {
    expect(state['pre-12']).toMatchObject({
      status: 'completed',
      completedOn: '2019-06-14',
      responses: {
        incorporatedCompanyName: 'Nimbus Softworks India Private Limited',
        dateOfIncorporation: '2019-06-14',
        cin: 'U72900TG2019FTC133392',
        pan: 'AABCA1234A',
        tan: 'HYDW12345F',
      },
    });
  });

  it('completes each held registration with its number and date, as registration facts read them', () => {
    expect(state['reg-4']).toMatchObject({ status: 'completed', completedOn: '2019-08-01' });
    expect(state['reg-1']?.status).toBe('completed');
    expect(state['reg-7']?.status).toBe('completed');
    expect(state['reg-8']?.status).toBe('completed');
    const { facts } = buildRegistrationFacts({ state, stored: {}, documents: [] });
    expect(facts['reg-4']).toMatchObject({ number: '36AABCA1234A1Z5', registeredOn: '2019-08-01' });
    expect(facts['reg-1']).toMatchObject({ number: 'APHYD1234567000', registeredOn: '2019-09-01' });
    expect(facts['reg-7']).toMatchObject({ number: 'PT36001234', registeredOn: '2019-09-10' });
    expect(facts['reg-8']).toMatchObject({ number: 'AABCA1234A', registeredOn: '2019-10-01' });
  });

  it('keeps the number of a registration with no answer field in the step note', () => {
    expect(state['reg-9']).toMatchObject({ status: 'completed' });
    expect(state['reg-9']?.notes).toContain('SEA/HYD/2019/1234');
    expect(state['reg-11']?.notes).toContain('STPI-H-2019-55');
  });

  it('closes every registration not held as not held at onboarding', () => {
    for (const id of ['reg-3', 'reg-6', 'reg-5', 'reg-15']) {
      expect(state[id]).toMatchObject({ status: 'not-applicable', notes: NOT_HELD_AT_ONBOARDING });
    }
    expect(regIds.every((id) => state[id]?.status === 'completed' || state[id]?.status === 'not-applicable')).toBe(true);
  });

  it('gives the calendar its trigger dates, TAN included', () => {
    const triggers = extractTriggersFromChecklist(state);
    expect(triggers).toMatchObject({
      incorporationDate: '2019-06-14',
      gstRegistrationDate: '2019-08-01',
      pfRegistrationDate: '2019-09-01',
      ptRegistrationDate: '2019-09-10',
      tanRegistrationDate: '2019-06-20',
    });
  });

  it('leaves no open step on the gate, and the project reads as incorporated', () => {
    const gates = gateActiveCatalog(state, 'intern');
    expect(Object.values(gates).every((g) => g.kind === 'done')).toBe(true);
    expect(isIncorporated({ stage: 'Pre-Incorporation' }, state)).toBe(true);
  });
});

describe('startPointChecklistState: Registrations start', () => {
  const state = startPointChecklistState(
    { startPoint: 'registrations', incorporationDate: '2026-02-10', cin: 'U62099KA2026PTC123456', registrations: [{ kind: 'gst', number: '29AAACB1234C1Z5', date: '2026-03-01' }] },
    {},
  );

  it('closes pre-* and post-* (owner decision 2) and keeps pre-12 completed', () => {
    for (const id of postIds) expect(state[id]).toMatchObject({ status: 'not-applicable', notes: DONE_BEFORE_ONBOARDING });
    expect(state['pre-1']).toMatchObject({ status: 'not-applicable' });
    expect(state['pre-12']).toMatchObject({ status: 'completed', responses: { cin: 'U62099KA2026PTC123456', dateOfIncorporation: '2026-02-10' } });
  });

  it('records a held registration and leaves the rest open', () => {
    expect(state['reg-4']?.status).toBe('completed');
    expect(state['reg-1']).toBeUndefined();
    const gates = gateActiveCatalog(state, 'intern');
    expect(gates['reg-1']?.kind).not.toBe('done');
  });

  it('reopens the registrations a Compliances start had closed', () => {
    const compliances = startPointChecklistState({ ...acme }, {});
    const back = startPointChecklistState({ startPoint: 'registrations', incorporationDate: '2019-06-14' }, compliances);
    expect(back['reg-3']).toEqual({ status: 'not-started' });
    expect(back['post-1']).toMatchObject({ status: 'not-applicable' });
  });
});

describe('startPointChecklistState: never overwrites work', () => {
  const existing = {
    'pre-3': { status: 'completed' as const, completedOn: '2026-01-04', responses: { nameOption1: 'Acme' } },
    'post-1': { status: 'in-progress' as const },
    'post-2': { status: 'not-started' as const, responses: { auditorName: 'R K & Co' } },
    'post-3': { status: 'not-applicable' as const, notes: 'Client opened the account abroad' },
    'reg-3': { status: 'not-started' as const, responses: { esiRegistrationNumber: '5100012345' } },
    'reg-4': { status: 'in-progress' as const, responses: { gstinNumber: '36AABCA1234A1Z5' } },
    'reg-6': { status: 'not-started' as const, clientSubmittedAt: '2026-11-01T10:00:00Z' },
  };
  const state = startPointChecklistState(acme, existing);

  it('returns steps with a status, answers or a person mark unchanged', () => {
    expect(state['pre-3']).toEqual(existing['pre-3']);
    expect(state['post-1']).toEqual(existing['post-1']);
    expect(state['post-2']).toEqual(existing['post-2']);
    expect(state['post-3']).toEqual(existing['post-3']);
    expect(state['reg-3']).toEqual(existing['reg-3']);
    expect(state['reg-4']).toEqual(existing['reg-4']);
    expect(state['reg-6']).toEqual(existing['reg-6']);
  });

  it('keeps answers already typed on pre-12 and only fills the gaps', () => {
    const next = startPointChecklistState(acme, { 'pre-12': { status: 'not-started', responses: { cin: 'U00000TG2019FTC000001' } } });
    expect(next['pre-12']).toMatchObject({ status: 'completed', responses: { cin: 'U00000TG2019FTC000001', pan: 'AABCA1234A' } });
  });

  it('leaves a pre-12 a person completed alone', () => {
    const done = { status: 'completed' as const, responses: { cin: 'U11111TG2019FTC111111' }, deliveredToClientAt: '2019-06-20T00:00:00Z' };
    expect(startPointChecklistState(acme, { 'pre-12': done })['pre-12']).toEqual(done);
  });

  it('does not change the input object', () => {
    const copy = JSON.parse(JSON.stringify(existing));
    startPointChecklistState(acme, existing);
    expect(existing).toEqual(copy);
  });

  it('may change what it wrote itself, and an Incorporation start reopens it', () => {
    const first = startPointChecklistState(acme, {});
    expect(stepHasWork(first['post-1'])).toBe(false);
    const fixed = startPointChecklistState(
      { ...acme, registrations: [{ kind: 'gst', number: '36AABCA1234A2ZN', date: '2019-08-01' }] },
      first,
    );
    expect(fixed['reg-4']?.responses?.gstinNumber).toBe('36AABCA1234A2ZN');
    expect(fixed['reg-1']).toMatchObject({ status: 'not-applicable', notes: NOT_HELD_AT_ONBOARDING });
    const reopened = startPointChecklistState({ startPoint: 'incorporation' }, first);
    expect(reopened['post-1']).toEqual({ status: 'not-started' });
    expect(reopened['pre-12']?.status).toBe('not-started');
  });
});

describe('heldRegistrationsOf', () => {
  it('reads back what a start point recorded, notes included', () => {
    const held = heldRegistrationsOf(startPointChecklistState(acme, {}));
    expect(held).toEqual(
      expect.arrayContaining([
        { kind: 'gst', number: '36AABCA1234A1Z5', date: '2019-08-01' },
        { kind: 'tan', number: 'HYDW12345F', date: '2019-06-20' },
        { kind: 'se', number: 'SEA/HYD/2019/1234', date: '2019-07-01' },
        { kind: 'stpi', number: 'STPI-H-2019-55', date: null },
      ]),
    );
    expect(held.map((r) => r.kind)).not.toContain('esi');
  });
});

describe('registrationAnswerFields', () => {
  it('reads the number and date fields from registration facts', () => {
    expect(registrationAnswerFields('reg-4')).toEqual({ number: 'gstinNumber', date: 'gstRegistrationDate' });
    expect(registrationAnswerFields('reg-1')).toEqual({ number: 'pfRegistrationNumber', date: 'pfRegistrationDate' });
    expect(registrationAnswerFields('reg-11')).toEqual({ number: undefined, date: undefined });
  });
});

describe('stage and dates', () => {
  it('maps stages to start points', () => {
    expect(startPointOfStage('Operational Readiness')).toBe('compliances');
    expect(startPointOfStage('Post-Incorporation')).toBe('registrations');
    expect(startPointOfStage(undefined)).toBe('incorporation');
  });

  it('defaults the track-from date to 1 April of the current Indian financial year', () => {
    expect(defaultTrackFrom('2026-12-09')).toBe('2026-04-01');
    expect(defaultTrackFrom('2026-04-01')).toBe('2026-04-01');
    expect(defaultTrackFrom('2027-03-31')).toBe('2026-04-01');
    expect(defaultTrackFrom('2027-01-15')).toBe('2026-04-01');
    expect(monthStartOf('2026-04-17')).toBe('2026-04-01');
  });
});

describe('startPointChecklistState: facts from MCA', () => {
  const state = startPointChecklistState(
    {
      startPoint: 'compliances',
      incorporationDate: '2015-08-06',
      cin: 'U93000MH2015PTC267169',
      capital: { authorisedShareCapital: '1,00,000', paidUpShareCapital: '1,00,000' },
      registeredOffice: { registeredOfficeCompleteAddress: '12 Marine Drive, Mumbai - 400001', registeredOfficeState: 'Maharashtra' },
    },
    {},
  );

  it('completes the capital and registered office steps with the MCA answers', () => {
    expect(state['pre-1']).toMatchObject({
      status: 'completed',
      notes: DONE_BEFORE_ONBOARDING,
      responses: { authorisedShareCapital: '1,00,000', paidUpShareCapital: '1,00,000' },
    });
    expect(state['pre-14']).toMatchObject({
      status: 'completed',
      responses: { registeredOfficeCompleteAddress: '12 Marine Drive, Mumbai - 400001', registeredOfficeState: 'Maharashtra' },
    });
  });

  it('still leaves no open step on the gate', () => {
    const gates = gateActiveCatalog(state, 'intern');
    for (const id of [...preIds, ...postIds]) expect(gates[id]?.kind ?? 'done').toBe('done');
  });

  it('keeps an answer a person already typed over the MCA one', () => {
    const typed = startPointChecklistState(
      { startPoint: 'compliances', incorporationDate: '2015-08-06', capital: { authorisedShareCapital: '1,00,000' } },
      { 'pre-1': { status: 'not-started', responses: { authorisedShareCapital: '5,00,000' } } },
    );
    expect(typed['pre-1']?.responses?.authorisedShareCapital).toBe('5,00,000');
  });

  it('closes the steps as before when MCA gave nothing', () => {
    const bare = startPointChecklistState({ startPoint: 'compliances', incorporationDate: '2015-08-06', capital: {} }, {});
    expect(bare['pre-1']).toMatchObject({ status: 'not-applicable' });
  });
});
