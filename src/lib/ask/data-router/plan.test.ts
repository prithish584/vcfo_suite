import { describe, expect, it } from 'vitest';
import { catalogEntry } from '@/lib/ask/field-catalog';
import { getActiveCatalogItems } from '@/data/checklist';
import type { ChecklistItemStateSlice } from '@/lib/checklist/checklist-state-key';
import { planRows, type PlacedValue, type PlanInput } from './plan';

/** Every step before `stepId` done, so that step is the open one. */
function openAt(stepId: string, extra: Record<string, ChecklistItemStateSlice> = {}): PlanInput['state'] {
  const items = getActiveCatalogItems();
  const state: Record<string, ChecklistItemStateSlice> = {};
  for (const item of items) {
    if (item.id === stepId) break;
    state[item.id] = { status: 'completed', reviewStatus: 'accepted', responses: {} } as ChecklistItemStateSlice;
  }
  return { ...state, ...extra };
}

const place = (key: string, value: string, person: string | null = 'Asha Rao', page: number | null = 1): PlacedValue => ({
  entry: catalogEntry(key)!,
  value: { label: catalogEntry(key)!.label, value, page, person, confidence: 1 },
  source: { kind: 'attachment', attachmentId: 'file-1', fileName: 'pan.pdf', page: page ?? undefined },
});

const input = (placed: PlacedValue[], state: PlanInput['state'], extra: Partial<PlanInput> = {}): PlanInput => ({
  role: 'intern',
  engagementId: 'eng-acme',
  companyName: 'Acme Robotics',
  engagement: { ownershipType: 'indian' },
  state,
  placed,
  instruction: '',
  ...extra,
});

const target = (row: { target: Record<string, unknown> }) => row.target as { stepId: string; fieldId: string; group?: string; entryId?: string; newEntry?: boolean; needsManager?: boolean };

describe('planRows', () => {
  it('turns a new person into rows on one new entry, nothing saved', () => {
    const { draft } = planRows(input([place('director.name', 'Asha K Rao'), place('director.pan', 'abcde1234f'), place('director.dob', '03/04/1985')], openAt('pre-15')));
    expect(draft.engagementId).toBe('eng-acme');
    const listRows = draft.rows.filter((r) => target(r).stepId === 'pre-15');
    const fields = listRows.map((r) => target(r).fieldId);
    expect(fields).toEqual(expect.arrayContaining(['firstName', 'middleName', 'lastName', 'panNumber', 'dob']));
    expect(new Set(listRows.map((r) => target(r).entryId)).size).toBe(1);
    expect(listRows.every((r) => target(r).newEntry === true && target(r).group === 'directors')).toBe(true);
    const pan = draft.rows.find((r) => target(r).fieldId === 'panNumber')!;
    expect(pan.newValue).toBe('ABCDE1234F');
    expect(pan.displayNew).not.toContain('ABCDE');
    expect(pan.sensitive).toBe(true);
    expect(draft.rows.find((r) => target(r).fieldId === 'dob')!.newValue).toBe('1985-04-03');
  });

  it('finds an existing person by PAN, by name, then by number', () => {
    const responses = {
      directors: 'e1,e2',
      'directors.e1.firstName': 'Ravi',
      'directors.e1.lastName': 'Menon',
      'directors.e2.firstName': 'Asha',
      'directors.e2.lastName': 'Rao',
      'directors.e2.panNumber': 'ABCDE1234F',
    };
    const state = openAt('pre-15', { 'pre-15': { responses } as unknown as ChecklistItemStateSlice });
    const byName = planRows(input([place('director.din', '01234567')], state)).draft.rows[0]!;
    expect(target(byName)).toMatchObject({ entryId: 'e2' });
    expect(target(byName).newEntry).toBeUndefined();
    const byPan = planRows(input([place('director.din', '01234567', 'Someone Else'), place('director.pan', 'ABCDE1234F', 'Someone Else')], state)).draft.rows[0]!;
    expect(target(byPan)).toMatchObject({ entryId: 'e2' });
    const byNumber = planRows(input([place('director.din', '01234567', null)], state, { instruction: 'Add this as director 1' })).draft.rows[0]!;
    expect(target(byNumber)).toMatchObject({ entryId: 'e1' });
    expect(byNumber.label).toContain('Director 1');
  });

  it('asks which person when a value has no name and the list already has people', () => {
    const state = openAt('pre-15', { 'pre-15': { responses: { directors: 'e1', 'directors.e1.firstName': 'Ravi' } } as unknown as ChecklistItemStateSlice });
    const plan = planRows(input([place('director.din', '01234567', null)], state));
    expect(plan.draft.rows).toEqual([]);
    expect(plan.questions[0]).toMatch(/Which director/);
    expect(plan.questions[0]).not.toContain('01234567');
  });

  it('never overwrites silently: a saved value that differs is a failed check, an equal one drops the row', () => {
    const state = openAt('pre-15', { 'pre-15': { responses: { directors: 'e1', 'directors.e1.firstName': 'Asha', 'directors.e1.lastName': 'Rao', 'directors.e1.din': '01234567' } } as unknown as ChecklistItemStateSlice });
    const same = planRows(input([place('director.din', '01234567')], state));
    expect(same.draft.rows).toEqual([]);
    const differs = planRows(input([place('director.din', '07654321')], state)).draft.rows[0]!;
    expect(differs.checks).toContainEqual(expect.objectContaining({ rule: 'conflict', ok: false }));
    expect(differs.oldValue).toBe('01234567');
    expect(differs.displayOld).not.toContain('0123');
  });

  it('keeps the first value on a tie and the other as a note that does not hold the row', () => {
    const { draft } = planRows(input([place('director.dob', '03/04/1985'), place('director.dob', '04/04/1985')], openAt('pre-15')));
    expect(draft.rows).toHaveLength(1);
    expect(draft.rows[0]!.checks).toContainEqual(expect.objectContaining({ rule: 'documents_chosen', ok: true }));
  });

  it('chooses the stronger document when two disagree: signed over final over draft, then the newer', () => {
    const entry = catalogEntry('company.proposed_name_1')!;
    const from = (value: string, fileName: string) => ({ entry, value: { label: 'Proposed name 1', value, page: 1, person: null, confidence: 0.95 }, source: { kind: 'attachment' as const, attachmentId: fileName, fileName } });
    const pick = (...values: ReturnType<typeof from>[]) => planRows(input(values, openAt('pre-1'))).draft.rows.find((r) => r.label === 'Proposed company name 1')!;
    const signed = pick(from('Acme Draft Name Private Limited', '1.Acme_BR draft.docx'), from('Acme India Private Limited', 'Acme LLC BR signed.pdf'));
    expect(signed.newValue).toBe('Acme India Private Limited');
    expect(signed.source).toMatchObject({ fileName: 'Acme LLC BR signed.pdf' });
    expect(signed.checks).toContainEqual(expect.objectContaining({ rule: 'documents_chosen', ok: true, choice: 'Acme Draft Name Private Limited', message: expect.stringMatching(/I used Acme LLC BR signed\.pdf \(signed\)\. 1\.Acme_BR draft\.docx says/) }));
    expect(pick(from('Old Name Private Limited', 'Acme BR v1.pdf'), from('New Name Private Limited', 'Acme BR v2.pdf')).newValue).toBe('New Name Private Limited');
    expect(pick(from('Final Name Private Limited', 'Acme BR final.pdf'), from('Plain Name Private Limited', 'Acme BR.pdf')).newValue).toBe('Final Name Private Limited');
  });

  it('saves a row on a step not open yet as a draft, with the note (PLAN K)', () => {
    const { draft } = planRows(input([place('director.din', '01234567')], openAt('pre-1')));
    expect(draft.rows[0]!.heldReason).toBeUndefined();
    expect(draft.rows[0]!.checks).toContainEqual(expect.objectContaining({ rule: 'gate', ok: true, message: expect.stringMatching(/Saved as a draft: .+ opens after/) }));
  });

  it("does not hold a lead's row on a client answer (owner decision 2026-11-24)", () => {
    const entry = catalogEntry('company.proposed_name_1')!;
    const { draft } = planRows(input([{ entry, value: { label: 'Proposed name 1', value: 'Acme', page: null, person: null, confidence: 1 }, source: { kind: 'paste' } }], openAt('pre-1')));
    expect(draft.rows[0]!.checks).toContainEqual(expect.objectContaining({ rule: 'owner', ok: true }));
  });

  it('holds a direct-flow field from a manager, as the screen does', () => {
    const { draft } = planRows(input([place('director.din', '01234567')], openAt('pre-15'), { role: 'manager' }));
    expect(draft.rows[0]!.heldReason).toMatch(/project lead/);
  });

  it('asks for the answer a condition depends on, before the row that needs it', () => {
    // DR-04: Proposed directors assigned to the lead, so only the condition holds the row.
    const assigned = { 'pre-15': { fillAssignedTo: 'lead' } as ChecklistItemStateSlice };
    const { draft } = planRows(input([place('director.aadhaar', '2345 6789 0123')], openAt('pre-15', assigned)));
    expect(target(draft.rows[0]!).fieldId).toBe('indiaResident');
    expect(draft.rows[0]!.newValue).toBe('');
    expect(draft.rows[0]!.checks).toContainEqual(expect.objectContaining({ rule: 'answer', ok: false }));
    expect(target(draft.rows[1]!).fieldId).toBe('aadhaarNumber');
    expect(draft.rows[1]!.heldReason).toMatch(/resident/i);
    expect(draft.rows[1]!.displayNew).not.toContain('2345');
  });

  it('releases a row whose condition the same card answers, and puts the answer first', () => {
    const assigned = { 'pre-15': { fillAssignedTo: 'lead' } as ChecklistItemStateSlice };
    const { draft } = planRows(input([place('director.aadhaar', '2345 6789 0123'), place('director.india_resident', 'yes')], openAt('pre-15', assigned)));
    const resident = draft.rows.findIndex((r) => target(r).fieldId === 'indiaResident');
    const aadhaar = draft.rows.findIndex((r) => target(r).fieldId === 'aadhaarNumber');
    expect(resident).toBeGreaterThanOrEqual(0);
    expect(resident).toBeLessThan(aadhaar);
    expect(draft.rows[aadhaar]!.heldReason).toBeUndefined();
    expect(draft.rows.filter((r) => target(r).fieldId === 'indiaResident')).toHaveLength(1);
  });

  it("does not hold a lead's row on Proposed directors while the client fills it", () => {
    const { draft } = planRows(input([place('director.din', '01234567')], openAt('pre-15')));
    expect(draft.rows[0]!.checks).toContainEqual(expect.objectContaining({ rule: 'owner', ok: true }));
  });

  it('shows a wrong format as a question on the row, with the value masked', () => {
    const { draft } = planRows(input([place('director.pan', 'ABCDE1234')], openAt('pre-15')));
    const pan = draft.rows.find((r) => target(r).fieldId === 'panNumber')!;
    expect(pan.checks).toContainEqual(expect.objectContaining({ rule: 'format', ok: false }));
  });

  it('marks a step only a manager approves', () => {
    const entry = catalogEntry('pre-2.boardResolutionWorkflowNotes')!;
    const { draft } = planRows(input([{ entry, value: { label: entry.label, value: 'Sent to the lead', page: null, person: null, confidence: 1 }, source: { kind: 'paste' } }], openAt('pre-2')));
    expect(target(draft.rows[0]!).needsManager).toBe(true);
  });

  it('never carries another engagement into a row', () => {
    const { draft } = planRows(input([place('director.din', '01234567')], openAt('pre-15')));
    expect(draft.rows.every((r) => target(r as never) && (r.target as { engagementId: string }).engagementId === 'eng-acme')).toBe(true);
  });

  it('adds the copy of an identity document to the same person', () => {
    const { draft } = planRows(input([place('director.pan', 'ABCDE1234F')], openAt('pre-15'), { files: [{ attachmentId: 'file-1', fileName: 'pan.pdf', docType: 'pan_card', person: 'Asha Rao' }] }));
    const copy = draft.rows.find((r) => r.action === 'checklist.attachFile')!;
    expect(target(copy).fieldId).toBe('panCopyUrl');
    expect(target(copy).entryId).toBe(target(draft.rows[0]!).entryId);
    expect(copy.displayNew).toBe('pan.pdf');
  });

  describe('Client Details director slots (pre-1)', () => {
    const slotRows = <T extends { target: Record<string, unknown> }>(rows: T[]) => rows.filter((r) => target(r).stepId === 'pre-1');

    it('fills the first empty slot with a new director, and the count reaches it', () => {
      const { draft } = planRows(input([place('director.name', 'Asha K Rao'), place('director.gender', 'Female')], openAt('pre-1')));
      const slots = slotRows(draft.rows);
      expect(slots.map((r) => target(r).fieldId)).toEqual(['directorCount', 'director1FirstName', 'director1MiddleName', 'director1LastName', 'director1Gender']);
      expect(slots[0]!.newValue).toBe('2');
      expect(slots[1]!.newValue).toBe('Asha');
      expect(slots[1]!.label).toBe('Client Details · Director 1 · Director first name');
      expect(slots.every((r) => !r.heldReason)).toBe(true);
    });

    it('fills the slot that already names the person, by name in any word order, and adds no new slot', () => {
      const pre1 = { responses: { directorCount: '3', director1FirstName: 'Ravi', director1LastName: 'Menon', director2FirstName: 'Kiran', director2MiddleName: 'Prakash', director2LastName: 'Mehta' } } as unknown as ChecklistItemStateSlice;
      const { draft } = planRows(input([place('director.gender', 'Male', 'Kiran Mehta Prakash')], openAt('pre-1', { 'pre-1': pre1 })));
      const slots = slotRows(draft.rows);
      expect(slots.map((r) => target(r).fieldId)).toEqual(['director2Gender']);
    });

    it('puts two new directors on two slots and raises the count to 3 when slot 1 is taken', () => {
      const pre1 = { responses: { directorCount: '2', director1FirstName: 'Ravi', director1LastName: 'Menon' } } as unknown as ChecklistItemStateSlice;
      const { draft } = planRows(input([place('director.name', 'Asha Rao', 'Asha Rao'), place('director.name', 'Lena Park', 'Lena Park')], openAt('pre-1', { 'pre-1': pre1 })));
      const slots = slotRows(draft.rows);
      expect(slots[0]).toMatchObject({ newValue: '3' });
      expect(slots.filter((r) => target(r).fieldId.endsWith('FirstName')).map((r) => [target(r).fieldId, r.newValue])).toEqual([
        ['director2FirstName', 'Asha'],
        ['director3FirstName', 'Lena'],
      ]);
    });

    it('finds the slot through the Proposed Directors entry a PAN matched', () => {
      const pre1 = { responses: { directorCount: '2', director1FirstName: 'Ravi', director1LastName: 'Menon', director2FirstName: 'Asha', director2LastName: 'Rao' } } as unknown as ChecklistItemStateSlice;
      const pre15 = { responses: { directors: 'e1', 'directors.e1.firstName': 'Asha', 'directors.e1.lastName': 'Rao', 'directors.e1.panNumber': 'ABCDE1234F' } } as unknown as ChecklistItemStateSlice;
      const { draft } = planRows(input([place('director.pan', 'ABCDE1234F', 'A. Rao'), place('director.gender', 'Female', 'A. Rao')], openAt('pre-1', { 'pre-1': pre1, 'pre-15': pre15 })));
      expect(slotRows(draft.rows).map((r) => target(r).fieldId)).toEqual(['director2Gender']);
    });
  });

  it("takes a foreign director's mobile with its country code", () => {
    const { draft } = planRows(input([place('director.mobile', '+1 415 555 0134')], openAt('pre-15')));
    const mobile = draft.rows.find((r) => target(r).fieldId === 'mobileNumber')!;
    expect(mobile.newValue).toBe('+14155550134');
    expect(mobile.checks).toContainEqual(expect.objectContaining({ rule: 'format', ok: true }));
    expect(mobile.heldReason).toBeUndefined();
  });

  describe('attaching files (SharePoint copies)', () => {
    const files = (extra: Partial<import('./plan').AttachedFile> = {}) => [{ attachmentId: 'file-2', fileName: 'photo.jpg', docType: 'photo', person: null, ...extra }];
    const withAsha = { 'pre-15': { responses: { directors: 'e1,e2', 'directors.e1.firstName': 'Ravi', 'directors.e1.lastName': 'Menon', 'directors.e2.firstName': 'Asha', 'directors.e2.lastName': 'Rao' } } as unknown as ChecklistItemStateSlice };

    it("attaches a director's photograph, finding the director by the file's folder", () => {
      const { draft } = planRows(input([], openAt('pre-15', withAsha), { files: files({ path: 'Acme/KYC/Asha Rao/photo.jpg' }) }));
      const row = draft.rows.find((r) => r.action === 'checklist.attachFile')!;
      expect(target(row)).toMatchObject({ fieldId: 'recentPhotographUrl', entryId: 'e2' });
      expect(row.label).toContain('Director 2');
    });

    it('asks nothing and attaches nothing when the file names no known director', () => {
      const { draft } = planRows(input([], openAt('pre-15', withAsha), { files: files({ path: 'Acme/KYC/photo.jpg' }) }));
      expect(draft.rows).toEqual([]);
    });

    it('does not offer a file copied again only to attach it when the field already holds a file', () => {
      const filled = { 'pre-15': { responses: { ...(withAsha['pre-15'].responses as Record<string, string>), 'directors.e2.recentPhotographUrl': 's3://old.jpg' } } as unknown as ChecklistItemStateSlice };
      const again = planRows(input([], openAt('pre-15', filled), { files: files({ path: 'KYC/Asha Rao/photo.jpg', onlyIfEmpty: true }) }));
      expect(again.draft.rows).toEqual([]);
      const dropped = planRows(input([], openAt('pre-15', filled), { files: files({ path: 'KYC/Asha Rao/photo.jpg' }) }));
      expect(dropped.draft.rows).toHaveLength(1);
    });
  });

  describe('one person, never two entries', () => {
    const pre15 = (values: Record<string, string>) =>
      ({ 'pre-15': { responses: { directors: 'e1,e2', 'directors.e1.firstName': 'Ravi', 'directors.e1.lastName': 'Menon', ...values } } as unknown as ChecklistItemStateSlice });

    it('matches a name written in another word order and case', () => {
      const state = openAt('pre-15', pre15({ 'directors.e2.firstName': 'Kiran', 'directors.e2.middleName': 'Prakash', 'directors.e2.lastName': 'Mehta' }));
      const row = planRows(input([place('director.dob', '01/02/1980', 'KIRAN mehta Prakash')], state)).draft.rows.find((r) => target(r).stepId === 'pre-15')!;
      expect(target(row)).toMatchObject({ entryId: 'e2' });
      expect(target(row).newEntry).toBeUndefined();
    });

    it('matches by DIN and by passport number before it makes a new entry', () => {
      const state = openAt('pre-15', pre15({ 'directors.e2.firstName': 'Lena', 'directors.e2.din': '01234567', 'directors.e2.passportNumber': 'Z1234567' }));
      const byDin = planRows(input([place('director.din', '01234567', 'L. Park'), place('director.dob', '01/02/1980', 'L. Park')], state)).draft.rows;
      expect(byDin.filter((r) => target(r).stepId === 'pre-15').every((r) => target(r).entryId === 'e2')).toBe(true);
      const byPassport = planRows(input([place('director.passport', 'z1234567', 'Park Lena Jane'), place('director.dob', '01/02/1980', 'Park Lena Jane')], state)).draft.rows;
      expect(byPassport.filter((r) => target(r).stepId === 'pre-15').every((r) => target(r).entryId === 'e2')).toBe(true);
    });

    describe('the John Warden case: four directors stay four', () => {
      const entriesOf = (rows: Array<{ target: Record<string, unknown> }>) => new Set(rows.filter((r) => target(r).stepId === 'pre-15').map((r) => target(r).entryId));
      const fieldOf = (rows: Array<{ target: Record<string, unknown>; newValue?: unknown }>, field: string) => rows.filter((r) => target(r).stepId === 'pre-15' && target(r).fieldId === field).map((r) => r.newValue);

      it('reads "Mr. John" and "John Warden" as one new director, and never fills "Mr" as a first name', () => {
        const { draft } = planRows(
          input(
            [
              place('director.name', 'John Warden', 'John Warden'),
              place('director.pan', 'ABCDE1234F', 'John Warden'),
              place('director.name', 'Mr. John', 'Mr. John'),
              place('director.dob', '01/02/1980', 'Mr. John'),
            ],
            openAt('pre-15'),
          ),
        );
        expect(entriesOf(draft.rows).size).toBe(1);
        expect(fieldOf(draft.rows, 'firstName')).toEqual(['John']);
        expect(fieldOf(draft.rows, 'lastName')).toEqual(['Warden']);
        expect(draft.rows.some((r) => r.newValue === 'Mr' || r.newValue === 'Mr.')).toBe(false);
      });

      it('makes four entries from a KYC sheet of four directors, whatever the titles and name order', () => {
        const people = [
          ['John Warden', 'Mr. John', 'MR JOHN WARDEN', 'ABCDE1234F'],
          ['Asha Rao', 'Ms. Asha', 'Rao Asha', 'PQRSX6789K'],
          ['Ravi Menon', 'Dr. Ravi Menon', 'R. Menon', 'LMNOP4321Q'],
          ['Lena Park', 'Mrs. Lena Park', 'Park Lena', 'FGHIJ5678K'],
        ] as const;
        const placed = people.flatMap(([full, short, other, pan]) => [
          place('director.name', full, full),
          place('director.pan', pan, full),
          place('director.dob', '01/02/1980', short),
          place('director.email', `${pan.toLowerCase()}@example.com`, other),
        ]);
        const { draft } = planRows(input(placed, openAt('pre-15')));
        expect(entriesOf(draft.rows).size).toBe(4);
      });

      it('fills an existing "John Warden" from "Mr. John" and says which director it took', () => {
        const state = openAt('pre-15', pre15({ 'directors.e2.firstName': 'John', 'directors.e2.lastName': 'Warden' }));
        const { draft, questions } = planRows(input([place('director.dob', '01/02/1980', 'Mr. John')], state));
        const row = draft.rows.find((r) => target(r).stepId === 'pre-15')!;
        expect(target(row)).toMatchObject({ entryId: 'e2' });
        expect(target(row).newEntry).toBeUndefined();
        expect(questions.some((q) => q.includes('Mr. John') && q.includes('John Warden'))).toBe(true);
      });

      it('never makes a new director when a short name could be two people, and asks instead', () => {
        const state = openAt('pre-15', pre15({ 'directors.e2.firstName': 'John', 'directors.e2.lastName': 'Warden', 'directors.e3.firstName': 'John', 'directors.e3.lastName': 'Smith', directors: 'e1,e2,e3' }));
        const { draft, questions } = planRows(input([place('director.dob', '01/02/1980', 'Mr. John')], state));
        expect(draft.rows.filter((r) => target(r).stepId === 'pre-15')).toHaveLength(0);
        expect(questions.some((q) => q.includes('more than one director'))).toBe(true);
      });

      it('keeps the same name on its director when the PAN differs, and flags the PAN as a conflict', () => {
        const state = openAt('pre-15', pre15({ 'directors.e2.firstName': 'John', 'directors.e2.lastName': 'Warden', 'directors.e2.panNumber': 'ABCDE1234F' }));
        const rows = planRows(input([place('director.pan', 'ZZZZZ9999Z', 'Mr. John Warden'), place('director.dob', '01/02/1980', 'John Warden')], state)).draft.rows.filter((r) => target(r).stepId === 'pre-15');
        expect(rows.every((r) => target(r).entryId === 'e2' && !target(r).newEntry)).toBe(true);
        const pan = rows.find((r) => target(r).fieldId === 'panNumber')!;
        expect(pan.checks).toContainEqual(expect.objectContaining({ rule: 'conflict', ok: false }));
      });

      it('does not take a likely name whose PAN differs', () => {
        const state = openAt('pre-15', pre15({ 'directors.e2.firstName': 'John', 'directors.e2.lastName': 'Warden', 'directors.e2.panNumber': 'ABCDE1234F' }));
        const rows = planRows(input([place('director.pan', 'ZZZZZ9999Z', 'Mr. John'), place('director.dob', '01/02/1980', 'Mr. John')], state)).draft.rows;
        expect(rows.filter((r) => target(r).stepId === 'pre-15').every((r) => target(r).entryId !== 'e2')).toBe(true);
      });

      it('finds an existing director by personal e-mail or mobile number', () => {
        const state = openAt('pre-15', pre15({ 'directors.e2.firstName': 'John', 'directors.e2.lastName': 'Warden', 'directors.e2.personalMailId': 'John.Warden@Example.com', 'directors.e2.mobileNumber': '+91 98765 43210' }));
        const byMail = planRows(input([place('director.email', 'john.warden@example.com', 'J W'), place('director.dob', '01/02/1980', 'J W')], state)).draft.rows;
        expect(byMail.filter((r) => target(r).stepId === 'pre-15').every((r) => target(r).entryId === 'e2')).toBe(true);
        const byMobile = planRows(input([place('director.mobile', '9876543210', 'Someone'), place('director.dob', '01/02/1980', 'Someone')], state)).draft.rows;
        expect(byMobile.filter((r) => target(r).stepId === 'pre-15').every((r) => target(r).entryId === 'e2')).toBe(true);
      });
    });

    it('keeps two spellings of one new person on one new entry', () => {
      const { draft } = planRows(input([place('director.dob', '01/02/1980', 'Kiran Prakash Mehta'), place('director.din', '01234567', 'Mehta Kiran Prakash')], openAt('pre-15')));
      expect(new Set(draft.rows.filter((r) => target(r).stepId === 'pre-15').map((r) => target(r).entryId)).size).toBe(1);
    });
  });
});
