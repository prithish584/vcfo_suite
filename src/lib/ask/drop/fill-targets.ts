import { createHash } from 'node:crypto';
import { getItem } from '@/data/checklist';
import { candidatesFor } from '@/lib/ask/data-router/candidates';
import type { ReadValue } from '@/lib/ask/data-router/types';
import { catalogEntry, FIELD_CATALOG, placedEntry, writableUses } from '@/lib/ask/field-catalog';
import { normalizeLabel } from '@/lib/ask/field-catalog/rules';
import type { CatalogEntry, FieldUse } from '@/lib/ask/field-catalog/types';
import { isRepeatField, repeatEntries } from '@/lib/checklist/checklist-repeat';
import { getClientResponseFields } from '@/lib/checklist/checklist-responses';

/**
 * WHEN A WHOLE-FOLDER FILL MAY STOP READING (item 7 of the fill-gaps work).
 *
 * A fill fetch reads the client's folder in priority order (`byFetchPriority`). Before it reads, it
 * notes the facts a document can answer that the checklist still lacks (`fillTargets`). After each
 * file, the keys its values settle on are added up (`coveredBy`). Once every missing fact has a
 * candidate value (a person's fact once per director), the files not read yet are left out.
 *
 * Only facts the reader is built to find count (`CatalogEntry.foundIn`), only on the steps before
 * incorporation, and only fields that always show: a field behind a condition (an Aadhaar number
 * only for a resident) may never be in any file, and waiting for it would read the whole folder
 * again. The foreign parent's facts (and its signatory's) count only for a subsidiary. A later filing
 * (ADT-1, INC-20A, FC-GPR) is taken when a file has it, but never waited for.
 */

type StepState = Record<string, { responses?: Record<string, string> } | undefined>;

export interface FillTargets {
  /** Catalog keys a document can answer that are empty on the checklist. */
  keys: string[];
  /** How many directors each director fact is wanted for. */
  people: number;
}

/** Keys found so far, each with the people (as short hashes) it was found for; `-` for a company fact. */
export type Covered = Record<string, string[]>;

const PERSON = new Set(['director', 'subscriber']);

const fieldOfUse = (use: FieldUse) => {
  const item = getItem(use.ref);
  const fields = item ? getClientResponseFields(item) : [];
  if (!use.repeat) return fields.find((f) => f.id === use.field);
  const group = fields.find((f) => f.id === use.repeat);
  return group && isRepeatField(group) ? group.entryFields?.find((f) => f.id === use.field) : undefined;
};

/** The checklist use that stands for this fact: its own, or (for a whole name) its first name's. */
function checklistUse(entry: CatalogEntry): FieldUse | undefined {
  const own = writableUses(entry).find((use) => use.source === 'checklist');
  if (own || !entry.expands?.length) return own;
  const first = catalogEntry(entry.expands[0]!);
  return first ? writableUses(first).find((use) => use.source === 'checklist') : undefined;
}

/** The facts a document can answer, each with the field that holds it, when that field always shows. */
const ANSWERABLE: ReadonlyArray<{ entry: CatalogEntry; use: FieldUse }> = FIELD_CATALOG.flatMap((entry) => {
  if (!entry.foundIn?.length || entry.fills || entry.format === 'file') return [];
  const use = checklistUse(entry);
  const field = use ? fieldOfUse(use) : undefined;
  return use && field && !field.showWhen && getItem(use.ref)?.bucket === 'pre-inc' ? [{ entry, use }] : [];
});

/** Facts only a subsidiary has: its foreign parent and the parent's signatory. */
const PARENT_SUBJECTS = new Set(['parent', 'signatory']);

function listOf(state: StepState, use: FieldUse) {
  const item = getItem(use.ref);
  const group = item ? getClientResponseFields(item).find((f) => f.id === use.repeat) : undefined;
  return group && isRepeatField(group) ? repeatEntries(state[use.ref]?.responses ?? {}, group) : [];
}

/** The facts a fill still needs from documents, read from the project's checklist as saved. */
export function fillTargets(state: StepState, opts: { subsidiary?: boolean } = {}): FillTargets {
  const directorUse = writableUses(catalogEntry('director.first_name')!).find((use) => use.repeat === 'directors');
  const directors = directorUse ? listOf(state, directorUse).length : 0;
  const slots = Number(state['pre-1']?.responses?.directorCount ?? 0) || 0;
  const people = Math.max(directors, slots, 1);
  const keys: string[] = [];
  for (const { entry, use } of ANSWERABLE) {
    if (PARENT_SUBJECTS.has(entry.subject) && !opts.subsidiary) continue;
    if (use.repeat) {
      const filled = listOf(state, use).filter((e) => e.values[use.field]?.trim()).length;
      if (filled < (entry.subject === 'director' ? people : 1)) keys.push(entry.key);
    } else if (!state[use.ref]?.responses?.[use.field]?.trim()) {
      keys.push(entry.key);
    }
  }
  return { keys, people };
}

/** A person's name as a short hash, so the run state (which is stored) holds no names. */
const personTag = (name: string | null) => (name ? createHash('sha256').update(normalizeLabel(name)).digest('hex').slice(0, 10) : '-');

/** The catalog key a value would settle on with no model, with the target fact a whole name counts for. */
function keysOf(value: ReadValue): string[] {
  const subject = /subscriber|shareholder/i.test(value.person ?? '') ? 'subscriber' : value.person ? 'director' : null;
  const found = value.targetKey ? catalogEntry(value.targetKey) : (candidatesFor(value, subject).exact ?? undefined);
  if (!found) return [];
  const placed = placedEntry(found);
  // A first or last name counts toward the whole name the targets ask for.
  const whole = FIELD_CATALOG.find((entry) => entry.expands?.includes(placed.key));
  return [...new Set([found.key, placed.key, ...(whole ? [whole.key] : [])])];
}

/** Adds the keys these values settle on to what was found so far. Returns a new record. */
export function coveredBy(covered: Covered | undefined, values: readonly ReadValue[]): Covered {
  const next: Covered = Object.fromEntries(Object.entries(covered ?? {}).map(([key, tags]) => [key, [...tags]]));
  for (const value of values) {
    if (!value.value?.trim()) continue;
    for (const key of keysOf(value)) {
      const entry = catalogEntry(key);
      const tag = entry && PERSON.has(entry.subject) ? personTag(value.person) : '-';
      const tags = (next[key] ??= []);
      if (!tags.includes(tag)) tags.push(tag);
    }
  }
  return next;
}

/** True once every missing fact has a candidate value: a director fact for every director. */
export function everyTargetCovered(targets: FillTargets | undefined, covered: Covered | undefined): boolean {
  if (!targets || targets.keys.length === 0) return false;
  return targets.keys.every((key) => {
    const tags = covered?.[key] ?? [];
    const entry = catalogEntry(key);
    return entry?.subject === 'director' ? tags.filter((tag) => tag !== '-').length >= targets.people : tags.length > 0;
  });
}
