import { getPostIncPhases, getPreIncPhases, getRegistrationPhases } from '@/data/checklist';
import type { ChecklistItemStateSlice } from '@/lib/checklist/checklist-state-key';
import { buildRegistrationFacts, REGISTRATION_ANSWER_FIELDS } from '@/lib/registrations/registration-facts';
import type { Stage } from '@/lib/projects/stage';

/**
 * START POINT (client onboarding M1, closes O-T18-02): where SBC's work starts for a client that
 * joins the app, and what that does to the project's checklist.
 *
 * | Start         | pre-*                                  | post-*                                 | reg-*                                    |
 * |---------------|----------------------------------------|----------------------------------------|------------------------------------------|
 * | Incorporation | open (today's flow)                    | open                                   | open                                     |
 * | Registrations | not-applicable, "Done before onboarding" | not-applicable, "Done before onboarding" | held ones completed; the rest left open |
 * | Compliances   | not-applicable, "Done before onboarding" | not-applicable, "Done before onboarding" | held ones completed; the rest not-applicable, "Not held at onboarding" |
 *
 * In both later starts `pre-12` (Certificate of Incorporation) is kept `completed` with the
 * company name, CIN, PAN, TAN and the incorporation date, so every reader of "incorporated" and the
 * compliance trigger extractor find them. A held registration is `completed`, not not-applicable:
 * the registrations register shows not-applicable as "Not needed". The sequential gate counts both
 * statuses as done.
 *
 * The rule that protects real work: a step that a person already worked on is never overwritten.
 * Steps this module closed itself carry one of its notes, so applying a new start point later
 * (the onboarding page's Start point step) may change them again, and an Incorporation start
 * reopens them.
 *
 * Pure: no database, no clock. The answer field each registration step keeps its number and date
 * in comes from `src/lib/registrations/registration-facts.ts`, never from a copy here.
 */

export const START_POINTS = ['incorporation', 'registrations', 'compliances'] as const;
export type StartPoint = (typeof START_POINTS)[number];

/** The engagement stage each start point sets ("Now at" on the record). */
export const START_POINT_STAGE: Record<StartPoint, Stage> = {
  incorporation: 'Pre-Incorporation',
  registrations: 'Post-Incorporation',
  compliances: 'Operational Readiness',
};

export const START_POINT_LABEL: Record<StartPoint, string> = {
  incorporation: 'Incorporation',
  registrations: 'Registrations',
  compliances: 'Compliances',
};

/** The start point a stage stands for. Unknown or missing stages read as Incorporation. */
export function startPointOfStage(stage: string | null | undefined): StartPoint {
  if (stage === 'Post-Incorporation') return 'registrations';
  if (stage === 'Operational Readiness') return 'compliances';
  return 'incorporation';
}

/** Registrations the create form and the onboarding page ask about, in the order they are shown. */
export const HELD_REGISTRATION_KINDS = ['gst', 'tan', 'pf', 'esi', 'pt', 'se', 'iec', 'stpi'] as const;
export type HeldRegistrationKind = (typeof HELD_REGISTRATION_KINDS)[number];

/**
 * The checklist step each held registration is recorded on. TAN has no registration step: SPICe+
 * allots it with the certificate, so it lives on `pre-12` (and its allotment date on the legacy
 * `reg-2`, where the compliance trigger extractor reads it).
 */
export const HELD_REGISTRATIONS: Record<HeldRegistrationKind, { label: string; stepId: string }> = {
  gst: { label: 'GST', stepId: 'reg-4' },
  tan: { label: 'TAN', stepId: 'pre-12' },
  pf: { label: 'PF', stepId: 'reg-1' },
  esi: { label: 'ESI', stepId: 'reg-3' },
  pt: { label: 'PT', stepId: 'reg-7' },
  se: { label: 'Shops & Establishment', stepId: 'reg-9' },
  iec: { label: 'IEC', stepId: 'reg-8' },
  stpi: { label: 'STPI', stepId: 'reg-11' },
};

export interface HeldRegistration {
  kind: HeldRegistrationKind;
  /** The registration number as issued (GSTIN, PF code, IEC …). */
  number?: string | null;
  /** The date of registration, ISO `YYYY-MM-DD`. */
  date?: string | null;
}

export interface StartPointInput {
  startPoint: StartPoint;
  /** ISO date. Required for the later starts; ignored for Incorporation. */
  incorporationDate?: string | null;
  companyName?: string | null;
  cin?: string | null;
  pan?: string | null;
  /** The TAN, when it is not given as a held registration. */
  tan?: string | null;
  registrations?: readonly HeldRegistration[] | null;
  /** From MCA for a company that exists: answers for the capital step (pre-1), e.g. authorisedShareCapital. */
  capital?: Readonly<Record<string, string>> | null;
  /** From MCA for a company that exists: answers for the registered office step (pre-14). */
  registeredOffice?: Readonly<Record<string, string>> | null;
}

/** Notes this module writes. A step carrying one of them was closed here, not by a person. */
export const DONE_BEFORE_ONBOARDING = 'Done before onboarding';
export const NOT_HELD_AT_ONBOARDING = 'Not held at onboarding';
export const HELD_AT_ONBOARDING = 'Held at onboarding';
const OUR_NOTES = [DONE_BEFORE_ONBOARDING, NOT_HELD_AT_ONBOARDING, HELD_AT_ONBOARDING];

const CERTIFICATE_STEP_ID = 'pre-12';
const CAPITAL_STEP_ID = 'pre-1';
const REGISTERED_OFFICE_STEP_ID = 'pre-14';
/** Legacy PAN and TAN step: not on the registration phase, but its allotment date dates TDS. */
const PAN_TAN_STEP_ID = 'reg-2';

export type ChecklistState = Record<string, ChecklistItemStateSlice>;
type Slice = ChecklistItemStateSlice | undefined;

function ours(slice: Slice): boolean {
  const note = slice?.notes?.trim();
  return Boolean(note && OUR_NOTES.some((n) => note.startsWith(n)));
}

function hasAnswers(slice: Slice): boolean {
  return Object.values(slice?.responses ?? {}).some((v) => typeof v === 'string' && v.trim().length > 0);
}

/** A person moved, submitted, reviewed or asked about the step. */
function touchedByPerson(slice: Slice): boolean {
  if (!slice) return false;
  return Boolean(
    slice.clientSubmittedAt ||
      slice.deliveredToClientAt ||
      slice.reviewStatus ||
      (slice.approval && slice.approval.state !== 'none') ||
      slice.clientFillRequest ||
      slice.lastEditedAt ||
      slice.submittedByName ||
      slice.waitingOnLeadAt ||
      slice.brClientEdit,
  );
}

/** A status someone set: anything past not-started, or not-applicable with a reason of their own. */
function statusSetByPerson(slice: Slice): boolean {
  const status = slice?.status;
  if (!status || status === 'not-started') return false;
  if (status === 'not-applicable') return Boolean(slice?.notes?.trim());
  return true;
}

/** True when the step already has work on it that this module must leave alone. */
export function stepHasWork(slice: Slice): boolean {
  if (!slice || ours(slice)) return false;
  return statusSetByPerson(slice) || hasAnswers(slice) || touchedByPerson(slice);
}

/** Close a step as not-applicable with a note, unless it has work. */
function close(slice: Slice, note: string): Slice {
  if (stepHasWork(slice)) return slice;
  const { completedOn: _completedOn, ...rest } = slice ?? ({} as ChecklistItemStateSlice);
  return { ...rest, status: 'not-applicable', notes: note };
}

/**
 * Complete a step with facts. Answers alone do not block it: the facts only fill gaps, and every
 * value already typed is kept. A status or a review a person set does block it.
 */
function complete(slice: Slice, responses: Record<string, string>, note: string, completedOn: string | null): Slice {
  const mine = ours(slice);
  if (!mine && (statusSetByPerson(slice) || touchedByPerson(slice))) return slice;
  const kept = Object.fromEntries(Object.entries(slice?.responses ?? {}).filter(([, v]) => typeof v === 'string' && v.trim()));
  // Facts written here earlier may be corrected; answers a person typed always win.
  const merged = mine ? { ...kept, ...responses } : { ...responses, ...kept };
  const next: ChecklistItemStateSlice = { ...(slice ?? {}), status: 'completed', notes: note, responses: merged };
  if (completedOn) next.completedOn = completedOn;
  else delete next.completedOn;
  return next;
}

/** Reopen a step this module closed; a step a person closed stays as it is. */
function reopen(slice: Slice): Slice {
  if (!slice || !ours(slice)) return slice;
  const { notes: _notes, completedOn: _completedOn, ...rest } = slice;
  return { ...rest, status: 'not-started' };
}

const clean = (v: string | null | undefined): string => v?.trim() ?? '';

/**
 * The answer fields a registration step keeps its number and its registration date in.
 * `registration-facts.ts` owns that map and keeps it private; `buildRegistrationFacts` is its
 * public reader. Asking the reader once, with every known answer field filled with its own name,
 * shows which field the step's number and date come from. Steps it has no field for (Shops &
 * Establishment, STPI) answer with nothing, and their facts go in the step's note.
 */
const fieldCache = new Map<string, { number?: string; date?: string }>();
export function registrationAnswerFields(stepId: string): { number?: string; date?: string } {
  const cached = fieldCache.get(stepId);
  if (cached) return cached;
  const responses = Object.fromEntries(REGISTRATION_ANSWER_FIELDS.map((f) => [f, f]));
  const { facts } = buildRegistrationFacts({
    state: { [stepId]: { status: 'not-started', responses } },
    stored: {},
    documents: [],
  });
  const fact = facts[stepId];
  const known = new Set(REGISTRATION_ANSWER_FIELDS);
  const out = {
    number: fact?.number && known.has(fact.number) ? fact.number : undefined,
    date: fact?.registeredOn && known.has(fact.registeredOn) ? fact.registeredOn : undefined,
  };
  fieldCache.set(stepId, out);
  return out;
}

function heldNote(reg: HeldRegistration): string {
  const parts = [clean(reg.number), clean(reg.date) ? `registered ${clean(reg.date)}` : ''].filter(Boolean);
  return parts.length ? `${HELD_AT_ONBOARDING}: ${parts.join(', ')}.` : `${HELD_AT_ONBOARDING}.`;
}

/** The last entry per kind wins, and a kind with neither a number nor a date still counts as held. */
function heldByKind(list: readonly HeldRegistration[] | null | undefined): Map<HeldRegistrationKind, HeldRegistration> {
  const out = new Map<HeldRegistrationKind, HeldRegistration>();
  for (const reg of list ?? []) {
    if (HELD_REGISTRATION_KINDS.includes(reg.kind)) out.set(reg.kind, reg);
  }
  return out;
}

const ids = (phases: Array<{ items: Array<{ id: string }> }>) => phases.flatMap((p) => p.items.map((i) => i.id));

/**
 * The checklist state after applying a start point to `existing`. Returns a new object; the
 * input is not changed. Steps with work are returned exactly as they were.
 */
export function startPointChecklistState(
  input: StartPointInput,
  existing: Record<string, ChecklistItemStateSlice | undefined> | null | undefined,
): ChecklistState {
  const next: Record<string, Slice> = { ...(existing ?? {}) };
  const set = (id: string, slice: Slice) => {
    if (slice) next[id] = slice;
  };
  const preIds = ids(getPreIncPhases());
  const postIds = ids(getPostIncPhases());
  const regIds = ids(getRegistrationPhases());

  if (input.startPoint === 'incorporation') {
    for (const id of [...preIds, ...postIds, ...regIds, PAN_TAN_STEP_ID]) set(id, reopen(next[id]));
    return next as ChecklistState;
  }

  const held = heldByKind(input.registrations);
  const incorporatedOn = clean(input.incorporationDate) || null;

  // Steps done before onboarding close, except those MCA gave answers for (capital, registered
  // office): they complete with the answers, so the documents and Ask read them later.
  const known: Record<string, Readonly<Record<string, string>> | null | undefined> = {
    [CAPITAL_STEP_ID]: input.capital,
    [REGISTERED_OFFICE_STEP_ID]: input.registeredOffice,
  };
  for (const id of [...preIds, ...postIds]) {
    if (id === CERTIFICATE_STEP_ID) continue;
    const facts = Object.fromEntries(Object.entries(known[id] ?? {}).map(([k, v]) => [k, clean(v)]).filter(([, v]) => v));
    set(
      id,
      Object.keys(facts).length > 0
        ? complete(next[id], facts, DONE_BEFORE_ONBOARDING, null)
        : close(next[id], DONE_BEFORE_ONBOARDING),
    );
  }

  // pre-12 keeps the company's identity numbers and the date of incorporation.
  const tan = clean(held.get('tan')?.number) || clean(input.tan);
  const certificate = Object.fromEntries(
    Object.entries({
      incorporatedCompanyName: clean(input.companyName),
      dateOfIncorporation: incorporatedOn ?? '',
      cin: clean(input.cin),
      pan: clean(input.pan),
      tan,
    }).filter(([, v]) => v),
  );
  set(CERTIFICATE_STEP_ID, complete(next[CERTIFICATE_STEP_ID], certificate, DONE_BEFORE_ONBOARDING, incorporatedOn));

  // A TAN allotment date dates the TDS returns; the trigger extractor reads it from reg-2.
  const tanReg = held.get('tan');
  if (tanReg && clean(tanReg.date)) {
    const panTan = Object.fromEntries(
      Object.entries({ tanNumber: tan, panNumber: clean(input.pan), panTanAllotmentDate: clean(tanReg.date) }).filter(([, v]) => v),
    );
    set(PAN_TAN_STEP_ID, complete(next[PAN_TAN_STEP_ID], panTan, heldNote(tanReg), clean(tanReg.date)));
  }

  const heldSteps = new Map<string, HeldRegistration>();
  for (const [kind, reg] of held) {
    if (kind !== 'tan') heldSteps.set(HELD_REGISTRATIONS[kind].stepId, reg);
  }

  for (const id of regIds) {
    const reg = heldSteps.get(id);
    if (reg) {
      const fields = registrationAnswerFields(id);
      const responses: Record<string, string> = {};
      if (fields.number && clean(reg.number)) responses[fields.number] = clean(reg.number);
      if (fields.date && clean(reg.date)) responses[fields.date] = clean(reg.date);
      set(id, complete(next[id], responses, heldNote(reg), clean(reg.date) || null));
    } else if (input.startPoint === 'compliances') {
      set(id, close(next[id], NOT_HELD_AT_ONBOARDING));
    } else {
      // Registrations start: SBC does the registrations, so a step closed here earlier reopens.
      set(id, reopen(next[id]));
    }
  }
  return next as ChecklistState;
}

/** The number and date a "Held at onboarding" note carries, for steps with no answer field. */
function heldNoteFacts(notes: string | undefined): { number: string | null; date: string | null } {
  const body = notes?.trim().match(/^Held at onboarding(?::\s*(.*))?\.$/)?.[1]?.trim() ?? '';
  const date = body.match(/(?:^|,\s*)registered (\d{4}-\d{2}-\d{2})$/)?.[1] ?? null;
  const number = body.replace(/(?:^|,\s*)registered \d{4}-\d{2}-\d{2}$/, '').trim() || null;
  return { number, date };
}

/**
 * The registrations a checklist records as held, read back for the onboarding page: every
 * completed registration step with its number and date, and the TAN from the certificate step.
 */
export function heldRegistrationsOf(state: Record<string, ChecklistItemStateSlice | undefined> | null | undefined): HeldRegistration[] {
  const s = state ?? {};
  const { facts } = buildRegistrationFacts({ state: s, stored: {}, documents: [] });
  const out: HeldRegistration[] = [];
  for (const kind of HELD_REGISTRATION_KINDS) {
    if (kind === 'tan') {
      const number = clean(s[CERTIFICATE_STEP_ID]?.responses?.tan) || clean(s[PAN_TAN_STEP_ID]?.responses?.tanNumber);
      if (number) out.push({ kind, number, date: clean(s[PAN_TAN_STEP_ID]?.responses?.panTanAllotmentDate) || null });
      continue;
    }
    const stepId = HELD_REGISTRATIONS[kind].stepId;
    const slice = s[stepId];
    if (slice?.status !== 'completed') continue;
    const fromNote = heldNoteFacts(slice.notes);
    out.push({ kind, number: facts[stepId]?.number ?? fromNote.number, date: facts[stepId]?.registeredOn ?? fromNote.date });
  }
  return out;
}

/** The first day of the month of an ISO date (`2026-04-17` → `2026-04-01`). */
export function monthStartOf(isoDate: string): string {
  return `${isoDate.slice(0, 7)}-01`;
}

/**
 * The default "track compliances from" date: 1 April of the Indian financial year that holds
 * `todayIst` (an ISO date in India time). January to March belong to the year that began the
 * April before.
 */
export function defaultTrackFrom(todayIst: string): string {
  const year = Number(todayIst.slice(0, 4));
  const month = Number(todayIst.slice(5, 7));
  return `${month >= 4 ? year : year - 1}-04-01`;
}
