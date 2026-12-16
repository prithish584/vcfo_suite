import { getPostIncPhases, getRegistrationPhases } from '@/data/checklist';
import { coerceOwnershipType } from '@/data/engagements';
import { QUESTIONNAIRE_SECTIONS } from '@/data/compliance-questionnaire';
import { registrationRule } from '@/data/registration-rules';
import { COMPLIANCE_OBLIGATIONS } from '@/lib/compliance/obligations-seed';

/**
 * CLIENT SCOPE (14 Dec 2026) — what applies to one client: its registrations, its compliances and
 * the services the firm does for it. The Scope tab of the client record edits it; every list reads it.
 *
 * Stored in `engagement_obligations` (`kind`): an `exclude` row switches an item off for the client.
 *  - `compliance`: the compliance profile (`src/lib/compliance/obligation-profile.ts`); the calendar
 *    generator skips the obligation, or only its periods due from `params.from`.
 *  - `registration`: one registration step (`reg-15` is MSME); it leaves the Registrations lists, their
 *    counts and the client portal. Its real status stays as it was, so turning it back on loses nothing.
 *  - `service`: a service of the firm (MIS, Budget, ...); its page leaves out the client.
 *  - `step`: one post-incorporation step (`post-1` … `post-12`, 16 Dec 2026, owner: "if I select
 *    that, then only it should appear"). Like a registration it reads as "not needed" in every count
 *    and gate, and it leaves the step lists of staff and client. Answers already saved are kept.
 * No row means on, as before the Scope tab.
 *
 * Pure: safe in the browser and on the server.
 */

export type ScopeSuggestion = 'on' | 'off' | 'check';

/** What the questionnaire suggests for a registration step, and why. */
export interface RegistrationSuggestion {
  suggest: ScopeSuggestion;
  reason: string;
}

/** The services the firm may do for a client. Keys carry `svc-` so they never meet an obligation id. */
export const SCOPE_SERVICES = [
  { id: 'svc-mis', name: 'MIS reports', area: 'Monthly management reports and the MIS page' },
  { id: 'svc-budget', name: 'Budget', area: 'Budget against actuals' },
  { id: 'svc-board-meetings', name: 'Board meetings', area: 'Board meetings, minutes and their reminders' },
  { id: 'svc-labour-registers', name: 'Labour registers', area: 'Monthly labour registers from payroll' },
  { id: 'svc-receivables', name: 'Receivables', area: 'Receivables follow-up' },
] as const;

export type ScopeServiceId = (typeof SCOPE_SERVICES)[number]['id'];

const SERVICE_IDS = new Set<string>(SCOPE_SERVICES.map((s) => s.id));

export function isScopeService(id: string): id is ScopeServiceId {
  return SERVICE_IDS.has(id);
}

/** The registration steps a client may turn off: the 23 of the Registrations page. */
export function scopeRegistrationSteps(): Array<{ id: string; title: string }> {
  return getRegistrationPhases()
    .flatMap((p) => p.items)
    .map((i) => ({ id: i.id, title: i.title }));
}

const REGISTRATION_IDS = new Set(scopeRegistrationSteps().map((s) => s.id));

export function isScopeRegistration(id: string): boolean {
  return REGISTRATION_IDS.has(id);
}

/** The post-incorporation steps a client may turn off, in the order of the phase (step 1 to 12). */
export function scopePostSteps(): Array<{ id: string; title: string; step: number; forms: string[] }> {
  return getPostIncPhases()
    .flatMap((p) => p.items)
    .map((i, index) => ({ id: i.id, title: i.title, step: index + 1, forms: i.forms }));
}

const POST_STEP_IDS = new Set(scopePostSteps().map((s) => s.id));

export function isScopePostStep(id: string): boolean {
  return POST_STEP_IDS.has(id);
}

/** The facts of a client that decide a post-incorporation suggestion. */
export interface PostStepFacts {
  ownershipType?: string | null;
  companyType?: string | null;
}

/**
 * What the client's set-up suggests for a post-incorporation step. Only two steps depend on it:
 * FC-GPR (post-7) is an RBI filing for foreign investment, and a nominee shareholder (post-8) holds
 * a share for a parent company. Every other step has no suggestion (null): all are on by default.
 */
export function postStepSuggestion(stepId: string, facts: PostStepFacts): RegistrationSuggestion | null {
  const ownership = coerceOwnershipType(facts.ownershipType);
  if (stepId === 'post-7') {
    if (ownership === 'independent') return { suggest: 'off', reason: 'Standalone company: no foreign parent investing.' };
    if (facts.companyType === 'domestic') return { suggest: 'off', reason: 'Indian subsidiary: FC-GPR is for foreign investment.' };
    if (facts.companyType === 'foreign') return { suggest: 'on', reason: 'Foreign subsidiary: FC-GPR within 30 days of allotment.' };
    return { suggest: 'check', reason: 'Company type not set.' };
  }
  if (stepId === 'post-8') {
    if (ownership === 'independent') return { suggest: 'off', reason: 'Standalone company: no parent needs a nominee.' };
    return { suggest: 'on', reason: 'Subsidiary: the parent usually holds one share through a nominee.' };
  }
  return null;
}

/** Steps that read another step's answers: a warning in the popup when that step is turned off. */
const POST_STEP_READERS: Record<string, string> = {
  'post-4': 'Share certificates (SH-1) and FC-GPR read the money received on this step.',
  'post-5': 'Share Transfer (SH-4) reads the certificate numbers from this step.',
};

/** The warning for turning a post-incorporation step off, when other steps read it. */
export function postStepOffWarning(stepId: string): string | null {
  return POST_STEP_READERS[stepId] ?? null;
}

const QUESTION_LABEL = new Map(QUESTIONNAIRE_SECTIONS.flatMap((s) => s.questions.map((q) => [q.id, q.label] as const)));

/**
 * The questionnaire's suggestion for a registration: on when any of its questions is answered Yes,
 * off when every one is answered No, check when one is unanswered or the step has no question.
 */
export function registrationSuggestion(stepId: string, answers: Record<string, unknown> | null | undefined): RegistrationSuggestion {
  const rule = registrationRule(stepId);
  const questions = rule?.questions ?? [];
  if (!questions.length) return { suggest: 'check', reason: 'No question decides this one. Your call.' };
  const given = questions.map((q) => ({ q, v: answers?.[q] }));
  const yes = given.find((g) => g.v === true);
  if (yes) return { suggest: 'on', reason: `Questionnaire: Yes to "${QUESTION_LABEL.get(yes.q) ?? yes.q}"` };
  if (given.every((g) => g.v === false)) {
    return { suggest: 'off', reason: `Questionnaire: No to "${QUESTION_LABEL.get(questions[0]) ?? questions[0]}"` };
  }
  return { suggest: 'check', reason: 'Questionnaire not answered yet.' };
}

/**
 * Filings that can still be due when their registration is off. MSME-1 is about money owed to MSME
 * vendors, not about the client's own Udyam registration, so the popup leaves it on by default.
 */
const STILL_DUE_WITHOUT_REGISTRATION: Record<string, string> = {
  'mca-msme-1-apr': 'Still due if the client owes MSME vendors for more than 45 days.',
  'mca-msme-1-oct': 'Still due if the client owes MSME vendors for more than 45 days.',
};

export interface LinkedFiling {
  obligationId: string;
  name: string;
  /** Ticked in the popup: the filing stops with the registration. */
  stopByDefault: boolean;
  /** Why it may still be due, for the ones left on by default. */
  caution: string | null;
}

const OBLIGATION_NAME = new Map(COMPLIANCE_OBLIGATIONS.map((o) => [o.id, o.particular] as const));

/** The filings a registration starts, as the popup lists them when it is turned off. */
export function linkedFilings(stepId: string): LinkedFiling[] {
  const starts = registrationRule(stepId)?.starts ?? [];
  return starts
    .filter((id) => OBLIGATION_NAME.has(id))
    .map((id) => ({
      obligationId: id,
      name: OBLIGATION_NAME.get(id)!,
      stopByDefault: !(id in STILL_DUE_WITHOUT_REGISTRATION),
      caution: STILL_DUE_WITHOUT_REGISTRATION[id] ?? null,
    }));
}

/** The items switched off for one client, as the lists read them (on `Engagement.scopeOff`). */
export interface ScopeOff {
  registrations: string[];
  services: string[];
  /** Post-incorporation steps switched off. Missing on older copies: read with `stepsOff`. */
  steps?: string[];
}

/** The post-incorporation steps switched off for the client. */
export function stepsOff(scopeOff: ScopeOff | null | undefined): string[] {
  return scopeOff?.steps ?? [];
}

/** Whether a post-incorporation step is switched off for the client. */
export function postStepOff(scopeOff: ScopeOff | null | undefined, stepId: string): boolean {
  return stepsOff(scopeOff).includes(stepId);
}

/**
 * Every checklist step switched off for the client (registrations and post-incorporation steps):
 * what the "not needed" overlay and the step lists leave out.
 */
export function scopeOffStepIds(scopeOff: ScopeOff | null | undefined): string[] {
  if (!scopeOff) return [];
  const steps = stepsOff(scopeOff);
  return steps.length ? [...scopeOff.registrations, ...steps] : scopeOff.registrations;
}

/** The same ids as a set, or null when nothing is off (so callers can skip the filter). */
export function scopeHiddenSteps(scopeOff: ScopeOff | null | undefined): Set<string> | null {
  const ids = scopeOffStepIds(scopeOff);
  return ids.length ? new Set(ids) : null;
}

/** The items a client still has: those switched off on the Scope tab are left out. */
export function withoutScopedOff<T extends { id: string }>(items: readonly T[], hidden: ReadonlySet<string> | null | undefined): T[] {
  return hidden?.size ? items.filter((i) => !hidden.has(i.id)) : [...items];
}

/** Whether a registration step is switched off for the client. */
export function registrationOff(scopeOff: ScopeOff | null | undefined, stepId: string): boolean {
  return Boolean(scopeOff?.registrations.includes(stepId));
}

/** Whether a service is switched off for the client. */
export function serviceOff(scopeOff: ScopeOff | null | undefined, serviceId: ScopeServiceId): boolean {
  return Boolean(scopeOff?.services.includes(serviceId));
}

/** The first day of the month of a date, as YYYY-MM-DD: the default "off from" date. */
export function monthStart(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}-01`;
}

/**
 * A checklist state in which every step switched off for the client (registrations and
 * post-incorporation steps, `scopeOffStepIds`) reads as "not needed".
 * The counts and dashboards already leave "not needed" steps out, so this one overlay makes them
 * follow the Scope tab. It returns the same object when nothing is off. The stored state is not
 * changed: turning the item back on shows its real status again.
 */
export function withScopeOff<S extends { status?: unknown }>(
  state: Record<string, S>,
  offRegistrations: readonly string[] | null | undefined,
): Record<string, S> {
  if (!offRegistrations?.length) return state;
  const out: Record<string, S> = { ...state };
  for (const id of offRegistrations) out[id] = { ...(state[id] ?? {}), status: 'not-applicable' } as S;
  return out;
}
