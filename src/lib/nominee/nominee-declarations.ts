import { checklist } from '@/data/checklist';
import { companyFactsFromState } from '@/lib/board-meetings/company-facts';
import { simpleDocx, TEXT_WIDTH, type Block } from '@/lib/board-meetings/notice-docx';
import { extractItemResponses } from '@/lib/checklist/checklist-responses';
import type { ChecklistItemStateSlice } from '@/lib/checklist/checklist-state-key';

/**
 * Nominee shareholder (owner, 14 Dec 2026): MGT-4 (the nominee's declaration) and MGT-5 (the
 * beneficial owner's declaration) are offline forms that are signed and attached to MGT-6 on the
 * MCA portal. VCFO Suite drafts both as Word files from what the project already knows, and leaves
 * a blank line for anything it does not know. Signatures, place and date stay blank for the signers.
 */
export type NomineeForm = 'mgt-4' | 'mgt-5';

export const NOMINEE_FORMS: readonly NomineeForm[] = ['mgt-4', 'mgt-5'];

export function isNomineeForm(value: string | null | undefined): value is NomineeForm {
  return value === 'mgt-4' || value === 'mgt-5';
}

const BLANK = '____________________';

/** What the two drafts are filled from. Anything missing prints as a blank line. */
export interface NomineeFacts {
  companyName: string | null;
  cin: string | null;
  registeredOffice: string | null;
  nomineeName: string | null;
  beneficialOwnerName: string | null;
  beneficialOwnerAddress: string | null;
  beneficialOwnerRegistration: string | null;
  authorisedPerson: string | null;
}

/** The project fields the drafts read besides the checklist answers. */
export interface NomineeProjectFields {
  companyName?: string | null;
  parentEntityName?: string | null;
  parentEntityAddress?: string | null;
  parentEntityRegistrationNumber?: string | null;
}

type State = Record<string, ChecklistItemStateSlice | undefined>;

const clean = (v: string | null | undefined) => {
  const t = (v ?? '').trim();
  return t ? t : null;
};

export function nomineeFactsFromState(state: State, project: NomineeProjectFields): NomineeFacts {
  const facts = companyFactsFromState(state);
  const pre16Item = checklist.find((c) => c.id === 'pre-16');
  const pre16 = pre16Item ? extractItemResponses(pre16Item, state['pre-16']) : {};
  return {
    companyName: clean(facts.legalName) ?? clean(project.companyName),
    cin: clean(facts.cin),
    registeredOffice: clean(facts.registeredOffice),
    nomineeName: clean(pre16.shareholderNominee),
    beneficialOwnerName: clean(project.parentEntityName),
    beneficialOwnerAddress: clean(project.parentEntityAddress),
    beneficialOwnerRegistration: clean(project.parentEntityRegistrationNumber),
    authorisedPerson: clean(pre16.shareholderAuthorizedPerson),
  };
}

const or = (v: string | null) => v ?? BLANK;

function shareRows(): Array<[string, string]> {
  return [
    ['Type of shares', 'Equity shares'],
    ['Number of shares', '1 (one)'],
    ['Nominal value per share', `Rs. ${BLANK.slice(0, 10)}`],
    ['Folio and share certificate number', BLANK],
    ['Distinctive numbers', BLANK],
  ];
}

function signOff(signer: string): Block[] {
  return [
    { text: '', after: 240 },
    { table: [['Place', BLANK], ['Date', BLANK]], labelWidth: 1700, width: TEXT_WIDTH },
    { text: '', after: 480 },
    { text: 'Signature: ____________________________', after: 0 },
    { text: `Name: ${signer}`, after: 0 },
  ];
}

function heading(f: NomineeFacts, form: string, sections: string, rule: string, title: string): Block[] {
  return [
    { text: 'DRAFT', bold: true, center: true, size: 18, after: 120 },
    { text: `FORM NO. ${form}`, bold: true, center: true, size: 26, after: 60 },
    {
      text: `[Pursuant to ${sections} of the Companies Act, 2013 and ${rule} of the Companies (Management and Administration) Rules, 2014]`,
      center: true,
      size: 20,
      after: 120,
    },
    { text: title, bold: true, underline: true, center: true, after: 240 },
    { text: 'To,', after: 0 },
    { text: 'The Board of Directors,', after: 0 },
    { text: or(f.companyName), bold: true, after: 0 },
  ];
}

function addressee(f: NomineeFacts): Block[] {
  return [
    ...(f.cin ? [{ text: `CIN: ${f.cin}`, after: 0 } as Block] : []),
    { text: `Registered office: ${or(f.registeredOffice)}`, after: 240 },
  ];
}

/** MGT-4: the registered holder (the nominee) declares that the share is held for the beneficial owner. */
export function mgt4Blocks(f: NomineeFacts): Block[] {
  return [
    ...heading(f, 'MGT-4', 'sub-sections (1) and (4) of section 89', 'rule 9(1)', 'Declaration by the registered holder of shares not holding beneficial interest'),
    ...addressee(f),
    {
      text: `I, ${or(f.nomineeName)}, declare under section 89(1) of the Companies Act, 2013 that I hold the shares of the company described below in my name, and that I do not hold the beneficial interest in them. The beneficial interest is held by the person named in part 3.`,
      justify: true,
      after: 200,
    },
    { text: '1. Particulars of the registered holder', bold: true, after: 60 },
    {
      table: [
        ['Name', or(f.nomineeName)],
        ["Father's or spouse's name", BLANK],
        ['Address', BLANK],
        ['Occupation', BLANK],
        ['Nationality', BLANK],
      ],
      labelWidth: 3400,
      width: TEXT_WIDTH,
    },
    { text: '2. Particulars of the shares', bold: true, after: 60 },
    { table: shareRows(), labelWidth: 3400, width: TEXT_WIDTH },
    { text: '3. Particulars of the beneficial owner', bold: true, after: 60 },
    {
      table: [
        ['Name', or(f.beneficialOwnerName)],
        ['Registration number', or(f.beneficialOwnerRegistration)],
        ['Registered address', or(f.beneficialOwnerAddress)],
        ['Date of creation of the beneficial interest', BLANK],
      ],
      labelWidth: 3400,
      width: TEXT_WIDTH,
    },
    {
      text: 'I undertake to tell the company of any change in the beneficial interest within thirty days of the change.',
      justify: true,
      after: 120,
    },
    ...signOff(or(f.nomineeName)),
    { text: '(Registered holder)', after: 0 },
  ];
}

/** MGT-5: the beneficial owner declares its beneficial interest in the share held by the nominee. */
export function mgt5Blocks(f: NomineeFacts): Block[] {
  return [
    ...heading(f, 'MGT-5', 'sub-section (2) of section 89', 'rule 9(2)', 'Declaration by the beneficial owner of shares'),
    ...addressee(f),
    {
      text: `${or(f.beneficialOwnerName)} declares under section 89(2) of the Companies Act, 2013 that it holds the beneficial interest in the shares of the company described below, which are registered in the name of ${or(f.nomineeName)}.`,
      justify: true,
      after: 200,
    },
    { text: '1. Particulars of the beneficial owner', bold: true, after: 60 },
    {
      table: [
        ['Name', or(f.beneficialOwnerName)],
        ['Registration number', or(f.beneficialOwnerRegistration)],
        ['Registered address', or(f.beneficialOwnerAddress)],
        ['Nationality or country of incorporation', BLANK],
      ],
      labelWidth: 3400,
      width: TEXT_WIDTH,
    },
    { text: '2. Particulars of the registered holder', bold: true, after: 60 },
    {
      table: [
        ['Name', or(f.nomineeName)],
        ['Address', BLANK],
      ],
      labelWidth: 3400,
      width: TEXT_WIDTH,
    },
    { text: '3. Particulars of the shares', bold: true, after: 60 },
    { table: shareRows(), labelWidth: 3400, width: TEXT_WIDTH },
    { table: [['Date of acquiring the beneficial interest', BLANK]], labelWidth: 3400, width: TEXT_WIDTH },
    {
      text: 'The beneficial owner undertakes to tell the company of any change in its beneficial interest within thirty days of the change.',
      justify: true,
      after: 120,
    },
    ...signOff(`${or(f.authorisedPerson)}, authorised signatory, for and on behalf of ${or(f.beneficialOwnerName)}`),
  ];
}

export function nomineeDeclarationDocx(form: NomineeForm, facts: NomineeFacts): Buffer {
  return simpleDocx(form === 'mgt-4' ? mgt4Blocks(facts) : mgt5Blocks(facts));
}

export function nomineeDeclarationFilename(form: NomineeForm, companyName: string | null): string {
  const company = (companyName ?? 'Company').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'Company';
  return `${form.toUpperCase()}-draft-${company}.docx`;
}
