/**
 * DOCUMENT KINDS — one document counts everywhere it is needed (owner, Dec 2026: "When I upload
 * it either here or over there, it should be automatically shown everywhere where it is
 * necessary. It should never show anywhere as missing.").
 *
 * A registration or a compliance period lists what it needs by name ("PAN", "MOA", "Directors'
 * KYC"). The client's files sit in many places: checklist uploads of the incorporation steps, the
 * Documents vault, and files sent against a document request on any registration or period. The
 * Documents tab merges them all (`getClientDocuments`), and this file decides which of those
 * files is a document of the kind a need names.
 *
 * Only STANDING documents are matched across places: a document that stays the same whatever it
 * is used for (the COI, the company PAN, the MOA and AOA, the rent deed, the directors' KYC).
 * A purpose-bound document (a board resolution or an authorisation letter for one registration,
 * a bank statement for one month, a challan) is not: it counts only on the subject it was given
 * for, as before. Old files carry no kind, so they are matched by their label, their file name
 * and the checklist step they sit on. Pure and client-safe.
 */

export type DocKindId =
  | 'coi'
  | 'company-pan'
  | 'tan'
  | 'moa'
  | 'aoa'
  | 'rental-deed'
  | 'office-noc'
  | 'office-utility-bill'
  | 'bank-details'
  | 'directors-kyc'
  | 'witness-kyc'
  | 'gst-certificate'
  | 'iec-certificate'
  | 'letterhead';

/** A file as the Documents tab lists it (`DocNode`), trimmed to what matching reads. */
export interface DocFile {
  label: string;
  fileName: string;
  stepId?: string;
  status: string;
  replaced?: boolean;
}

interface DocKind {
  id: DocKindId;
  /** Does a need with this name ask for this kind? */
  need: RegExp;
  /** Is this file a document of this kind? */
  file: (f: DocFile, text: string) => boolean;
}

/** Steps that hold one person's identity papers (the directors and subscribers). */
const PERSON_STEPS = new Set(['pre-6', 'pre-7', 'pre-8', 'pre-15', 'pre-16']);
/** Step 1 holds the foreign parent's own COI and its signatory's KYC, not the company's. */
const PARENT_STEPS = new Set(['pre-1']);
const PERSON_WORDS = /director|subscriber|shareholder|witness|signator|individual|promoter|partner|proprietor|aadhaar|passport|driving/i;
const ID_WORDS = /\bkyc\b|\bpan\b|aadhaar|passport|driving licen[cs]e|voter|photo|id proof|identity|utility bill|dir-2|dir-8/i;

const notParent = (f: DocFile) => !f.stepId || !PARENT_STEPS.has(f.stepId);
const companyLevel = (f: DocFile, text: string) => notParent(f) && !(f.stepId && PERSON_STEPS.has(f.stepId)) && !PERSON_WORDS.test(text);

const KINDS: readonly DocKind[] = [
  {
    id: 'coi',
    need: /certificate of incorporation|incorporation certificate|\bcoi\b/i,
    file: (f, t) => notParent(f) && /certificate of incorporation|incorporation certificate|\bcoi\b/i.test(t),
  },
  {
    id: 'tan',
    need: /\btan\b/i,
    file: (f, t) => companyLevel(f, t) && /\btan\b|tax deduction and collection account/i.test(t),
  },
  {
    id: 'company-pan',
    need: /\bpan\b|permanent account number/i,
    file: (f, t) => companyLevel(f, t) && /\bpan\b|permanent account number/i.test(t) && !/\btan\b|tax deduction/i.test(t),
  },
  { id: 'moa', need: /\bmoa\b|memorandum of association/i, file: (f, t) => notParent(f) && /\bmoa\b|memorandum/i.test(t) },
  { id: 'aoa', need: /\baoa\b|articles of association/i, file: (f, t) => notParent(f) && /\baoa\b|articles of association/i.test(t) },
  {
    id: 'rental-deed',
    need: /rent(al)?\s*(deed|agreement)|lease\s*(deed|agreement)|leave and licen[cs]e/i,
    file: (_f, t) => /rent(al)?\s*(deed|agreement)|lease\s*(deed|agreement)|leave and licen[cs]e|conveyance/i.test(t),
  },
  {
    id: 'office-noc',
    need: /\bnoc\b|no objection/i,
    file: (f, t) => notParent(f) && /\bnoc\b|no objection/i.test(t),
  },
  {
    id: 'office-utility-bill',
    need: /(electricity|utility|light|water)\s*bill/i,
    file: (f, t) => companyLevel(f, t) && /(electricity|utility|light|water)\s*bill/i.test(t),
  },
  {
    id: 'bank-details',
    need: /bank\s*(details|account)|cancel+ed\s*cheque/i,
    file: (_f, t) => /bank\s*(details|account details|welcome letter)|cancel+ed\s*cheque|passbook/i.test(t) && !/statement/i.test(t),
  },
  {
    id: 'witness-kyc',
    need: /witness/i,
    file: (_f, t) => /witness/i.test(t),
  },
  {
    id: 'directors-kyc',
    need: /director.{0,4}\s*kyc|kyc of (the )?director|director.{0,20}(pan|aadhaar|passport|identity)/i,
    file: (f, t) =>
      ((f.stepId === 'pre-6' || f.stepId === 'pre-8') && ID_WORDS.test(t)) ||
      /director.{0,30}(kyc|pan|aadhaar|passport|identity|id proof|photo)|kyc.{0,10}director/i.test(t),
  },
  { id: 'gst-certificate', need: /gst\s*(registration\s*)?certificate|reg-06/i, file: (_f, t) => /gst\s*(registration\s*)?certificate|reg-06/i.test(t) },
  { id: 'iec-certificate', need: /\biec\b|import export code/i, file: (_f, t) => /\biec\b|import export code/i.test(t) },
  { id: 'letterhead', need: /letter\s*head/i, file: (_f, t) => /letter\s*head/i.test(t) },
];

const BY_ID = new Map(KINDS.map((k) => [k.id, k]));

/** The standing kind a need names, or null when it names a purpose-bound or unknown document. */
export function docKindOfNeed(label: string): DocKindId | null {
  // Order matters: "Directors' KYC" is a person's paper even though it may say PAN; the TAN is checked before the PAN.
  for (const id of ['witness-kyc', 'directors-kyc', 'coi', 'tan', 'company-pan', 'moa', 'aoa', 'rental-deed', 'office-noc', 'office-utility-bill', 'bank-details', 'gst-certificate', 'iec-certificate', 'letterhead'] as const) {
    if (BY_ID.get(id)!.need.test(label)) {
      // "PAN of the director" asks for a person's paper, not the company's PAN.
      if (id === 'company-pan' && PERSON_WORDS.test(label)) return 'directors-kyc';
      return id;
    }
  }
  return null;
}

/** True when the file is a current document (not a Replaced version, not an open ask). */
export function isCurrentFile(f: DocFile): boolean {
  return !f.replaced && f.status !== 'Missing' && f.status !== 'Replaced';
}

/** True when the file is a document of the kind. */
export function fileIsKind(kind: DocKindId, f: DocFile): boolean {
  const k = BY_ID.get(kind);
  if (!k) return false;
  return k.file(f, `${f.label} ${f.fileName.replace(/[_\-.]+/g, ' ')}`);
}

/**
 * The client's files that answer a need: every current file of the need's standing kind, newest
 * first as given. An unknown or purpose-bound need answers nothing here.
 */
export function filesForNeed<F extends DocFile>(label: string, files: readonly F[]): F[] {
  const kind = docKindOfNeed(label);
  if (!kind) return [];
  return files.filter((f) => isCurrentFile(f) && fileIsKind(kind, f));
}
