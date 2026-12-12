import type { ServiceLineId } from '@/lib/compliance/service-line-ids';

/**
 * PORTAL NEEDS — what a government portal asks for to file one compliance or apply for one
 * registration, and whether VCFO Suite already holds it (CEO request, Dec 2026: "show what is
 * necessary for performing the task on the portal; what is there is fetched, what is missing is
 * said, and the user fills it").
 *
 * Each need is a value (PAN, GSTIN, DIN), a document (sales register, audited accounts) or a
 * portal step that only a person can do (sign in, OTP, DSC or EVC, payment, final submit). A value
 * is looked up in a fixed order of places in the client's record; a document is matched against
 * the documents asked for on this filing or registration. Nothing is stored here.
 *
 * Pure and client-safe: the card on the record pages and the tests share it.
 */

export type PortalNeedKind = 'value' | 'document' | 'portal';
export type PortalNeedState = 'have' | 'review' | 'missing' | 'portal';

/** Where a value can come from in the client's record, tried in order. */
export type ValueSource =
  | { from: 'subject'; field: string }
  | { from: 'checklist'; step: string; field: string }
  | { from: 'registration'; step: string }
  | { from: 'directors'; part: 'din' | 'dsc' };

export interface PortalNeedSpec {
  key: string;
  label: string;
  kind: PortalNeedKind;
  /** Optional needs never count as missing in the summary. Defaults to true. */
  required?: boolean;
  /** Values: where to look, in order. */
  sources?: readonly ValueSource[];
  /** Documents: matches the label of a document asked for on this filing or registration. */
  docMatch?: RegExp;
  /** One plain line for a portal step, or where to get a missing document. */
  note?: string;
  /** A private number (PAN, TAN): the card shows only its ends, as the client home does. */
  mask?: boolean;
}

export interface PortalNeed {
  key: string;
  label: string;
  kind: PortalNeedKind;
  required: boolean;
  state: PortalNeedState;
  /** The value or file name VCFO Suite holds. */
  value?: string;
  /** Where the value came from, in words. */
  from?: string;
  /** Where to fill or get it when it is missing, or what the person does on the portal. */
  todo?: string;
}

/** What the record page can read for one client and one subject. */
export interface PortalNeedSources {
  /**
   * This filing's or registration's own fields (client and SBC sides), by key: the value, an empty
   * string or null when the field is on the page but blank, and undefined when the page has no such field.
   */
  subjectValue: (field: string) => string | null | undefined;
  /** A checklist answer of the client, by step and field. */
  checklistValue: (step: string, field: string) => string | null;
  /** The number of a registration the client holds (`reg-4` → GSTIN). */
  registrationNumber: (step: string) => string | null;
  /** Documents asked for on this filing or registration, with their state. */
  docs: ReadonlyArray<{ label: string; status: 'Asked' | 'To review' | 'Accepted' | 'Sent back'; fileName?: string | null }>;
  /** The client's directors as the record has them. */
  directors: ReadonlyArray<{ name: string; din: string; hasDsc: boolean; dscExpiry: string }>;
  /** Step titles for the "came from" and "fill it in" lines. */
  stepTitle: (step: string) => string | null;
}

/* ------------------------------------------------------------- identity values */

const subject = (field: string): ValueSource => ({ from: 'subject', field });
const step = (s: string, field: string): ValueSource => ({ from: 'checklist', step: s, field });
const reg = (s: string): ValueSource => ({ from: 'registration', step: s });

/**
 * The client's identity values and where each is kept. The checklist and registration places
 * follow the Ask field catalog (`company.pan`, `company.gstin` …); `portal-needs.test.ts` checks
 * that they still agree.
 */
export const IDENTITY = {
  pan: { key: 'pan', label: 'Company PAN', kind: 'value', mask: true, sources: [subject('pan'), step('pre-12', 'pan')] },
  tan: { key: 'tan', label: 'TAN', kind: 'value', mask: true, sources: [subject('tan'), step('pre-12', 'tan')] },
  cin: { key: 'cin', label: 'CIN', kind: 'value', sources: [subject('cin'), step('pre-12', 'cin')] },
  gstin: { key: 'gstin', label: 'GSTIN', kind: 'value', sources: [subject('gstin'), step('reg-4', 'gstinNumber'), reg('reg-4')] },
  pfCode: { key: 'pf-code', label: 'PF establishment code', kind: 'value', sources: [subject('pf-code'), step('pre-12', 'pfCode'), reg('reg-1')] },
  esiCode: { key: 'esi-code', label: 'ESI employer code', kind: 'value', sources: [subject('esi-code'), step('pre-12', 'esiCode'), reg('reg-3')] },
  incorporated: { key: 'incorporated', label: 'Date of incorporation', kind: 'value', sources: [step('pre-12', 'dateOfIncorporation')] },
  office: { key: 'office', label: 'Registered office address', kind: 'value', sources: [step('pre-14', 'registeredOfficeCompleteAddress')] },
  llpin: { key: 'llpin', label: 'LLPIN', kind: 'value', sources: [subject('llpin')] },
  din: { key: 'din', label: "Signing director's DIN", kind: 'value', sources: [subject('din'), { from: 'directors', part: 'din' }] },
  dsc: { key: 'dsc', label: "Signing director's DSC", kind: 'value', sources: [{ from: 'directors', part: 'dsc' }] },
} as const satisfies Record<string, PortalNeedSpec>;

const doc = (key: string, label: string, docMatch: RegExp, note?: string, required = true): PortalNeedSpec => ({ key, label, kind: 'document', docMatch, note, required });
const portal = (key: string, label: string, note: string): PortalNeedSpec => ({ key, label, kind: 'portal', note });

/* --------------------------------------------------------------- portal steps */

const SIGN_IN = (site: string) => portal('sign-in', `${site} sign-in`, 'You sign in on the portal; VCFO Suite never stores the password.');
const OTP = portal('otp', 'OTP', 'The portal sends a one-time code to the registered mobile or email; a person types it.');
const DSC_OR_EVC = portal('sign', 'DSC or EVC to file', 'A person signs with the DSC or the EVC code on the portal.');
const DSC = portal('sign', 'DSC to sign the form', 'The director signs with their DSC on the portal.');
const PAY = portal('pay', 'Tax payment', 'A person pays the challan through net banking; the agent never pays.');
const SUBMIT = portal('submit', 'Final submit', 'A person checks the preview and presses Submit; the agent stops before it.');

/* --------------------------------------------------------------- by service line */

const LINE_NEEDS: Record<ServiceLineId, readonly PortalNeedSpec[]> = {
  gst: [IDENTITY.gstin, SIGN_IN('GST portal'), OTP, DSC_OR_EVC, SUBMIT],
  'corporate-tax': [
    IDENTITY.pan,
    doc('financials', 'Audited financial statements', /financ|balance sheet|audited|accounts/i),
    SIGN_IN('Income-tax e-filing'),
    DSC_OR_EVC,
    SUBMIT,
  ],
  tds: [
    IDENTITY.tan,
    IDENTITY.pan,
    doc('deductions', 'Deductee-wise payments and TDS deducted', /deduct|tds|payment|salary|vendor/i),
    doc('challans', 'Challans paid (BSR code, date, serial number)', /challan|bsr/i),
    SIGN_IN('TRACES / e-filing'),
    DSC_OR_EVC,
    SUBMIT,
  ],
  roc: [
    IDENTITY.cin,
    IDENTITY.din,
    IDENTITY.dsc,
    SIGN_IN('MCA V3'),
    DSC,
    SUBMIT,
  ],
  payroll: [SIGN_IN('EPFO / ESIC employer'), OTP, SUBMIT],
  fema: [
    IDENTITY.cin,
    IDENTITY.pan,
    doc('financials', 'Audited financial statements', /financ|balance sheet|audited|accounts/i),
    doc('foreign', 'Foreign investment and lending details', /foreign|fdi|odi|ecb|investment/i),
    SIGN_IN('RBI FLAIR / FIRMS'),
    SUBMIT,
  ],
};

/** Extra needs for one compliance, by obligation id, placed after the line's identity values. */
const OBLIGATION_NEEDS: Record<string, readonly PortalNeedSpec[]> = {
  'gst-gstr-1': [
    doc('sales', 'Sales register or invoice list for the period', /sales|invoice|outward/i),
    doc('credit-notes', 'Credit and debit notes', /credit|debit note/i, undefined, false),
  ],
  'gst-gstr-3b': [
    doc('sales', 'Sales summary for the period', /sales|outward/i),
    doc('purchases', 'Purchase register and GSTR-2B match', /purchase|2b|itc|inward/i),
  ],
  'gst-gstr-9': [
    doc('financials', 'Audited financial statements', /financ|balance sheet|audited|accounts/i),
    doc('returns', 'GSTR-1 and GSTR-3B for the year', /gstr|return/i),
  ],
  'gst-gstr-9c': [
    doc('financials', 'Audited financial statements', /financ|balance sheet|audited|accounts/i),
    doc('reconciliation', 'Books to GSTR-9 reconciliation', /reconcil/i),
  ],
  'it-tds-payment': [doc('deductions', 'Section-wise TDS for the month', /tds|deduct|section/i), PAY],
  'it-advance-tax-q1': [doc('computation', 'Advance tax computation', /computation|estimate|advance/i), PAY],
  'it-advance-tax-q2': [doc('computation', 'Advance tax computation', /computation|estimate|advance/i), PAY],
  'it-advance-tax-q3': [doc('computation', 'Advance tax computation', /computation|estimate|advance/i), PAY],
  'it-advance-tax-q4': [doc('computation', 'Advance tax computation', /computation|estimate|advance/i), PAY],
  'it-itr': [doc('tax-audit', 'Tax audit report (Form 3CD), where it applies', /3cd|tax audit/i, undefined, false), doc('computation', 'Tax computation', /computation/i)],
  'it-tax-audit': [doc('ledgers', 'Ledgers and schedules for the auditor', /ledger|schedule|trial balance/i)],
  'mca-aoc-4': [
    doc('financials', 'Signed financial statements', /financ|balance sheet|audited|accounts/i),
    doc('board-report', "Board's report", /board.?s? report|directors.? report/i),
    doc('audit-report', "Auditor's report", /auditor/i),
  ],
  'mca-mgt-7': [
    doc('shareholders', 'List of shareholders and transfers', /share ?holder|member|transfer/i),
    doc('agm', 'AGM date and meetings held', /agm|meeting|minutes/i),
  ],
  'mca-dir3-kyc': [
    doc('director-kyc', "Director's PAN, Aadhaar and address proof", /kyc|aadhaar|pan|address/i),
    OTP,
  ],
  'mca-dpt-3': [doc('loans', 'Loans and deposits outstanding', /loan|deposit|borrow/i), doc('auditor-cert', "Auditor's certificate", /auditor|certificate/i)],
  'mca-msme-1-apr': [doc('msme-dues', 'MSME suppliers unpaid beyond 45 days', /msme|supplier|vendor|payable/i)],
  'mca-msme-1-oct': [doc('msme-dues', 'MSME suppliers unpaid beyond 45 days', /msme|supplier|vendor|payable/i)],
  'labour-pf-payment': [IDENTITY.pfCode, doc('ecr', 'Salary register or ECR file for the month', /salary|payroll|ecr|wage/i), PAY],
  'labour-esi-return': [IDENTITY.esiCode, doc('wages', 'Wages for insured employees', /salary|payroll|wage|esi/i)],
  'labour-esi-payment': [IDENTITY.esiCode, doc('wages', 'Wages for insured employees', /salary|payroll|wage|esi/i), PAY],
  'pt-monthly': [doc('wages', 'Salary register for the month', /salary|payroll|wage/i), PAY],
  'fema-fla': [],
};

/** Needs for one compliance: the service line's set, the obligation's own, de-duplicated by key. */
export function obligationNeedSpecs(obligationId: string, line: ServiceLineId): PortalNeedSpec[] {
  // An LLP files with its LLPIN, not a CIN.
  const base = obligationId.startsWith('llp-') ? LINE_NEEDS[line].map((n) => (n.key === 'cin' ? IDENTITY.llpin : n)) : LINE_NEEDS[line];
  const own = OBLIGATION_NEEDS[obligationId] ?? [];
  const values = base.filter((n) => n.kind === 'value');
  const rest = base.filter((n) => n.kind !== 'value');
  return dedupe([...values, ...own.filter((n) => n.kind !== 'portal'), ...rest.filter((n) => n.kind !== 'portal'), ...rest.filter((n) => n.kind === 'portal'), ...own.filter((n) => n.kind === 'portal')]);
}

/* --------------------------------------------------------------- registrations */

const REG_PORTAL: Record<string, string> = {
  'reg-1': 'EPFO employer',
  'reg-3': 'ESIC employer',
  'reg-4': 'GST portal',
  'reg-5': 'GST portal',
  'reg-7': 'Professional tax',
  'reg-8': 'DGFT',
  'reg-15': 'Udyam',
  'reg-16': 'ICEGATE',
  'reg-20': 'RBI FIRMS',
  'reg-23': 'RBI FLAIR',
};

/** Values every registration form asks for: the company's identity. */
const REG_VALUES: readonly PortalNeedSpec[] = [IDENTITY.cin, IDENTITY.pan, IDENTITY.incorporated, IDENTITY.office];

/**
 * Needs for one registration: the company's identity, each paper the checklist step lists as
 * information required (`infoRequired`), then the portal steps. A paper matches a document asked
 * for on this registration by its first words.
 */
export function registrationNeedSpecs(stepId: string, infoRequired: readonly string[]): PortalNeedSpec[] {
  const papers = infoRequired.map((label, i) => doc(`paper-${i}`, label, paperMatcher(label)));
  const site = REG_PORTAL[stepId];
  return dedupe([
    ...REG_VALUES,
    ...papers,
    ...(site ? [SIGN_IN(site)] : []),
    OTP,
    portal('sign', 'DSC or Aadhaar e-sign', 'The authorised signatory signs with a DSC or Aadhaar OTP on the portal.'),
    SUBMIT,
  ]);
}

function paperMatcher(label: string): RegExp {
  const words = label
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !['self', 'attested', 'copy', 'the', 'and', 'of', 'for', 'with'].includes(w))
    .slice(0, 2);
  if (words.length === 0) return /$^/;
  return new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*'), 'i');
}

function dedupe(specs: PortalNeedSpec[]): PortalNeedSpec[] {
  const seen = new Set<string>();
  return specs.filter((s) => (seen.has(s.key) ? false : (seen.add(s.key), true)));
}

/* --------------------------------------------------------------- resolving */

const clean = (v: string | null | undefined): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

function readSource(src: ValueSource, s: PortalNeedSources): { value: string; from: string } | null {
  switch (src.from) {
    case 'subject': {
      const v = clean(s.subjectValue(src.field));
      return v ? { value: v, from: 'The fields on this page' } : null;
    }
    case 'checklist': {
      const v = clean(s.checklistValue(src.step, src.field));
      return v ? { value: v, from: s.stepTitle(src.step) ?? 'Client checklist' } : null;
    }
    case 'registration': {
      const v = clean(s.registrationNumber(src.step));
      return v ? { value: v, from: s.stepTitle(src.step) ?? 'Registrations' } : null;
    }
    case 'directors': {
      if (src.part === 'din') {
        const withDin = s.directors.filter((d) => clean(d.din));
        if (withDin.length === 0) return null;
        const first = withDin[0]!;
        const more = withDin.length > 1 ? ` (+${withDin.length - 1} more)` : '';
        return { value: `${first.din}${first.name ? ` · ${first.name}` : ''}${more}`, from: s.stepTitle('pre-15') ?? 'Directors' };
      }
      const withDsc = s.directors.filter((d) => d.hasDsc);
      if (withDsc.length === 0) return null;
      const first = withDsc[0]!;
      const expiry = clean(first.dscExpiry);
      return { value: `${first.name || 'A director'} holds a DSC${expiry ? `, valid to ${expiry}` : ''}`, from: s.stepTitle('pre-15') ?? 'Directors' };
    }
  }
}

/** Where a missing value is filled: this page when the filing has the field, else the first checklist step. */
function fillAt(spec: PortalNeedSpec, s: PortalNeedSources): string {
  const sources = spec.sources ?? [];
  if (sources.some((src) => src.from === 'subject' && s.subjectValue(src.field) !== undefined)) {
    return 'Fill it in the fields on this page';
  }
  const stepSrc = sources.find((src): src is Extract<ValueSource, { from: 'checklist' }> => src.from === 'checklist');
  if (stepSrc) return `Fill it in ${s.stepTitle(stepSrc.step) ?? 'the client checklist'}`;
  if (sources.some((src) => src.from === 'directors')) return `Add it in ${s.stepTitle('pre-15') ?? 'the directors step'}`;
  const regSrc = sources.find((src): src is Extract<ValueSource, { from: 'registration' }> => src.from === 'registration');
  if (regSrc) return `Record it on ${s.stepTitle(regSrc.step) ?? 'the registration'}`;
  return 'Ask the client';
}

export function resolvePortalNeeds(specs: readonly PortalNeedSpec[], s: PortalNeedSources): PortalNeed[] {
  return specs.map((spec) => {
    const required = spec.required !== false;
    if (spec.kind === 'portal') return { key: spec.key, label: spec.label, kind: spec.kind, required, state: 'portal', todo: spec.note };
    if (spec.kind === 'document') {
      const match = spec.docMatch ? s.docs.find((d) => spec.docMatch!.test(d.label)) : undefined;
      if (match && match.status === 'Accepted') return { key: spec.key, label: spec.label, kind: spec.kind, required, state: 'have', value: match.fileName ?? match.label, from: 'Documents on this page' };
      if (match && match.status === 'To review') return { key: spec.key, label: spec.label, kind: spec.kind, required, state: 'review', value: match.fileName ?? match.label, todo: 'The client sent it; review and accept it on this page' };
      if (match) return { key: spec.key, label: spec.label, kind: spec.kind, required, state: 'missing', todo: match.status === 'Sent back' ? 'Sent back to the client; waiting for a new copy' : 'Asked from the client; not received yet' };
      return { key: spec.key, label: spec.label, kind: spec.kind, required, state: 'missing', todo: spec.note ?? 'Ask the client for it on this page' };
    }
    for (const src of spec.sources ?? []) {
      const hit = readSource(src, s);
      if (hit) return { key: spec.key, label: spec.label, kind: spec.kind, required, state: 'have', value: spec.mask ? maskNumber(hit.value) : hit.value, from: hit.from };
    }
    return { key: spec.key, label: spec.label, kind: spec.kind, required, state: 'missing', todo: fillAt(spec, s) };
  });
}

/** "AAB•••4Z": the first three and last two characters of a private number. */
export function maskNumber(v: string): string {
  return v.length > 6 ? `${v.slice(0, 3)}•••${v.slice(-2)}` : '•••';
}

export interface PortalNeedsSummary {
  have: number;
  missing: number;
  review: number;
  portal: number;
  /** Required values and documents still missing. */
  blocking: number;
  /** True when nothing required is missing: the portal work can start. */
  ready: boolean;
}

export function summarisePortalNeeds(needs: readonly PortalNeed[]): PortalNeedsSummary {
  const count = (st: PortalNeedState) => needs.filter((n) => n.state === st).length;
  const blocking = needs.filter((n) => n.required && (n.state === 'missing' || n.state === 'review')).length;
  return { have: count('have'), missing: count('missing'), review: count('review'), portal: count('portal'), blocking, ready: blocking === 0 };
}
