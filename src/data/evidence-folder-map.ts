import type { EvidenceKind } from '@/lib/onboarding/evidence/types';

/**
 * EVIDENCE FOLDER MAP — which filing and which kind of paper a SharePoint proof file is, from the
 * names of its folders and its own file name (plan M4). The classifier in
 * `src/lib/onboarding/evidence/classify.ts` reads these rules; nothing here is code.
 *
 * A client with a different folder layout is handled by adding rules here, not by changing code.
 *
 * Every pattern is tested against one normalised name: lower case, "&" written as "and", and every
 * run of other characters turned into one space. So "GSTR-3B", "GSTR 3B" and "gstr_3b" all read
 * "gstr 3b", "TDS & TCS" reads "tds and tcs", and "PMT-06" reads "pmt 06".
 *
 * FAMILY RULES decide the filing. The file name is tried first, then its folders from the nearest
 * one up, and for each name the rules are tried in order: the first rule that matches wins. So a
 * file named "24Q Q1 ack.pdf" in the "TDS & TCS" folder is a 24Q return, while "Challan.pdf" in the
 * same folder is a TDS payment. Specific rules come before general ones.
 *
 * KIND RULES decide the kind of paper, in order, the first match winning. Workings ("GST as per
 * Books", computations, reconciliations) are listed for the review but never copied into the app.
 */

/** Where a pattern may match: the file name, any folder name above it, or either. */
export type EvidenceNameScope = 'name' | 'folder' | 'any';

/** A family that the classifier narrows to one catalogue obligation by the period. */
export type EvidenceObligationFamily = 'advance-tax' | 'msme-1';

export type EvidenceRuleTarget =
  /** A catalogue obligation id, or one that plan M2 adds (the same ids as the tracker aliases). */
  | { obligationId: string }
  | { family: EvidenceObligationFamily }
  /** The folder holds no proof of a calendar filing; `note` says why. */
  | null;

export interface EvidenceFamilyRule {
  /** Stored in `compliance_evidence_files.family`. */
  id: string;
  /** What the rule covers, for the review screen. */
  label: string;
  pattern: RegExp;
  where: EvidenceNameScope;
  target: EvidenceRuleTarget;
  /** A plain sentence for the review screen when the rule leaves something to check. */
  note?: string;
  /** Where the file also goes outside the filing calendar (the payroll import, owner answer 14 Dec 2026). */
  route?: EvidenceRouteRule;
}

/**
 * Copies a rule makes outside the filing calendar. Every copy is kept for staff only.
 *   vault            every file of the rule is also filed in the client's documents vault under
 *                    this folder; with `undated`, a file in no dated folder is still listed.
 *   workingsToVault  the rule's workings (which the calendar never takes) go to the vault.
 *   paysheet         an Excel or CSV sheet goes to that month's labour registers as the
 *                    paysheet; any other file (a PDF) goes to the vault under `otherToVault`.
 */
export type EvidenceRouteRule =
  | { vault: string; undated?: boolean }
  | { workingsToVault: string }
  | { paysheet: true; otherToVault: string };

export interface EvidenceKindRule {
  kind: EvidenceKind;
  pattern: RegExp;
  where: EvidenceNameScope;
}

/** Turns a folder or file name into the text the patterns read. */
export function normaliseEvidenceName(name: string): string {
  return name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const obligation = (obligationId: string): EvidenceRuleTarget => ({ obligationId });

export const EVIDENCE_FAMILY_RULES: readonly EvidenceFamilyRule[] = [
  // ---- GST: annual returns before monthly ones, GSTR-3B before GSTR-1 ----
  { id: 'gst-gstr-9c', label: 'GSTR-9C', pattern: /\bgstr ?9 ?c\b/, where: 'any', target: obligation('gst-gstr-9c') },
  { id: 'gst-gstr-9', label: 'GSTR-9', pattern: /\bgstr ?9\b/, where: 'any', target: obligation('gst-gstr-9') },
  { id: 'gst-gstr-3b', label: 'GSTR-3B', pattern: /\bgstr ?3 ?b\b|\b3b\b/, where: 'any', target: obligation('gst-gstr-3b') },
  { id: 'gst-gstr-1', label: 'GSTR-1 and IFF', pattern: /\bgstr ?0?1\b|\biff\b/, where: 'any', target: obligation('gst-gstr-1') },
  {
    id: 'gst-pmt-06',
    label: 'GST payment challan (PMT-06)',
    pattern: /\bpmt ?0?6\b|\bcpin\b/,
    where: 'any',
    target: obligation('gst-gstr-3b'),
    note: 'A GST cash payment is filed with the GSTR-3B of the same month.',
  },
  {
    id: 'gst-lut',
    label: 'GST LUT (RFD-11)',
    pattern: /\blut\b|\brfd ?11\b/,
    where: 'any',
    target: null,
    note: 'The LUT is a yearly activity, not a calendar filing.',
  },
  {
    id: 'gst-other',
    label: 'Other GST files',
    pattern: /^gst\b/,
    where: 'folder',
    target: null,
    note: 'A GST file whose name does not say which return it is for.',
  },

  // ---- Income tax: returns and certificates before the general TDS rule ----
  { id: 'it-tcs-27eq', label: 'TCS return 27EQ', pattern: /\b27 ?eq\b/, where: 'any', target: obligation('it-tcs-27eq') },
  { id: 'it-tds-27q', label: 'TDS return 27Q', pattern: /\b27 ?q\b/, where: 'any', target: obligation('it-tds-27q') },
  { id: 'it-tds-24q', label: 'TDS return 24Q', pattern: /\b24 ?q\b/, where: 'any', target: obligation('it-tds-24q') },
  {
    id: 'it-tds-26q',
    label: 'TDS return 26Q (Form 140)',
    pattern: /\b26 ?q\b|\bform ?140\b/,
    where: 'any',
    target: obligation('it-tds-26q'),
  },
  {
    id: 'it-tds-cert-16a',
    label: 'TDS certificates (Form 16A, Form 131)',
    pattern: /\b(form ?)?16 ?a\b|\bform ?131\b/,
    where: 'any',
    target: obligation('it-tds-cert-16a'),
  },
  { id: 'it-form-16', label: 'Form 16', pattern: /\bform ?16\b/, where: 'any', target: obligation('it-form-16') },
  { id: 'it-advance-tax', label: 'Advance tax', pattern: /\badvance tax\b|\bitns ?280\b/, where: 'any', target: { family: 'advance-tax' } },
  { id: 'it-sft', label: 'SFT (Form 61A)', pattern: /\bsft\b|\bform ?61 ?a\b/, where: 'any', target: obligation('it-sft') },
  { id: 'it-tp-3ceaa', label: 'Transfer pricing master file (3CEAA)', pattern: /\b3 ?ceaa\b/, where: 'any', target: obligation('it-tp-3ceaa') },
  { id: 'it-tp-3ceb', label: 'Transfer pricing report (3CEB)', pattern: /\b3 ?ceb\b/, where: 'any', target: obligation('it-tp-3ceb') },
  { id: 'it-tax-audit', label: 'Tax audit report', pattern: /\btax audit\b|\b3 ?c[abd]\b/, where: 'any', target: obligation('it-tax-audit') },
  { id: 'it-itr', label: 'Income tax return', pattern: /\bitr ?[1-7]?\b|\bincome tax return\b/, where: 'any', target: obligation('it-itr') },
  {
    id: 'it-tds-payment',
    label: 'TDS and TCS payments',
    pattern: /\btds\b|\btcs\b|\bitns ?281\b/,
    where: 'any',
    target: obligation('it-tds-payment'),
  },

  // ---- Payroll and labour ----
  {
    id: 'labour-pf-payment',
    label: 'Provident fund (ECR and challan)',
    pattern: /\be?pf\b|\bprovident fund\b|\bepfo\b|\becr\b|\btrrn\b/,
    where: 'any',
    target: obligation('labour-pf-payment'),
    route: { workingsToVault: 'Payroll workings' },
  },
  {
    id: 'labour-esi-return',
    label: 'ESI half-yearly return',
    pattern: /\besic?\b.*\b(return|half)/,
    where: 'any',
    target: obligation('labour-esi-return'),
  },
  {
    id: 'labour-esi-monthly',
    label: 'Monthly ESI',
    pattern: /\besic?\b|\bemployees? state insurance\b/,
    where: 'any',
    target: null,
    note: 'Monthly ESI has no calendar row yet; only the half-yearly ESI return does.',
  },
  {
    id: 'pt-monthly',
    label: 'Professional tax',
    pattern: /\bprofessional tax\b|\bp ?tax\b|\bpt\b/,
    where: 'any',
    target: obligation('pt-monthly'),
    route: { workingsToVault: 'Payroll workings' },
  },
  {
    id: 'payroll-nps',
    label: 'NPS',
    pattern: /\bnps\b|\bnational pension\b/,
    where: 'any',
    target: obligation('payroll-nps'),
    route: { vault: 'NPS' },
  },
  {
    id: 'payroll-paysheet',
    label: 'Paysheets and salary registers',
    pattern: /\bpay ?sheets?\b|\bsalary (sheets?|registers?|statements?)\b|\bwages? (sheets?|registers?)\b|\bpayroll (sheets?|registers?)\b/,
    where: 'any',
    target: null,
    route: { paysheet: true, otherToVault: 'Paysheets' },
    note: 'A paysheet is not a filing. An Excel or CSV sheet goes to the labour registers of its month; any other file goes to the documents vault.',
  },
  {
    id: 'payroll-insurance',
    label: 'Staff insurance (GMC, GPA, term)',
    pattern: /\bgmc\b|\bgpa\b|\bgtl\b|\bmediclaim\b|\bgroup (health|medical|term|life|personal accident)\b|\b(health|medical|term|life|accident) insurance\b|\binsurance\b/,
    where: 'any',
    target: null,
    route: { vault: 'Insurance', undated: true },
    note: 'Insurance is not a filing. The file goes to the documents vault.',
  },
  {
    id: 'labour-registers',
    label: 'Labour registers',
    pattern: /\blabou?r registers?\b|\bstatutory registers?\b/,
    where: 'any',
    target: obligation('labour-registers'),
  },

  // ---- STPI: the MPR before Softex, because both sit in the STPI folder ----
  { id: 'stpi-mpr', label: 'STPI monthly progress report', pattern: /\bmpr\b|\bmonthly progress report\b/, where: 'any', target: obligation('stpi-mpr') },
  { id: 'stpi-softex', label: 'Softex and EDR', pattern: /\bsoftex\b|\bedr\b/, where: 'any', target: obligation('stpi-softex') },
  {
    id: 'stpi-other',
    label: 'Other STPI files',
    pattern: /\bstpi\b/,
    where: 'folder',
    target: null,
    note: 'An STPI file whose name does not say whether it is the MPR or Softex.',
  },

  // ---- MCA and FEMA ----
  { id: 'mca-msme-1', label: 'MSME-1', pattern: /\bmsme ?1?\b/, where: 'any', target: { family: 'msme-1' } },
  { id: 'mca-pas-6', label: 'PAS-6', pattern: /\bpas ?6\b/, where: 'any', target: obligation('mca-pas-6') },
  { id: 'mca-dpt-3', label: 'DPT-3', pattern: /\bdpt ?3\b/, where: 'any', target: obligation('mca-dpt-3') },
  { id: 'mca-dir3-kyc', label: 'DIR-3 KYC', pattern: /\bdir ?3\b/, where: 'any', target: obligation('mca-dir3-kyc') },
  { id: 'mca-aoc-4', label: 'AOC-4', pattern: /\baoc ?4\b/, where: 'any', target: obligation('mca-aoc-4') },
  { id: 'mca-mgt-7', label: 'MGT-7', pattern: /\bmgt ?7 ?a?\b/, where: 'any', target: obligation('mca-mgt-7') },
  { id: 'fema-fla', label: 'FLA return', pattern: /\bfla\b/, where: 'any', target: obligation('fema-fla') },
];

/** Spreadsheets and similar files are workings unless their name says otherwise. */
export const WORKING_EXTENSIONS = /\.(xlsx|xlsm|xls|csv|ods|numbers)$/i;

export const EVIDENCE_KIND_RULES: readonly EvidenceKindRule[] = [
  // Workings first: a challan working is still a working.
  {
    kind: 'working',
    pattern: /\bas per books\b|\bworkings?\b|\bcomputation\b|\bcalculation\b|\breco\b|\breconciliation\b|\bdraft\b/,
    where: 'any',
  },
  {
    kind: 'challan',
    pattern: /\bchallans?\b|\bitns ?28[01]\b|\bpmt ?0?6\b|\bcpin\b|\btrrn\b|\bbsr\b|\bcin\b|\be ?receipt\b|\bpayment receipt\b|\bpaid\b/,
    where: 'name',
  },
  {
    kind: 'acknowledgement',
    pattern: /\back\b|\backnowledge?ment\b|\barn\b|\bprovisional receipt\b|\bform ?27 ?a\b|\btoken\b|\bconfirmation\b|\bfiled\b|\breceipt\b/,
    where: 'name',
  },
  {
    kind: 'return',
    pattern: /\breturn\b|\bgstr ?\w+|\b2[467] ?q\b|\b27 ?eq\b|\becr\b|\bfvu\b|\bform\b|\bsoftex\b|\bmpr\b|\bpas ?6\b|\bmsme ?1?\b|\bdpt ?3\b|\bitr\b/,
    where: 'name',
  },
  { kind: 'challan', pattern: /\bchallans?\b|\bpayments?\b/, where: 'folder' },
  { kind: 'acknowledgement', pattern: /\backnowledge?ments?\b|\backs?\b/, where: 'folder' },
  { kind: 'return', pattern: /\breturns?\b/, where: 'folder' },
];
