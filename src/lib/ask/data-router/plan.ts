import { randomUUID } from 'node:crypto';
import { getItem } from '@/data/checklist';
import { checkResponseRow, displayValue, fieldOf, needsManagerApproval, responseKey, stepGateKind, type ResponseTarget, type RowEngagement } from '@/lib/actions/checklist/rules';
import { checkSubjectFieldRow, subjectFieldSide, type SubjectFieldTarget } from '@/lib/actions/registrations/field-rules';
import type { ChangesetDraft, ChangesetRowDraft, RowCheck, RowSource } from '@/lib/ask/changeset/types';
import { catalogEntry, writableUses } from '@/lib/ask/field-catalog';
import { COPY_FIELD_BY_DOC } from '@/lib/ask/field-catalog/upload-fields';
import { normalizeLabel } from '@/lib/ask/field-catalog/rules';
import type { CatalogEntry, FieldUse } from '@/lib/ask/field-catalog/types';
import { maskIdentityValue } from '@/lib/ask/mask';
import { isRepeatField, repeatEntries, type RepeatEntry } from '@/lib/checklist/checklist-repeat';
import { getClientResponseFields } from '@/lib/checklist/checklist-responses';
import type { ChecklistItemStateSlice } from '@/lib/checklist/checklist-state-key';
import { checkFormat } from './formats';
import { nameWords, personMatch, samePerson, splitFullName } from './person-name';
import { compareSources, sourceStrength } from './source-strength';
import type { ReadValue } from './types';

/**
 * Step 4: turns placed values into the rows of a review card. This is plain code over one
 * engagement's saved state. It reads the screen's own rules through `checkResponseRow`, writes
 * nothing, and sends anything it cannot settle back as a question.
 */
export interface PlacedValue {
  value: ReadValue;
  entry: CatalogEntry;
  source: RowSource;
}

export interface AttachedFile {
  attachmentId: string;
  fileName: string;
  docType: string;
  person: string | null;
  /** The folder path and file name, when the file came in a folder; used only to find its person. */
  path?: string;
  /**
   * A SharePoint file read in an earlier fetch and copied again only so it can be attached: it is
   * offered only for a field that holds no file yet, so asking again does not offer it twice.
   */
  onlyIfEmpty?: boolean;
}

/**
 * The director a file is about when its read names nobody (a photograph, a scan with no text): the
 * one known director whose every name word is in the file's name or folders ("KYC/Asha Rao/photo.jpg").
 */
export function personInFileName(fileName: string, names: readonly string[]): string | null {
  const words = new Set(normalizeLabel(fileName.replace(/\.[a-z0-9]{1,5}$/i, '')).split(' ').filter(Boolean));
  const hits = [...new Set(names.map((name) => name.trim()).filter(Boolean))].filter((name) => {
    const parts = normalizeLabel(name).split(' ').filter(Boolean);
    return parts.length >= 2 && parts.every((part) => words.has(part));
  });
  return hits.length === 1 ? hits[0]! : null;
}

export interface PlanInput {
  role: string;
  engagementId: string;
  companyName: string;
  engagement: RowEngagement;
  state: Record<string, ChecklistItemStateSlice | undefined>;
  placed: PlacedValue[];
  files?: AttachedFile[];
  /** What the person asked, for "director 2". */
  instruction: string;
  /**
   * The GST step's fields as saved (`reg-4`, both sides). With them a value REG-01 needs that no
   * checklist step holds gets a row on the GST step, and a value whose checklist step is finished
   * goes to the GST copy instead of waiting for the step to be reopened. Absent leaves them out.
   */
  registration?: { key: string; client: Record<string, string | null>; sbc: Record<string, string | null> };
  /** The run is about GST registration: a value whose checklist step is not open yet also goes to the GST copy. */
  gst?: boolean;
}

export interface PlanResult {
  draft: ChangesetDraft;
  questions: string[];
}

/** The lists a person's facts live on, and the field that names them. */
const PERSON_LISTS = {
  director: { noun: 'Director', step: 'pre-15', group: 'directors' },
  subscriber: { noun: 'Subscriber', step: 'pre-16', group: 'subscribers' },
} as const;
type PersonSubject = keyof typeof PERSON_LISTS;

const listOf = (subject: PersonSubject, state: PlanInput['state']): RepeatEntry[] => {
  const { step, group } = PERSON_LISTS[subject];
  const item = getItem(step);
  const field = item ? getClientResponseFields(item).find((f) => f.id === group) : undefined;
  return field && isRepeatField(field) ? repeatEntries(state[step]?.responses ?? {}, field) : [];
};

const nameOfEntry = (entry: RepeatEntry) =>
  nameWords(entry.values.name || [entry.values.firstName, entry.values.middleName, entry.values.lastName].filter(Boolean).join(' ')).join(' ');

/**
 * The values that name one person on a list, in the order they are trusted: a PAN, a DIN, a passport
 * number, then the personal e-mail and mobile number. A value of one of these finds the entry that
 * holds the same one; an entry that holds a different one is never the same person.
 */
const IDENTITY_FIELDS: Record<PersonSubject, ReadonlyArray<readonly [string, string]>> = {
  director: [
    ['director.pan', 'panNumber'],
    ['director.din', 'din'],
    ['director.passport', 'passportNumber'],
    ['director.email', 'personalMailId'],
    ['director.mobile', 'mobileNumber'],
  ],
  subscriber: [],
};

/** A value compared without spaces, dots, dashes or case; a mobile number by its last ten digits. */
const compactId = (value: string | undefined, field = ''): string => {
  const raw = (value ?? '').trim();
  if (field === 'mobileNumber') return raw.replace(/\D/g, '').slice(-10);
  if (field === 'personalMailId') return raw.toLowerCase();
  return raw.replace(/[\s.-]/g, '').toUpperCase();
};

const HEADING_NUMBER = /\b(?:director|subscriber|shareholder|promoter)\s*(?:no\.?\s*)?(\d+)\b/i;

interface PersonTarget {
  entryId: string;
  newEntry: boolean;
  position: number;
  /** The name saved on the matched entry, so a Client Details slot can be found by it too. */
  savedName?: string;
}

/**
 * Finds one person's entry on a list, so a person is filled once however their name is written:
 *
 * 1. the same PAN, DIN, passport number, personal e-mail or mobile number;
 * 2. the same name, titles and case left out, in any word order ("Mr. JOHN WARDEN" is John Warden);
 * 3. "director 2" in the label or the request;
 * 4. a likely name ("Mr. John" or "J. Warden" for John Warden) when it fits one person only. The
 *    card then says which person it was taken to be (`notes`);
 * 5. else a new entry. A likely name that fits two or more people is never a new entry: the plan
 *    asks whose value it is.
 *
 * People already in this run count as candidates too, so two spellings in one sheet share one new
 * entry. The same full name keeps its entry even when a PAN, DIN, passport, e-mail or mobile differs:
 * the differing value then shows as a failed conflict check, so nothing is overwritten and no second
 * person is made. A likely name or a "Director 2" heading is never taken when those values differ.
 */
function personTargeter(subject: PersonSubject, input: PlanInput, notes: string[]) {
  const entries = listOf(subject, input.state);
  const groups: Array<{ name: string; target: PersonTarget; ids: Map<string, string> }> = [];
  const byIdentity = new Map<string, PersonTarget>();
  let added = 0;
  const askedNumber = Number(HEADING_NUMBER.exec(input.instruction)?.[1] ?? 0);
  const fresh = (): PersonTarget => {
    added += 1;
    return { entryId: `ask${randomUUID().slice(0, 8)}`, newEntry: true, position: entries.length + added };
  };
  const noun = PERSON_LISTS[subject].noun.toLowerCase();
  return (person: string | null, values: readonly PlacedValue[]): PersonTarget | null => {
    const name = person && !HEADING_NUMBER.test(person) ? nameWords(person).join(' ') : '';
    const numbered = Number(person ? HEADING_NUMBER.exec(person)?.[1] ?? 0 : 0) || askedNumber;
    const groupKey = name || (person ? normalizeLabel(person) : '') || '-';
    const ids = new Map<string, string>();
    for (const [key, field] of IDENTITY_FIELDS[subject]) {
      const id = compactId(values.find((v) => v.entry.key === key)?.value.value, field);
      if (id) ids.set(field, id);
    }
    // Another person when a value that names one person differs.
    const clashes = (theirs: (field: string) => string) => [...ids].some(([field, id]) => {
      const other = theirs(field);
      return Boolean(other) && other !== id;
    });
    const entryClashes = (entry: RepeatEntry) => clashes((field) => compactId(entry.values[field], field));
    const groupClashes = (group: (typeof groups)[number]) => clashes((field) => group.ids.get(field) ?? '');
    const remember = (target: PersonTarget) => {
      const group = groups.find((g) => g.target.entryId === target.entryId);
      if (group) for (const [field, id] of ids) if (!group.ids.has(field)) group.ids.set(field, id);
      groups.push({ name: groupKey, target, ids: new Map(ids) });
      for (const [field, id] of ids) if (!byIdentity.has(`${field}:${id}`)) byIdentity.set(`${field}:${id}`, target);
      return target;
    };
    const ofEntry = (entry: RepeatEntry): PersonTarget => ({ entryId: entry.id, newEntry: false, position: entry.index, savedName: nameOfEntry(entry) || undefined });

    // 1. The same identity value, in this run or on the list.
    const knownById = [...ids].map(([field, id]) => byIdentity.get(`${field}:${id}`)).find(Boolean);
    if (knownById) return remember(knownById);
    const entryById = [...ids].map(([field, id]) => entries.find((e) => compactId(e.values[field], field) === id)).find(Boolean);
    if (entryById) return remember(ofEntry(entryById));

    // 2. The same name.
    // A differing ID here is a conflict on this person, shown as a failed check, not a second person.
    const sameInRun = groups.find((g) => g.name === groupKey || (name && samePerson(g.name, name)));
    if (sameInRun) return remember(sameInRun.target);
    const sameOnList = name ? entries.find((e) => samePerson(nameOfEntry(e), name)) : undefined;
    if (sameOnList) return remember(ofEntry(sameOnList));

    // 3. "Director 2".
    const byNumber = numbered ? entries[numbered - 1] : undefined;
    if (byNumber && !entryClashes(byNumber)) return remember(ofEntry(byNumber));

    // 4. A likely name, when it fits one person only.
    if (name) {
      const candidates = new Map<string, { target: PersonTarget; shown: string }>();
      for (const e of entries) {
        if (personMatch(nameOfEntry(e), name) === 'likely' && !entryClashes(e)) candidates.set(e.id, { target: ofEntry(e), shown: nameOfEntry(e) });
      }
      for (const g of groups) {
        if (g.name !== '-' && personMatch(g.name, name) === 'likely' && !groupClashes(g)) {
          const before = candidates.get(g.target.entryId);
          // The longer spelling is the one to show.
          if (!before || g.name.length > before.shown.length) candidates.set(g.target.entryId, { target: g.target, shown: g.name });
        }
      }
      if (candidates.size === 1) {
        const [only] = [...candidates.values()];
        notes.push(`I took "${person}" to be the same ${noun} as "${titleCase(only!.shown)}". Tell me if they are different people.`);
        return remember(only!.target);
      }
      if (candidates.size > 1) {
        notes.push(`"${person}" could be more than one ${noun} (${[...candidates.values()].map((c) => titleCase(c.shown)).join(', ')}), so I left those values out.`);
        return null;
      }
    }

    // 5. A new person; or a value with no name on a list that already has people, which is asked.
    if (name || numbered || entries.length === 0) return remember(fresh());
    return null;
  };
}

const titleCase = (text: string) => text.replace(/\b[a-z]/g, (c) => c.toUpperCase());

/**
 * Client Details (`pre-1`) keeps up to four proposed directors in fixed slots (`director1FirstName` …).
 * A director's name, gender and residency fill the slot that already holds the same person (by name,
 * in any word order); a person on no slot takes the first empty one, or the slot their heading names.
 */
const SLOT_STEP = 'pre-1';
const SLOT_COUNT_FIELD = 'directorCount';
const MAX_SLOTS = 4;

const slotName = (responses: Record<string, string | undefined>, n: number) =>
  normalizeLabel([responses[`director${n}FirstName`], responses[`director${n}MiddleName`], responses[`director${n}LastName`]].filter(Boolean).join(' '));

function slotTargeter(input: PlanInput) {
  const responses = (input.state[SLOT_STEP]?.responses ?? {}) as Record<string, string | undefined>;
  const takenThisRun = new Map<number, string[]>();
  const isEmpty = (n: number) => !slotName(responses, n) && !takenThisRun.has(n);
  return (names: string[], numbered: number): number | null => {
    const wanted = names.map(normalizeLabel).filter(Boolean);
    const sameAs = (other: string) => wanted.some((name) => samePerson(other, name));
    for (let n = 1; n <= MAX_SLOTS; n += 1) {
      const saved = slotName(responses, n);
      if (saved && sameAs(saved)) return n;
    }
    for (const [n, taken] of takenThisRun) if (taken.some(sameAs)) return n;
    const pick = numbered >= 1 && numbered <= MAX_SLOTS && isEmpty(numbered) ? numbered : [1, 2, 3, 4].find(isEmpty);
    if (!pick) return null;
    takenThisRun.set(pick, wanted);
    return pick;
  };
}

/** The Client Details slot field a director fact fills (`director#FirstName`), if it has one. */
const slotUseOf = (entry: CatalogEntry): FieldUse | undefined =>
  entry.subject === 'director' ? entry.uses.find((use) => use.source === 'checklist' && use.ref === SLOT_STEP && use.field.includes('#')) : undefined;

/** A whole name fills first, middle and last name. */
function expandValue(placed: PlacedValue): PlacedValue[] {
  if (!placed.entry.expands?.length) return [placed];
  // "Mr. John Warden" fills John and Warden; the title is never a first name.
  const { first, middle, last } = splitFullName(placed.value.value);
  const piece = (suffix: string, value: string) => {
    const entry = placed.entry.expands!.map(catalogEntry).find((e) => e?.key.endsWith(suffix));
    return entry && value ? [{ ...placed, entry, value: { ...placed.value, value } }] : [];
  };
  return [...piece('first_name', first), ...piece('middle_name', middle), ...piece('last_name', last)];
}

const displayLabel = (subject: PersonSubject | null, target: PersonTarget | null, person: string | null, field: string) =>
  subject && target
    ? `${PERSON_LISTS[subject].noun} ${target.position}${target.newEntry && person ? ` (new: ${person})` : target.newEntry ? ' (new)' : ''} · ${field}`
    : field;

function maskedAnswer(entry: CatalogEntry, value: string): string {
  return entry.sensitivity === 'identity' ? maskIdentityValue(value) : value;
}

const fileWord = (source: RowSource | null | undefined) => (source?.kind === 'attachment' && source.fileName ? source.fileName : 'another source');

/**
 * Two documents on one fact (the fill-everything build): code chooses by the documents' strength
 * (`compareSources`: signed, final, plain, draft, then the newer one), so a fill never stops to ask.
 * The chosen row carries a note that names the other file and its value, and offers that value with
 * "Use this" unless the field is sensitive. The note is `ok`, so it does not hold the row back.
 */
export const DOCUMENTS_CHOSEN = 'documents_chosen';

function chosenNote(entry: CatalogEntry, loser: { value: string; source: RowSource | null }, winner: RowSource | null): RowCheck {
  const strength = sourceStrength(winner);
  const why = strength.word ? ` (${strength.word})` : '';
  const value = maskedAnswer(entry, loser.value);
  return {
    rule: DOCUMENTS_CHOSEN,
    ok: true,
    message: `Documents differ: I used ${fileWord(winner)}${why}. ${fileWord(loser.source)} says ${value}${/[.!?]$/.test(value) ? '' : '.'}`,
    ...(entry.sensitivity === 'identity' ? {} : { choice: loser.value }),
  };
}

/**
 * Settles a second value for a fact already on the card: the stronger document's value stays or
 * takes the row's place (`replacement` is the row the new value would make), and the other is kept
 * as a note. Returns nothing; it changes `earlier` in place so the row keeps its place on the card.
 */
function settleConflict(entry: CatalogEntry, earlier: ChangesetRowDraft, incoming: { value: string; source: RowSource | null; replacement: ChangesetRowDraft | null }): void {
  const normal = checkFormat(entry, incoming.value).value;
  if (earlier.newValue === normal) return;
  const notes = earlier.checks.filter((check) => check.rule === DOCUMENTS_CHOSEN);
  if (incoming.replacement && compareSources(incoming.source, earlier.source) > 0) {
    const lost = { value: typeof earlier.newValue === 'string' ? earlier.newValue : String(earlier.newValue ?? ''), source: earlier.source };
    Object.assign(earlier, incoming.replacement, { checks: [...incoming.replacement.checks, ...notes, chosenNote(entry, lost, incoming.source)] });
    return;
  }
  earlier.checks.push(chosenNote(entry, { value: normal, source: incoming.source }, earlier.source));
}

/**
 * A row held only until another answer is given is read again when that answer is on the same card
 * ("resident in India" for a director's PAN, "Subscriber type" for its category). The answer's row
 * moves before the row it releases, because a card is applied in order and each row is checked
 * against what is saved by then. Chains (type, then category, then address) settle in one pass,
 * since a row released earlier in the pass counts for the rows after it.
 */
function releaseByCardAnswers(rows: ChangesetRowDraft[], seen: ReadonlyMap<string, ChangesetRowDraft>, input: PlanInput): void {
  const conditionHeld = (row: ChangesetRowDraft) => row.checks.some((check) => check.rule === 'condition' && !check.ok);
  // A pass releases what the answers on the card allow; another pass follows while one released anything.
  for (let released = true; released; ) {
    released = false;
    for (const row of [...rows]) {
      if (releaseRow(row)) released = true;
    }
  }

  function releaseRow(row: ChangesetRowDraft): boolean {
    if (row.action !== 'checklist.setResponse' || !conditionHeld(row)) return false;
    const target = row.target as unknown as ResponseTarget;
    const showWhen = fieldOf(target)?.showWhen;
    if (!showWhen) return false;
    const parent = seen.get(`${target.stepId}/${responseKey({ ...target, fieldId: showWhen.field.split('.').pop()! })}`);
    if (!parent || parent.heldReason || typeof parent.newValue !== 'string' || !parent.newValue) return false;
    if (rows.indexOf(parent) > rows.indexOf(row)) {
      rows.splice(rows.indexOf(parent), 1);
      rows.splice(rows.indexOf(row), 0, parent);
    }
    const pending: Record<string, string> = {};
    for (const earlier of rows.slice(0, rows.indexOf(row))) {
      const t = earlier.target as unknown as ResponseTarget;
      if (earlier.action !== 'checklist.setResponse' || earlier.heldReason || t.stepId !== target.stepId) continue;
      if (typeof earlier.newValue === 'string' && earlier.newValue) pending[responseKey(t)] = earlier.newValue;
    }
    const checked = checkResponseRow({ role: input.role, target, value: String(row.newValue ?? ''), state: input.state, engagement: input.engagement, pending });
    const notes = row.checks.filter((check) => check.rule === DOCUMENTS_CHOSEN || check.rule === 'documents_differ');
    row.checks = [...checked.checks, ...notes];
    if (checked.heldReason) row.heldReason = checked.heldReason;
    else delete row.heldReason;
    // Still held, now with the card's answer read ("does not apply while … is Yes"): no further pass.
    return !conditionHeld(row);
  }
}

export function planRows(input: PlanInput): PlanResult {
  const questions: string[] = [];
  const rows: ChangesetRowDraft[] = [];
  const seen = new Map<string, ChangesetRowDraft>();

  const makeRow = (
    target: ResponseTarget,
    value: string,
    label: string,
    source: RowSource | null,
    extra: { action?: string; isFile?: boolean; pending?: Record<string, string> } = {},
  ): ChangesetRowDraft | null => {
    const fullTarget: ResponseTarget = { ...target, ...(needsManagerApproval(target.stepId) ? { needsManager: true } : {}) };
    const checked = checkResponseRow({ role: input.role, target: fullTarget, value, state: input.state, engagement: input.engagement, isFile: extra.isFile, pending: extra.pending });
    // The same value is already there, so there is nothing to review.
    if (checked.oldValue && checked.oldValue === checked.value) return null;
    const field = fieldOf(fullTarget);
    return {
      action: extra.action ?? 'checklist.setResponse',
      target: { ...fullTarget },
      label,
      oldValue: checked.oldValue,
      newValue: extra.isFile ? value : checked.value,
      displayOld: displayValue(checked.oldValue, checked.sensitive, field?.options),
      displayNew: displayValue(checked.value, checked.sensitive, field?.options),
      sensitive: checked.sensitive,
      source,
      checks: checked.checks,
      ...(checked.heldReason ? { heldReason: checked.heldReason } : {}),
    };
  };

  /** A row on a registration step's field (`registrations.setField`); `position` fills a director slot. */
  const registrationRow = (
    entry: CatalogEntry,
    use: FieldUse,
    value: string,
    label: string,
    source: RowSource | null,
    extra: { position?: number; home?: { step: string; field: string } } = {},
  ): { key: string; row: ChangesetRowDraft | null } | null => {
    const reg = input.registration;
    if (!reg || use.ref !== reg.key) return null;
    if (use.field.includes('#') && !extra.position) return null;
    const fieldKey = use.field.replace('#', String(extra.position ?? ''));
    const side = subjectFieldSide(use.ref, fieldKey);
    if (!side) return null;
    const target: SubjectFieldTarget = {
      engagementId: input.engagementId,
      kind: 'registration',
      key: use.ref,
      side,
      fieldKey,
      catalogKey: entry.key,
      ...(extra.home ? { homeStep: extra.home.step, homeField: extra.home.field } : {}),
    };
    const oldValue = (reg[side][fieldKey] ?? '').trim();
    const homeValue = extra.home ? input.state[extra.home.step]?.responses?.[extra.home.field] : undefined;
    const checked = checkSubjectFieldRow({ role: input.role, target, value, oldValue, homeValue });
    const key = `${use.ref}#${side}/${fieldKey}`;
    if (checked.oldValue && checked.oldValue === checked.value) return { key, row: null };
    return {
      key,
      row: {
        action: 'registrations.setField',
        target: Object.fromEntries(Object.entries(target).filter(([, v]) => v !== undefined)) as ChangesetRowDraft['target'],
        label,
        oldValue: checked.oldValue,
        newValue: checked.value,
        displayOld: checked.oldValue,
        displayNew: checked.value,
        sensitive: false,
        source,
        checks: checked.checks,
        ...(checked.heldReason ? { heldReason: checked.heldReason } : {}),
      },
    };
  };

  /**
   * A checklist row held only by its step's gate goes to the registration's copy of the field: always
   * when the step is finished (it is never reopened for a registration), and on a GST run also when
   * the step is not open yet. A field another role fills stays held.
   */
  const copyInstead = (row: ChangesetRowDraft, stepId: string): boolean => {
    if (!input.registration || row.checks.some((check) => check.rule === 'owner' && !check.ok)) return false;
    const held = row.checks.some((check) => check.rule === 'gate' && !check.ok);
    const kind = stepGateKind(input.state, input.role, stepId);
    // A step not open yet takes a draft now (PLAN K), but a GST run still writes the registration's copy.
    return input.gst === true ? held || kind === 'locked' : held && kind === 'done';
  };

  const registrationUse = (entry: CatalogEntry): FieldUse | undefined =>
    input.registration ? writableUses(entry).find((use) => use.source === 'registration' && use.ref === input.registration!.key) : undefined;

  /** The first place this person may fill now; else the first place, held with the reason. */
  const companyUse = (entry: CatalogEntry): FieldUse | null => {
    const uses = writableUses(entry).filter((use) => use.source === 'checklist');
    const fillable = (use: FieldUse) => {
      const { checks } = checkResponseRow({
        role: input.role,
        target: { engagementId: input.engagementId, stepId: use.ref, fieldId: use.field },
        value: '',
        state: input.state,
        engagement: input.engagement,
        isFile: true,
      });
      return !checks.some((check) => !check.ok && (check.rule === 'gate' || check.rule === 'owner'));
    };
    // An open step first; a step not open yet takes a draft (PLAN K) when no open step uses the fact.
    const open = uses.find((use) => fillable(use) && stepGateKind(input.state, input.role, use.ref) !== 'locked') ?? uses.find(fillable);
    return open ?? uses[0] ?? null;
  };

  // A one-word name ("Mr. John") that is part of a whole name in the same run ("John Warden") adds
  // nothing, and split on its own it would fill "John" as a last name or "Mr" as a first name.
  const wholeNames = input.placed.filter((p) => p.entry.expands?.length && nameWords(p.value.value).length >= 2).map((p) => p.value.value);
  const partName = (p: PlacedValue) => Boolean(p.entry.expands?.length) && nameWords(p.value.value).length === 1 && wholeNames.some((whole) => personMatch(whole, p.value.value) !== 'no');
  const placed = input.placed.filter((p) => !partName(p)).flatMap(expandValue);
  const personTargets = new Map<string, PersonTarget | null>();
  const targeters = { director: personTargeter('director', input, questions), subscriber: personTargeter('subscriber', input, questions) };
  const targetFor = (subject: PersonSubject, person: string | null) => {
    const key = `${subject}:${person ?? ''}`;
    if (!personTargets.has(key)) {
      const theirs = placed.filter((p) => p.entry.subject === subject && p.value.person === person);
      personTargets.set(key, targeters[subject](person, theirs));
    }
    return personTargets.get(key)!;
  };
  // Whole names are placed first, in the order the documents give them (so new directors keep that
  // order), and a part of a name after them: "Mr. John" then finds John Warden's entry, never the other way round.
  const partOfName = (person: string | null) => {
    const words = nameWords(person);
    return words.length < 2 || words.some((word) => word.length === 1) ? 1 : 0;
  };
  for (const subject of ['director', 'subscriber'] as const) {
    const people = [...new Set(placed.filter((p) => p.entry.subject === subject).map((p) => p.value.person))];
    people.sort((a, b) => partOfName(a) - partOfName(b));
    for (const person of people) targetFor(subject, person);
  }

  // Client Details slots: one per director in this run, found by the names the run knows for them.
  const slots = slotTargeter(input);
  const slotFor = new Map<string, number | null>();
  const slotOf = (person: string | null, target: PersonTarget): number | null => {
    const key = person ?? '';
    if (!slotFor.has(key)) {
      const theirs = placed.filter((p) => p.entry.subject === 'director' && p.value.person === person);
      const piece = (suffix: string) => theirs.find((p) => p.entry.key === `director.${suffix}`)?.value.value ?? '';
      const typed = [piece('first_name'), piece('middle_name'), piece('last_name')].filter(Boolean).join(' ');
      const names = [person && !HEADING_NUMBER.test(person) ? person : '', target.savedName ?? '', typed].filter(Boolean);
      const numbered = Number(person ? HEADING_NUMBER.exec(person)?.[1] ?? 0 : 0) || (names.length ? 0 : target.position);
      slotFor.set(key, slots(names, numbered));
    }
    return slotFor.get(key)!;
  };
  const savedCount = Number(input.state[SLOT_STEP]?.responses?.[SLOT_COUNT_FIELD] ?? 0) || 0;
  let slotsNeeded = 0;
  let firstSlotRow: ChangesetRowDraft | null = null;

  /** The same fact on the director's Client Details slot, as its own row after the Proposed Directors one. */
  const addSlotRow = (entry: CatalogEntry, value: PlacedValue['value'], source: RowSource, person: PersonTarget) => {
    const use = slotUseOf(entry);
    const n = use ? slotOf(value.person, person) : null;
    if (!use || !n) return;
    const target: ResponseTarget = { engagementId: input.engagementId, stepId: SLOT_STEP, fieldId: use.field.replace('#', String(n)) };
    const key = `${SLOT_STEP}/${target.fieldId}`;
    // The slot shows only while the count reaches it, so the row is read with the count it will have.
    const count = String(Math.max(savedCount, n, 2));
    const row = makeRow(target, value.value, `Client Details · Director ${n} · ${entry.label}`, source, { pending: { [SLOT_COUNT_FIELD]: count } });
    const earlier = seen.get(key);
    if (earlier) {
      settleConflict(entry, earlier, { value: value.value, source, replacement: row });
      return;
    }
    slotsNeeded = Math.max(slotsNeeded, n);
    if (!row) return;
    seen.set(key, row);
    rows.push(row);
    firstSlotRow ??= row;
  };

  for (const item of placed) {
    const { entry, value, source } = item;
    const subject = entry.subject === 'director' || entry.subject === 'subscriber' ? entry.subject : null;
    const person = subject && targetFor(subject, value.person);
    if (subject && !person) {
      questions.push(`Which ${PERSON_LISTS[subject].noun.toLowerCase()} is the ${entry.label} ${maskedAnswer(entry, value.value)} for? Tell me a name or a number.`);
      continue;
    }
    const use = subject ? writableUses(entry).find((u) => u.repeat === PERSON_LISTS[subject].group) : companyUse(entry);
    const regUse = registrationUse(entry);
    const keepRegistrationRow = (made: { key: string; row: ChangesetRowDraft | null } | null): boolean => {
      if (!made) return false;
      const earlier = seen.get(made.key);
      if (earlier) {
        settleConflict(entry, earlier, { value: value.value, source, replacement: made.row });
        return true;
      }
      if (made.row) {
        seen.set(made.key, made.row);
        rows.push(made.row);
      }
      return true;
    };
    if (!use) {
      // A value only the GST step holds (district, premises, SAC codes …).
      if (regUse && !subject && keepRegistrationRow(registrationRow(entry, regUse, value.value, `GST registration · ${entry.label}`, source))) continue;
      questions.push(`I have no place to save "${value.label}".`);
      continue;
    }
    const target: ResponseTarget = {
      engagementId: input.engagementId,
      stepId: use.ref,
      fieldId: use.field,
      ...(use.repeat && person ? { group: use.repeat, entryId: person.entryId, ...(person.newEntry ? { newEntry: true } : {}) } : {}),
    };
    const key = `${use.ref}/${responseKey(target)}`;
    const earlier = seen.get(key);
    if (earlier) {
      // Two documents on one fact: the stronger one's value is used, the other kept as a note.
      settleConflict(entry, earlier, { value: value.value, source, replacement: makeRow(target, value.value, earlier.label, source) });
      continue;
    }
    const row = makeRow(target, value.value, displayLabel(subject, person, value.person, entry.label), source);
    if (!row) continue;
    // The checklist step is finished (or, on a GST run, not open yet): the GST copy takes the value.
    if (regUse && copyInstead(row, use.ref) && (!person || !person.newEntry)) {
      const copy = registrationRow(entry, regUse, value.value, `${displayLabel(subject, person, value.person, entry.label)} (GST copy)`, source, {
        position: person?.position,
        home: { step: use.ref, field: responseKey(target) },
      });
      if (keepRegistrationRow(copy)) continue;
    }
    seen.set(key, row);
    rows.push(row);
    if (subject === 'director' && person) addSlotRow(entry, value, source, person);
  }

  // A director on a slot the saved count does not reach raises the count, in a row before the slots.
  if (slotsNeeded > savedCount && savedCount < MAX_SLOTS && firstSlotRow) {
    const count = String(Math.max(slotsNeeded, 2));
    const countRow = makeRow({ engagementId: input.engagementId, stepId: SLOT_STEP, fieldId: SLOT_COUNT_FIELD }, count, 'Client Details · Proposed directors', null);
    if (countRow) {
      seen.set(`${SLOT_STEP}/${SLOT_COUNT_FIELD}`, countRow);
      rows.splice(rows.indexOf(firstSlotRow), 0, countRow);
    }
  }

  releaseByCardAnswers(rows, seen, input);

  // A row whose field depends on an empty answer gets a row asking for it, placed before it.
  for (const row of [...rows]) {
    const target = row.target as unknown as ResponseTarget;
    const field = fieldOf(target);
    if (!field?.showWhen || !row.checks.some((check) => check.rule === 'condition' && !check.ok)) continue;
    if (input.state[target.stepId]?.responses?.[field.showWhen.field]?.trim()) continue;
    const parentId = field.showWhen.field.split('.').pop()!;
    const parentTarget: ResponseTarget = { ...target, fieldId: parentId };
    const key = `${target.stepId}/${responseKey(parentTarget)}`;
    if (seen.has(key)) continue;
    const parent = fieldOf(parentTarget);
    if (!parent) continue;
    const person = row.label.includes(' · ') ? row.label.split(' · ')[0]! : null;
    const question = makeRow(parentTarget, '', person ? `${person} · ${parent.label}` : parent.label, null);
    if (!question) continue;
    seen.set(key, question);
    rows.splice(rows.indexOf(row), 0, question);
  }

  // The copy of an identity document (or a photograph) goes on the same person's entry, as its own row.
  // A file whose read names nobody is matched to a known director by its file name.
  const knownDirectors = [
    ...listOf('director', input.state).map((entry) => nameOfEntry(entry)),
    ...placed.filter((p) => p.entry.subject === 'director' && p.value.person && !HEADING_NUMBER.test(p.value.person)).map((p) => p.value.person!),
  ];
  for (const file of input.files ?? []) {
    const fieldId = COPY_FIELD_BY_DOC[file.docType];
    const who = file.person ?? personInFileName(file.path ?? file.fileName, knownDirectors);
    const person = fieldId ? targetFor('director', who) : null;
    if (!fieldId || !person) continue;
    const target: ResponseTarget = {
      engagementId: input.engagementId,
      stepId: PERSON_LISTS.director.step,
      fieldId,
      group: PERSON_LISTS.director.group,
      entryId: person.entryId,
      ...(person.newEntry ? { newEntry: true } : {}),
      attachmentId: file.attachmentId,
    };
    const field = fieldOf(target);
    const row = makeRow(target, file.fileName, displayLabel('director', person, who, field?.label ?? 'Copy'), { kind: 'attachment', attachmentId: file.attachmentId }, { action: 'checklist.attachFile', isFile: true });
    if (row && file.onlyIfEmpty && row.oldValue) continue;
    if (row) rows.push({ ...row, displayNew: file.fileName, displayOld: row.oldValue ? 'A file is already attached' : '', sensitive: false });
  }

  return {
    draft: { title: `Details for ${input.companyName}`, tier: 'T2', engagementId: input.engagementId, rows },
    questions,
  };
}
