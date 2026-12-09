import type { AliasMatch, AliasRecord } from './types';

/**
 * TRACKER ALIASES — which obligation (or activity) a tracker row is, from its Act and Form text.
 *
 * Two layers answer, in this order:
 *   1. Firm aliases, saved from the mapping screen (`compliance_import_aliases`). Each is an exact
 *      pair of normalised keys; `*` stands for any text. They are tried as (act, form), then
 *      (section heading, *), then (*, form), then (act, *), so one answer can cover a whole family.
 *   2. The default rules below. They cover SBC's standard monthly tracker template as the pilot client uses it.
 *
 * A target is an obligation id from the catalogue (`src/lib/compliance/obligations-seed.ts`), a
 * planned id from plan M2 that the profile milestone adds, an activity id from the activity master
 * (`src/data/compliance-activities.ts`), or "ignore". Two family ids, `it-advance-tax` and
 * `mca-msme-1`, are narrowed to one quarter or half-year by resolve.ts, because the tracker writes
 * "Advance tax" and "MSME-1" without saying which one.
 */

/** Matches any act or any form in a firm alias. */
export const ANY_KEY = '*';

/** Family ids that resolve.ts narrows to one catalogue obligation by the row's period. */
export const ADVANCE_TAX_FAMILY = 'it-advance-tax';
export const MSME_FAMILY = 'mca-msme-1';
export const OBLIGATION_FAMILIES: readonly string[] = [ADVANCE_TAX_FAMILY, MSME_FAMILY];

/** Activity master ids the default rules use. */
export const ACTIVITY = {
  payroll: 'ACT-006',
  vendorPayments: 'ACT-008',
  poshMeeting: 'ACT-020',
  apr: 'ACT-022',
  lutRenewal: 'ACT-M05',
  shopsRenewal: 'ACT-M09',
  tradeLicence: 'ACT-M10',
} as const;

/**
 * The key an alias is stored under: lower case, "&" as "and", letters and digits only. So
 * "GSTR 3B", " GSTR-3B" and "gstr3b" are one key, and "S&E Renewal" is "sanderenewal".
 */
export function normaliseAliasKey(text: string | null | undefined): string {
  return (text ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]/g, '');
}

/** The (act, form) keys a mapping screen saves for a row. */
export function aliasKeysOf(act: string, form: string): { actKey: string; formKey: string } {
  return { actKey: normaliseAliasKey(act), formKey: normaliseAliasKey(form) };
}

interface RowKeys {
  act: string;
  form: string;
  section: string;
  /** `act|form`, for rules that may find their word in either column. */
  text: string;
}

type RuleTarget =
  | { kind: 'obligation'; obligationId: string }
  | { kind: 'activity'; activityKey: string }
  | { kind: 'ignore' }
  | { kind: 'none' };

export interface DefaultAliasRule {
  id: string;
  /** What the rule covers, for the mapping screen. */
  description: string;
  when: (row: RowKeys) => boolean;
  target: RuleTarget;
  collapse?: boolean;
  note?: string;
}

const obligation = (obligationId: string): RuleTarget => ({ kind: 'obligation', obligationId });
const activity = (activityKey: string): RuleTarget => ({ kind: 'activity', activityKey });
const IGNORE: RuleTarget = { kind: 'ignore' };
const NONE: RuleTarget = { kind: 'none' };

/** One-off HR and admin work the tracker lists beside the filings. */
const ONE_OFF_WORK =
  /termination|resignation|relieving|appointmentletter|offerletter|experienceletter|salaryrevision|appraisal|incrementletter|fullandfinal|warningletter|confirmationletter|agreement|subscription/;

/** Acts whose registers make up the labour registers block. */
const LABOUR_REGISTER_ACTS = /labourregister|payrollregister|equalremuneration|integratedregister|minimumwages|maternitybenefit|disabilit|registerof|musterroll|masterroll/;

/**
 * The default rules, tried in order; the first that matches wins. The order matters where words
 * overlap: the trust's return comes before the company's ITR, Form 16A before Form 16, the MPR
 * before Softex, and the labour registers block before any Act its rows name.
 */
export const DEFAULT_ALIAS_RULES: readonly DefaultAliasRule[] = [
  // ---- Rows that are not the client's own filings ----
  // Owner answers (9 Dec 2026): the gratuity trust's ITR-5 is tracked on the employer's calendar.
  {
    id: 'it-gratuity-trust-itr',
    description: "The gratuity trust's income tax return (ITR-5)",
    when: (r) => /gratuity/.test(r.act) && /trust/.test(r.act),
    target: obligation('it-gratuity-trust-itr'),
  },
  {
    id: 'trust-return',
    description: 'A gratuity or other trust return',
    when: (r) => /trust/.test(r.act),
    target: NONE,
    note: "A trust's return is not this client's own filing. Map it by hand if the firm tracks it here.",
  },
  { id: 'one-off-work', description: 'One-off HR and admin work', when: (r) => ONE_OFF_WORK.test(r.text), target: IGNORE, note: 'One-off work, not a recurring filing.' },
  {
    id: 'board-meeting',
    description: 'Board meetings',
    when: (r) => /boardmeeting/.test(r.text),
    target: IGNORE,
    note: 'Board meetings are kept on the Board meetings page, not in the filing calendar.',
  },
  {
    id: 'bank-work',
    description: 'Bank work such as inward remittance knock-off',
    when: (r) => /inwardremittance|knockoff/.test(r.text),
    target: IGNORE,
    note: 'Bank work, not a filing.',
  },

  // ---- Yearly labour returns that sit beside the registers (owner answers, 9 Dec 2026) ----
  {
    id: 'labour-integrated-annual-return',
    description: 'Integrated annual return (Form 1)',
    when: (r) => /integratedannualreturn/.test(r.act),
    target: obligation('labour-integrated-annual-return'),
  },
  { id: 'labour-holiday-list', description: 'Yearly holiday list', when: (r) => /holidaylist|listofholidays/.test(r.text), target: obligation('labour-holiday-list') },
  { id: 'lwf-annual', description: 'Labour welfare fund', when: (r) => /^lwf|labourwelfare/.test(r.act), target: obligation('lwf-annual') },

  // ---- Labour registers: the whole block is one monthly row ----
  {
    id: 'labour-registers',
    description: 'The labour registers block (Equal Remuneration, Minimum Wages, Shops and Establishments registers and others)',
    when: (r) => /register/.test(r.section) || LABOUR_REGISTER_ACTS.test(r.act),
    target: obligation('labour-registers'),
    collapse: true,
  },

  // ---- GST ----
  { id: 'gst-gstr-9c', description: 'GSTR-9C', when: (r) => /gstr9c/.test(r.text), target: obligation('gst-gstr-9c') },
  {
    id: 'gst-gstr-9',
    description: 'GSTR-9',
    when: (r) => /gstr9/.test(r.text),
    target: obligation('gst-gstr-9'),
    note: 'A row naming both GSTR-9 and GSTR-9C sets GSTR-9 only.',
  },
  { id: 'gst-gstr-3b', description: 'GSTR-3B', when: (r) => /gstr3b/.test(r.text), target: obligation('gst-gstr-3b') },
  { id: 'gst-gstr-1', description: 'GSTR-1', when: (r) => /gstr0?1(?![0-9a-z])/.test(r.text), target: obligation('gst-gstr-1') },
  { id: 'gst-lut', description: 'GST LUT (RFD-11)', when: (r) => /^(gst)?lut/.test(r.act) || /rfd11/.test(r.form), target: activity(ACTIVITY.lutRenewal) },

  // ---- Income tax: payments, quarterly returns and certificates ----
  { id: 'it-tds-payment', description: 'TDS and TCS payments', when: (r) => /(tds|tcs)(payment|deposit|challan)|itns281/.test(r.text), target: obligation('it-tds-payment') },
  { id: 'it-tcs-27eq', description: 'TCS return 27EQ', when: (r) => /27eq/.test(r.text), target: obligation('it-tcs-27eq') },
  { id: 'it-tds-24q', description: 'TDS return 24Q', when: (r) => /24q/.test(r.text), target: obligation('it-tds-24q') },
  { id: 'it-tds-26q', description: 'TDS return 26Q', when: (r) => /26q/.test(r.text), target: obligation('it-tds-26q') },
  { id: 'it-tds-27q', description: 'TDS return 27Q', when: (r) => /27q/.test(r.text), target: obligation('it-tds-27q') },
  // Income-tax Act 2025 numbers (owner answers, 9 Dec 2026): 138 = 24Q, 144 = 27Q, 143 = 27EQ, 130 = Form 16.
  { id: 'it-tds-form-138', description: 'TDS return Form 138 (Income-tax Act 2025)', when: (r) => /form138/.test(r.text), target: obligation('it-tds-24q') },
  { id: 'it-tds-form-144', description: 'TDS return Form 144 (Income-tax Act 2025)', when: (r) => /form144/.test(r.text), target: obligation('it-tds-27q') },
  { id: 'it-tcs-form-143', description: 'TCS return Form 143 (Income-tax Act 2025)', when: (r) => /form143/.test(r.text), target: obligation('it-tcs-27eq') },
  { id: 'it-form-130', description: 'Salary TDS certificate Form 130 (Income-tax Act 2025)', when: (r) => /form130/.test(r.text), target: obligation('it-form-16') },
  {
    id: 'it-tds-form-140',
    description: 'TDS return Form 140 (Income-tax Act 2025)',
    when: (r) => /form140/.test(r.text),
    target: obligation('it-tds-26q'),
    note: 'Form 140 is the new number of Form 26Q (owner answers, 9 Dec 2026).',
  },
  {
    id: 'it-tds-cert-16a',
    description: 'TDS certificates: Form 16A, Form 131',
    when: (r) => /form131|16a|tdscertificate/.test(r.text),
    target: obligation('it-tds-cert-16a'),
  },
  { id: 'it-form-16', description: 'Form 16', when: (r) => /form16(?![0-9a])/.test(r.text), target: obligation('it-form-16') },
  { id: 'it-advance-tax', description: 'Advance tax', when: (r) => /advancetax|itns280/.test(r.text), target: obligation(ADVANCE_TAX_FAMILY) },
  { id: 'it-tax-audit', description: 'Tax audit report (Form 3CA/3CB/3CD)', when: (r) => /taxaudit|3ca|3cb(?!e)|3cd/.test(r.text), target: obligation('it-tax-audit') },
  { id: 'it-tp-3cefa', description: 'Transfer pricing safe harbour (Form 3CEFA)', when: (r) => /3cefa|safeharbour/.test(r.text), target: obligation('it-tp-3cefa') },
  { id: 'it-tp-3ceaa', description: 'Transfer pricing master file (Form 3CEAA)', when: (r) => /3ceaa/.test(r.text), target: obligation('it-tp-3ceaa') },
  { id: 'it-tp-3ceb', description: 'Transfer pricing report (Form 3CEB)', when: (r) => /3ceb/.test(r.text), target: obligation('it-tp-3ceb') },
  { id: 'it-sft', description: 'SFT', when: (r) => /sft|specifiedfinancialtransaction/.test(r.text), target: obligation('it-sft') },
  { id: 'it-itr', description: 'Income tax return', when: (r) => /^incometax(return)?/.test(r.act) || /^itr\d?$/.test(r.form), target: obligation('it-itr') },

  // ---- Payroll and labour ----
  { id: 'labour-pf-payment', description: 'Provident fund', when: (r) => /^e?pf|providentfund/.test(r.act) || /^pf|^ecr/.test(r.form), target: obligation('labour-pf-payment') },
  {
    id: 'labour-esi-return',
    description: 'ESI half-yearly return',
    when: (r) => /^esi|employeestateinsurance/.test(r.act) && /return|halfyear/.test(r.text),
    target: obligation('labour-esi-return'),
  },
  {
    id: 'labour-esi-monthly',
    description: 'Monthly ESI',
    when: (r) => /^esi|employeestateinsurance/.test(r.act),
    target: obligation('labour-esi-payment'),
  },
  {
    id: 'pt-annual',
    description: 'Professional tax, yearly',
    when: (r) => /professionaltax|^pt/.test(r.act) && /annual|yearly/.test(r.text),
    target: obligation('pt-annual'),
  },
  { id: 'pt-monthly', description: 'Professional tax, monthly', when: (r) => /professionaltax|^ptmonthly/.test(r.act), target: obligation('pt-monthly') },
  { id: 'payroll-nps', description: 'NPS deposit', when: (r) => /^nps|nationalpension/.test(r.act), target: obligation('payroll-nps') },
  { id: 'payroll', description: 'Payroll processing', when: (r) => /^payroll(processing|run|inputs)?$/.test(r.act), target: activity(ACTIVITY.payroll) },
  { id: 'vendor-payments', description: 'Vendor payments', when: (r) => /vendorpayment/.test(r.act), target: activity(ACTIVITY.vendorPayments) },

  // ---- STPI ----
  { id: 'stpi-mpr', description: 'STPI monthly progress report (MPR)', when: (r) => /^mpr|monthlyprogressreport/.test(r.act) || /^mpr/.test(r.form), target: obligation('stpi-mpr') },
  { id: 'stpi-softex', description: 'Softex and EDR', when: (r) => /softex/.test(r.text) || r.form === 'edr', target: obligation('stpi-softex') },

  // ---- Companies Act ----
  { id: 'mca-msme-1', description: 'MSME-1 half-yearly return', when: (r) => /msme/.test(r.text), target: obligation(MSME_FAMILY) },
  { id: 'mca-pas-6', description: 'PAS-6 share capital reconciliation', when: (r) => /pas6|reconciliationofsharecapital/.test(r.text), target: obligation('mca-pas-6') },
  { id: 'mca-aoc-4', description: 'AOC-4', when: (r) => /aoc4/.test(r.text), target: obligation('mca-aoc-4') },
  { id: 'mca-mgt-7', description: 'MGT-7 and MGT-7A', when: (r) => /mgt7/.test(r.text), target: obligation('mca-mgt-7') },
  { id: 'mca-dir3-kyc', description: 'DIR-3 KYC', when: (r) => /dir3/.test(r.text), target: obligation('mca-dir3-kyc') },
  { id: 'mca-dpt-3', description: 'DPT-3', when: (r) => /dpt3/.test(r.text), target: obligation('mca-dpt-3') },

  // ---- FEMA, DGFT, POSH and licences ----
  { id: 'fema-fla', description: 'FLA return', when: (r) => /(^|\|)(form)?fla/.test(r.text), target: obligation('fema-fla') },
  { id: 'dgft-iec-update', description: 'IEC update', when: (r) => /^iec|importexportcode/.test(r.act), target: obligation('dgft-iec-update') },
  { id: 'apr', description: 'Annual performance report (APR)', when: (r) => /^apr(?!il)|annualperformancereport/.test(r.act), target: obligation('apr-annual') },
  { id: 'posh-annual', description: 'POSH annual return', when: (r) => /posh/.test(r.text) && /annual/.test(r.text), target: obligation('posh-annual') },
  { id: 'posh-meeting', description: 'POSH committee meeting', when: (r) => /posh/.test(r.text) && /meeting|quarter/.test(r.text), target: activity(ACTIVITY.poshMeeting) },
  {
    id: 'shops-renewal',
    description: 'Shops and Establishments renewal',
    when: (r) => /^sande|shopsandestablishment/.test(r.act) && /renewal|formiii/.test(r.text),
    target: activity(ACTIVITY.shopsRenewal),
  },
  { id: 'trade-licence', description: 'Trade licence renewal', when: (r) => /tradelicen[cs]e/.test(r.text), target: activity(ACTIVITY.tradeLicence) },
];

function validFirmAlias(a: AliasRecord): boolean {
  if (a.target === 'obligation') return !!a.obligationId;
  if (a.target === 'activity') return !!a.activityKey;
  return a.target === 'ignore';
}

function firmMatch(alias: AliasRecord, rule: string): AliasMatch {
  if (alias.target === 'obligation') {
    return { kind: 'obligation', obligationId: alias.obligationId!, source: 'firm', rule, collapse: alias.obligationId === 'labour-registers', note: null };
  }
  if (alias.target === 'activity') return { kind: 'activity', activityKey: alias.activityKey!, source: 'firm', rule, collapse: false, note: null };
  return { kind: 'ignore', source: 'firm', rule, note: null };
}

function ruleMatch(rule: DefaultAliasRule): AliasMatch {
  const note = rule.note ?? null;
  const t = rule.target;
  if (t.kind === 'obligation') return { kind: 'obligation', obligationId: t.obligationId, source: 'default', rule: rule.id, collapse: !!rule.collapse, note };
  if (t.kind === 'activity') return { kind: 'activity', activityKey: t.activityKey, source: 'default', rule: rule.id, collapse: !!rule.collapse, note };
  if (t.kind === 'ignore') return { kind: 'ignore', source: 'default', rule: rule.id, note };
  return { kind: 'none', source: 'default', rule: rule.id, note: note ?? 'No alias covers this row.' };
}

/** The row has no alias. */
export const NO_ALIAS: AliasMatch = { kind: 'none', source: 'default', rule: 'none', note: 'No alias covers this row. Map it once and the firm keeps the answer.' };

/**
 * Builds the lookup once for a batch of rows: firm aliases are indexed by their key pair, and the
 * default rules follow. The returned function answers one row.
 */
export function createAliasLookup(firmAliases: readonly AliasRecord[] = []): (row: { act: string; form: string; section?: string | null }) => AliasMatch {
  const firm = new Map<string, AliasRecord>();
  for (const alias of firmAliases) {
    if (!validFirmAlias(alias)) continue;
    const actKey = alias.actKey === ANY_KEY ? ANY_KEY : normaliseAliasKey(alias.actKey);
    const formKey = alias.formKey === ANY_KEY ? ANY_KEY : normaliseAliasKey(alias.formKey);
    firm.set(`${actKey}|${formKey}`, alias);
  }

  return (row) => {
    const keys: RowKeys = {
      act: normaliseAliasKey(row.act),
      form: normaliseAliasKey(row.form),
      section: normaliseAliasKey(row.section),
      text: '',
    };
    keys.text = `${keys.act}|${keys.form}`;
    const tries: [string, string][] = [[keys.act, keys.form]];
    if (keys.section) tries.push([keys.section, ANY_KEY]);
    if (keys.form) tries.push([ANY_KEY, keys.form]);
    tries.push([keys.act, ANY_KEY]);
    for (const [act, form] of tries) {
      const alias = firm.get(`${act}|${form}`);
      if (alias) return firmMatch(alias, `firm: ${act}|${form}`);
    }
    if (!keys.act && !keys.form) return NO_ALIAS;
    const rule = DEFAULT_ALIAS_RULES.find((r) => r.when(keys));
    return rule ? ruleMatch(rule) : NO_ALIAS;
  };
}

/** One-row convenience over `createAliasLookup`. */
export function lookupAlias(row: { act: string; form: string; section?: string | null }, firmAliases: readonly AliasRecord[] = []): AliasMatch {
  return createAliasLookup(firmAliases)(row);
}
