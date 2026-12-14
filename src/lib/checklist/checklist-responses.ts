import { addDays, format } from 'date-fns';
import { checklist, type ChecklistField, type ChecklistItem } from '@/data/checklist';
import type { OwnershipType } from '@/data/engagements';
import { PART_A_STEP_ID, partAFieldsFor } from '@/lib/checklist/part-a-sections';
import { PART_B_SECTION } from '@/lib/checklist/part-b-sections';
import { DIN_STATUS_OPTIONS } from '@/lib/checklist/din-verification';
import { expandDirectorSlotFields, withoutUnusedDirectorSlots } from '@/lib/incorporation/incorp-director-slots';
import { PRE15_MAX_OTHER_INTERESTS } from '@/lib/incorporation/other-company-interests';
import { isRepeatField, repeatEntries } from '@/lib/checklist/checklist-repeat';
import { COUNTRY_OPTIONS, INDIAN_STATE_OPTIONS } from '@/lib/incorporation/countries';
import {
  DIRECTOR_IDENTITY_PROOF_OPTIONS,
  DIRECTOR_RESIDENCE_PROOF_OPTIONS,
} from '@/lib/incorporation/director-proofs';
import {
  getPre1VisibleFields,
  parsePre1BoardResolutionDate,
  PRE1_GENDER_OPTIONS,
  PRE1_INDIA_RESIDENT_OPTIONS,
} from '@/lib/checklist/checklist-pre1-validation';
import {
  getPre6DirectorNameOptions,
  getPre6VisibleFields,
  PRE6_CLIENT_RESPONSE_FIELDS,
  PRE6_OCCUPATION_OPTIONS,
  PRE6_QUALIFICATION_OPTIONS,
  PRE6_UTILITY_BILL_OPTIONS,
} from '@/lib/checklist/checklist-pre6-validation';

/** MCA name approval is valid for 20 calendar days from the approval date. */
export const MCA_NAME_APPROVAL_VALIDITY_DAYS = 20;

export function computeMcaNameApprovalExpiryDate(approvalDate: string): string {
  const parsed = parsePre1BoardResolutionDate(approvalDate);
  if (!parsed) return '';
  return format(addDays(parsed, MCA_NAME_APPROVAL_VALIDITY_DAYS), 'yyyy-MM-dd');
}

/**
 * Helper copy for answers the incorporation documents print. They are not
 * step-submission requirements (in-flight engagements must keep moving); the
 * document pack lists them as missing inputs until they are filled.
 */
const NEEDED_FOR_DOCUMENTS = 'Needed before the incorporation documents can be generated.';

const toOptions = (options: readonly { value: string; label: string }[]) =>
  options.map(({ value, label }) => ({ value, label }));

/**
 * The same option list with some labels replaced. Part B (pre-13 to pre-16) uses
 * the wording of the MCA SPICe+ Part B form, while the shared lists keep their
 * labels because the generated documents print them. Stored values never change.
 */
const withLabels = (
  options: readonly { value: string; label: string }[],
  labels: Record<string, string>,
) => options.map(({ value, label }) => ({ value, label: labels[value] ?? label }));

/** Educational qualification as worded on the MCA SPICe+ Part B form. */
const PART_B_QUALIFICATION_OPTIONS = withLabels(PRE6_QUALIFICATION_OPTIONS, {
  'primary-education': 'Primary education',
  'secondary-education': 'Secondary education',
  'vocational-qualification': 'Vocational qualification',
  'bachelors-degree': "Bachelor's degree",
  'master-degree': "Master's degree",
  'doctorate-or-higher': 'Doctorate or higher',
});

/** Identity proof as worded on the MCA SPICe+ Part B form. */
const PART_B_IDENTITY_PROOF_OPTIONS = withLabels(DIRECTOR_IDENTITY_PROOF_OPTIONS, {
  aadhaar: 'Aadhaar',
  'driving-licence': 'Driving License',
  'voter-id': 'Voter Identity Card',
});

/** Structured client-input fields keyed by checklist item id (pre/post incorporation). */
/** `otherInterest{i}Company` … for one `pre-15` director entry (see `other-company-interests.ts`). */
function pre15OtherInterestFields(): ChecklistField[] {
  const showWhen = { field: 'hasOtherCompanyInterest', value: 'yes' };
  return Array.from({ length: PRE15_MAX_OTHER_INTERESTS }, (_, n) => {
    const i = n + 1;
    return [
      { id: `otherInterest${i}Company`, label: `Interest ${i} — Name`, type: 'text', showWhen },
      { id: `otherInterest${i}Cin`, label: `Interest ${i} — CIN/LLPIN/FCRN/Registration Number`, type: 'text', showWhen },
      { id: `otherInterest${i}Designation`, label: `Interest ${i} — Designation`, type: 'text', showWhen },
      { id: `otherInterest${i}From`, label: `Interest ${i} — from`, type: 'date', showWhen },
      { id: `otherInterest${i}To`, label: `Interest ${i} — to (if ended)`, type: 'date', showWhen },
    ] satisfies ChecklistField[];
  }).flat();
}

/**
 * Part A proposed directors: how many (2–4) and, per slot, the name, gender and
 * India residency the board resolution prints. Stored in the fixed
 * `director{n}*` slots the board resolution and the proposed-directors reader
 * already understand; slots 3 and 4 show only when the count asks for them.
 * The full director KYC is still captured per entry on `pre-15`, which is
 * seeded from these answers.
 */
function pre1ProposedDirectorFields(): ChecklistField[] {
  const section = 'Proposed Directors';
  const out: ChecklistField[] = [
    {
      id: 'directorCount',
      label: 'Proposed directors',
      type: 'segmented',
      section,
      options: [
        { value: '2', label: '2' },
        { value: '3', label: '3' },
        { value: '4', label: '4' },
      ],
      helperText: 'A private limited company needs at least two directors and a one person company one; at least one of them must live in India.',
      required: true,
      // The director cards and the CD-03 grid need the full width of the form.
      layout: 'full',
    },
  ];
  for (let n = 1; n <= 4; n += 1) {
    // CD-02: one card per director; a slot shows only when the cards reach it.
    const showWhen =
      n === 2
        ? { field: 'directorCount', value: '2', anyOf: ['3', '4'] }
        : n === 3
          ? { field: 'directorCount', value: '3', anyOf: ['4'] }
          : n === 4
            ? { field: 'directorCount', value: '4' }
            : undefined;
    const slot = (field: ChecklistField): ChecklistField => (showWhen ? { ...field, showWhen } : field);
    out.push(
      slot({ id: `director${n}FirstName`, label: `Director ${n} — first name`, type: 'text', section, required: true, layout: 'short' }),
      slot({ id: `director${n}MiddleName`, label: `Director ${n} — middle name (optional)`, type: 'text', section, required: false, layout: 'short' }),
      slot({ id: `director${n}LastName`, label: `Director ${n} — last name`, type: 'text', section, required: true, layout: 'short' }),
      slot({
        id: `director${n}Gender`,
        label: `Director ${n} — gender`,
        type: 'segmented',
        section,
        options: [...PRE1_GENDER_OPTIONS],
        required: true,
      }),
      slot({
        id: `director${n}IndiaResident`,
        label: `Director ${n} — resident of India?`,
        type: 'segmented',
        section,
        options: [...PRE1_INDIA_RESIDENT_OPTIONS],
        required: true,
      }),
    );
  }
  return out;
}

/**
 * SA-01: every application the firm files with MCA records its acknowledgement number (SRN), with
 * one label for all of them. The step cannot be completed while it is empty, and the number shows
 * on the step card and in exports.
 */
export const SRN_FIELD_ID = 'acknowledgementNumber';
export const SRN_LABEL = 'Acknowledgement number (SRN)';
function srnField(section: string): ChecklistField {
  return {
    id: SRN_FIELD_ID,
    label: SRN_LABEL,
    type: 'text',
    section,
    filledBy: 'intern',
    required: true,
    placeholder: 'e.g. AB1234567',
    helperText: 'The Service Request Number on the MCA acknowledgement of this filing.',
  };
}
/**
 * The steps that file an application: RUN / SPICe+ Part A, SPICe+ Part B, ADT-1 and INC-20A. The
 * other filings (FC-GPR on post-7, MGT-4/5/6 on post-8, INC-22 on post-11) already had a required
 * SRN field of their own; they keep those ids, so stored answers stay where they are, and take
 * the same label.
 */
export const SRN_STEP_IDS: ReadonlySet<string> = new Set(['pre-4', 'pre-10', 'post-2', 'post-6']);

/**
 * The DSC a portal registers for the company's authorised signatory (EPFO on PF, ICEGATE). Its
 * holder may not be a director, so the step asks whose DSC it is and when it expires; the date
 * goes on the compliance calendar (src/lib/expiries/seed.ts).
 */
function signatoryDscFields(section: string, portal: string): ChecklistField[] {
  return [
    {
      id: 'signatoryDscHolderName',
      label: `Authorised signatory whose DSC is registered on ${portal}`,
      type: 'text',
      section,
      required: false,
    },
    {
      id: 'signatoryDscExpiryDate',
      label: 'That DSC is valid until',
      type: 'date',
      section,
      required: false,
    },
  ];
}

export const CLIENT_RESPONSE_FIELDS: Record<string, ChecklistField[]> = {
  // Part A, in the order the client is asked (owner's list, 2026-11-02):
  // business description, the two proposed names, the foreign entity with its
  // certificate of incorporation, the proposed directors, the proposed share
  // capital, and the person who signs the board resolution with their KYC.
  // The NIC codes are the project lead's (lead-only, hidden from the client).
  // Answers that were asked before (registration number, trademark, company
  // mail and mobile, signatory gender, driving licence, utility bill, board
  // resolution date) are no longer shown; stored values stay in the row and
  // every reader treats them as optional.
  'pre-1': [
    {
      id: 'businessDescription',
      label:
        'Brief description of the business and operations to be carried out by the entity in India. (One Text Box – up to 100 words)',
      type: 'textarea',
      section: 'Business Description',
      maxWords: 100,
      required: true,
    },
    {
      id: 'proposedName1',
      label: 'Proposed name 1',
      type: 'text',
      section: 'Proposed Company Names',
      placeholder: 'e.g. ABC India Private Limited',
      validationHint: 'Must end with "Private Limited"',
      required: true,
    },
    {
      id: 'proposedName2',
      label: 'Proposed name 2',
      type: 'text',
      section: 'Proposed Company Names',
      placeholder: 'e.g. ABC India Private Limited',
      validationHint: 'Must end with "Private Limited"',
      required: true,
    },
    {
      id: 'parentEntityName',
      label: 'Name of the foreign entity',
      type: 'text',
      section: 'Foreign Entity Details',
      required: true,
    },
    {
      id: 'parentEntityAddress',
      label: 'Foreign entity address',
      type: 'textarea',
      section: 'Foreign Entity Details',
      required: true,
    },
    {
      id: 'parentEntityCountry',
      label: 'Country of incorporation',
      type: 'select',
      section: 'Foreign Entity Details',
      options: toOptions(COUNTRY_OPTIONS),
      helperText: 'Printed on the board resolution and the authorisation and acceptance letters.',
      required: true,
    },
    {
      id: 'parentEntityState',
      label: 'State of incorporation',
      type: 'text',
      section: 'Foreign Entity Details',
      placeholder: 'e.g. Delaware',
      helperText: 'Leave blank when the country has no states or provinces.',
    },
    {
      id: 'certificateOfIncorporationUrl',
      label: 'Certificate of Incorporation (COI) of the foreign entity',
      type: 'file',
      section: 'Foreign Entity Details',
      accept: '.pdf,image/*',
      required: true,
    },
    ...pre1ProposedDirectorFields(),
    {
      id: 'authorisedShareCapital',
      label: 'Authorized Share Capital (INR) (ex: 10,00,000)',
      type: 'text',
      section: 'Proposed Share Capital Structure',
      placeholder: '10,00,000',
      helperText:
        'The most share capital the company may issue, written in its memorandum. Government fees depend on it. ₹10,00,000 is usual.',
      required: true,
    },
    {
      id: 'paidUpShareCapital',
      label: 'Paid-up Share Capital (INR) (ex: 1,00,000)',
      type: 'text',
      section: 'Proposed Share Capital Structure',
      placeholder: '1,00,000',
      helperText: 'The money the shareholders pay in for their shares at the start. It cannot be more than the authorised capital.',
      required: true,
    },
    {
      id: 'nominalValuePerEquityShare',
      label: 'Nominal Value of Each Equity Share (ex: INR 10)',
      type: 'text',
      section: 'Proposed Share Capital Structure',
      placeholder: '10',
      helperText: 'The face value of one share. ₹10 is usual, so ₹1,00,000 paid up is 10,000 shares.',
      required: true,
    },
    {
      id: 'signatoryFirstName',
      label: 'First name',
      type: 'text',
      section: 'Person Signing the Board Resolution',
      required: true,
    },
    {
      id: 'signatoryMiddleName',
      label: 'Middle name (optional)',
      type: 'text',
      section: 'Person Signing the Board Resolution',
      required: false,
    },
    {
      id: 'signatoryLastName',
      label: 'Last name',
      type: 'text',
      section: 'Person Signing the Board Resolution',
      required: true,
    },
    {
      id: 'signatoryDesignation',
      label: 'Designation',
      type: 'text',
      section: 'Person Signing the Board Resolution',
      placeholder: 'e.g. Director',
      required: true,
    },
    {
      // The client gives the date (owner, 2026-11-05); the project lead only reads it.
      id: 'boardResolutionDate',
      label: 'Date of Board Resolution',
      type: 'date',
      section: 'Person Signing the Board Resolution',
      placeholder: 'YYYY-MM-DD',
      helperText: "Date the parent entity's board passed the resolution to incorporate the Indian company.",
      required: true,
    },
    {
      // Stored under the old passport key so uploads made before 2026-11-02 still resolve.
      id: 'passportUrl',
      label: 'KYC of the person signing (passport copy, optional)',
      type: 'file',
      section: 'Person Signing the Board Resolution',
      accept: '.pdf,image/*',
      required: false,
    },
    {
      id: 'nicCode',
      label: 'Main NIC code',
      type: 'text',
      section: 'NIC Codes',
      placeholder: 'e.g. 62011',
      helperText: '5-digit NIC-2008 code filed with SPICe+ (main division of industrial activity).',
      required: true,
      layout: 'short',
    },
    {
      // Derived from `nicCode` — filled in by the form, never typed. Stored so
      // the record, the lead's review and any later document read one value.
      id: 'nicBusinessType',
      label: 'Business type',
      type: 'text',
      section: 'NIC Codes',
      helperText: 'Filled in from the NIC code.',
      layout: 'full',
    },
    {
      // Not `nicCodes`: that is an older free-text key the board resolution
      // still reads (`resolveNicCodesClause`).
      id: 'additionalNicCodes',
      label: 'Additional NIC codes',
      type: 'repeat',
      section: 'NIC Codes',
      entryLabel: 'NIC code',
      minEntries: 0,
      maxEntries: 9,
      emptyLabel: 'No additional NIC codes.',
      entryFields: [
        {
          id: 'code',
          label: 'NIC code',
          type: 'text',
          placeholder: 'e.g. 62020',
          required: true,
          layout: 'short',
        },
        {
          // Derived from the entry's code, like `nicBusinessType`.
          id: 'businessType',
          label: 'Business type',
          type: 'text',
          helperText: 'Filled in from the NIC code.',
          layout: 'full',
        },
      ],
    },
  ],
  'pre-2': [
    {
      id: 'boardResolutionDraftGeneratedAt',
      label: 'Draft generated on',
      type: 'date',
      section: 'Board Resolution',
      filledBy: 'intern',
    },
    {
      id: 'boardResolutionSharedAt',
      label: 'Shared with client on',
      type: 'date',
      section: 'Board Resolution',
      filledBy: 'intern',
    },
    {
      id: 'boardResolutionWorkflowNotes',
      label: 'Draft/review notes (optional)',
      required: false,
      type: 'textarea',
      section: 'Board Resolution',
      filledBy: 'intern',
      placeholder: 'Edits made, release comments, or client instructions…',
    },
  ],
  'pre-3': [

    {
      id: 'signedBoardResolutionUrl',
      label: 'Signed board resolution',
      type: 'file',
      section: 'Signed Board Resolution',
      accept: '.pdf,.docx,image/*',
      required: true,
    },
  ],
  'pre-4': [
    srnField('Filing acknowledgement'),
    {
      id: 'nameApplicationAcknowledgementUrl',
      label: 'ROC name application acknowledgement',
      type: 'file',
      section: 'Filing acknowledgement',
      accept: '.pdf,image/*',
      filledBy: 'intern',
      required: true,
    },
    {
      id: 'nameApplicationFilingNotes',
      label: 'Filing notes (optional)',
      required: false,
      type: 'textarea',
      section: 'Filing acknowledgement',
      filledBy: 'intern',
      placeholder: 'Filing reference or remarks for the client…',
    },
  ],
  'pre-5': [
    {
      id: 'approvedCompanyName',
      label: 'Approved company name',
      type: 'text',
      section: 'Name Approval',
      filledBy: 'intern',
      required: true,
    },
    {
      id: 'nameApprovalDate',
      label: 'Name approval date',
      type: 'date',
      section: 'Name Approval',
      filledBy: 'intern',
      required: true,
    },
    {
      id: 'nameApprovalExpiryDate',
      label: 'Name approval expiry date',
      type: 'date',
      section: 'Name Approval',
      filledBy: 'intern',
      required: true,
      helperText: `Valid for ${MCA_NAME_APPROVAL_VALIDITY_DAYS} days from the approval date. Calculated for you; the project lead, manager or admin can change it.`,
    },
    {
      id: 'mcaApprovalLetterUrl',
      label: 'MCA name approval letter',
      type: 'file',
      section: 'Name Approval',
      accept: '.pdf,image/*',
      filledBy: 'intern',
      required: true,
    },
  ],
  'pre-6': PRE6_CLIENT_RESPONSE_FIELDS,
  'pre-7': expandDirectorSlotFields([
    {
      id: 'kycReviewStatus',
      label: 'Know Your Customer (KYC) review status',
      type: 'select',
      section: 'KYC review',
      filledBy: 'intern',
      options: [
        { value: 'approved', label: 'Approved' },
        { value: 'corrections-requested', label: 'Corrections Requested' },
      ],
      required: true,
    },
    {
      id: 'kycReviewNotes',
      label: 'Know Your Customer (KYC) review notes / correction requests',
      type: 'textarea',
      section: 'KYC review',
      filledBy: 'intern',
      required: true,
      placeholder: 'Mention any corrections requested from the client.',
    },
    {
      id: 'nrDirectorDscSuccessMessageUrl',
      label: 'Digital Signature Certificate (DSC) success message - Non-resident Director',
      type: 'file',
      section: 'DSC creation (eMudhra)',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: true,
    },
    // The new DSC's expiry goes on every role's compliance calendar (src/lib/expiries/seed.ts).
    {
      id: 'nrDirectorDscExpiryDate',
      label: 'DSC expiry date - Non-resident Director',
      type: 'date',
      section: 'DSC creation (eMudhra)',
      filledBy: 'intern',
      required: true,
      helperText: 'The "valid to" date on the new DSC. It is shown on the compliance calendar.',
    },
    {
      id: 'residentDirectorDscSuccessMessageUrl',
      label: 'Digital Signature Certificate (DSC) success message - Resident Director',
      type: 'file',
      section: 'DSC creation (eMudhra)',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'residentDirectorDscExpiryDate',
      label: 'DSC expiry date - Resident Director',
      type: 'date',
      section: 'DSC creation (eMudhra)',
      filledBy: 'intern',
      required: true,
      helperText: 'The "valid to" date on the new DSC. It is shown on the compliance calendar.',
    },
    // The draft documents themselves are listed and downloaded on the document
    // pack page; this section keeps only what they print (date, place, witness).
    {
      id: 'incorpDocsSigningDate',
      label: 'Date of signing (printed on the drafts; blank = the day they are generated)',
      type: 'date',
      section: 'Draft Incorporation Docs',
      filledBy: 'intern',
    },
    {
      id: 'incorpDocsSigningPlace',
      label: 'Place of signing for resident directors (blank = India)',
      type: 'text',
      section: 'Draft Incorporation Docs',
      filledBy: 'intern',
      placeholder: 'e.g. Hyderabad',
    },
    {
      id: 'subscriptionWitnessName',
      label: 'Witness to the subscribers — name (MOA / AOA subscription sheets)',
      type: 'text',
      section: 'Draft Incorporation Docs',
      filledBy: 'intern',
      placeholder: 'Usually the firm’s CA / CS',
    },
    {
      id: 'subscriptionWitnessAddress',
      label: 'Witness — address',
      type: 'textarea',
      section: 'Draft Incorporation Docs',
      filledBy: 'intern',
    },
    {
      id: 'subscriptionWitnessOccupation',
      label: 'Witness — occupation',
      type: 'text',
      section: 'Draft Incorporation Docs',
      filledBy: 'intern',
      placeholder: 'e.g. Practising Chartered Accountant',
    },
    {
      id: 'subscriptionWitnessMembershipNumber',
      label: 'Witness — membership number (optional)',
      required: false,
      type: 'text',
      section: 'Draft Incorporation Docs',
      filledBy: 'intern',
    },
    {
      id: 'otherAttachment1Url',
      label: 'Other attachment 1',
      type: 'file',
      section: 'Other attachments (optional)',
      filledBy: 'intern',
      accept: '.pdf,image/*',
    },
    {
      id: 'otherAttachment2Url',
      label: 'Other attachment 2',
      type: 'file',
      section: 'Other attachments (optional)',
      filledBy: 'intern',
      accept: '.pdf,image/*',
    },
    {
      id: 'otherAttachment3Url',
      label: 'Other attachment 3',
      type: 'file',
      section: 'Other attachments (optional)',
      filledBy: 'intern',
      accept: '.pdf,image/*',
    },
  ]),
  'pre-8': expandDirectorSlotFields([
    {
      id: 'nrDirectorPassportSignedUrl',
      label: 'Passport - Non-resident Director (self-signed)',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'residentDirectorPassportSignedUrl',
      label: 'Passport - Resident Director (self-signed)',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'nrDirectorDrivingLicenceSignedUrl',
      label: 'Driving Licence - Non-resident Director (self-signed)',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'residentDirectorDrivingLicenceSignedUrl',
      label: 'Driving Licence - Resident Director (self-signed)',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'nrDirectorUtilityBillSignedUrl',
      label: 'Utility Bill - Non-resident Director (self-signed)',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'residentDirectorUtilityBillSignedUrl',
      label: 'Utility Bill - Resident Director (self-signed)',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'nrDirectorDir2SignedUrl',
      label: 'DIR-2 - Non-resident Director (self-signed)',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'residentDirectorDir2SignedUrl',
      label: 'DIR-2 - Resident Director (self-signed)',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'nrDirectorDir8SignedUrl',
      label: 'DIR-8 - Non-resident Director (self-signed)',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'residentDirectorDir8SignedUrl',
      label: 'DIR-8 - Resident Director (self-signed)',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'nrDirectorInc9SignedUrl',
      label: 'INC-9 - Non-resident Director (self-signed)',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'residentDirectorInc9SignedUrl',
      label: 'INC-9 - Resident Director (self-signed)',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'nrDirectorPanUndertakingSignedUrl',
      label: 'Permanent Account Number (PAN) undertaking - Non-resident Director (if applicable)',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
    },
    {
      id: 'nrDirectorIdAddressDeclarationSignedUrl',
      label: 'ID & Address Declaration - Non-resident Director (if applicable)',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
    },
    {
      id: 'nrDirectorDepositDeclarationSignedUrl',
      label: 'Deposit Declaration - Non-resident Director (if applicable)',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
    },
    {
      id: 'residentDirectorIdAddressDeclarationSignedUrl',
      label: 'ID & Address Declaration - Resident Director (if applicable)',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
    },
    {
      id: 'residentDirectorDepositDeclarationSignedUrl',
      label: 'Deposit Declaration - Resident Director (if applicable)',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
    },
    {
      // One letter per director resident outside India (owner, 11 November 2026).
      id: 'nrDirectorAuthorisationLetterSignedUrl',
      label: 'Authorisation Letter - Non-resident Director',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'acceptanceLetterSignedUrl',
      label: 'Acceptance Letter',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'boardResolutionSignedForIncorpUrl',
      label: 'Board Resolution',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'moaSubscriptionSheetSignedUrl',
      label: 'INC-33 — MOA (Memorandum of Association) Subscription Sheet',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'aoaSubscriptionSheetSignedUrl',
      label: 'INC-34 — AOA (Articles of Association) Subscription Sheet',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'agileProSSignedUrl',
      label: 'INC-35 — AGILE-PRO-S (signed)',
      type: 'file',
      section: 'Signed Documents',
      accept: '.pdf,image/*',
      required: true,
      helperText: 'GSTIN, EPFO, ESIC, profession tax, bank account and shops & establishment registrations, signed by the director.',
    },
  ]),
  'pre-13': [
    {
      id: 'equityShares',
      label: 'Equity share capital',
      type: 'segmented',
      section: PART_B_SECTION.equityCapital,
      options: [...PRE1_INDIA_RESIDENT_OPTIONS],
      helperText: 'Select at least one share class.',
      required: true,
    },
    {
      id: 'equityQuantity',
      label: 'Number of equity shares',
      type: 'text',
      section: PART_B_SECTION.equityCapital,
      placeholder: 'e.g. 10000',
      required: true,
      showWhen: { field: 'equityShares', value: 'yes' },
      layout: 'short',
    },
    {
      id: 'equityNominalValue',
      label: 'Nominal amount per share (in INR)',
      type: 'text',
      section: PART_B_SECTION.equityCapital,
      placeholder: 'e.g. 10',
      required: true,
      showWhen: { field: 'equityShares', value: 'yes' },
      layout: 'short',
    },
    {
      // Derived: quantity × nominal value. Filled in by the form, never typed.
      id: 'equityTotal',
      label: 'Total amount (in INR)',
      type: 'text',
      section: PART_B_SECTION.equityCapital,
      helperText: 'Shares × nominal value.',
      showWhen: { field: 'equityShares', value: 'yes' },
      layout: 'full',
    },
    {
      id: 'preferenceShares',
      label: 'Preference share capital',
      type: 'segmented',
      section: PART_B_SECTION.preferenceCapital,
      options: [...PRE1_INDIA_RESIDENT_OPTIONS],
      required: true,
    },
    {
      id: 'preferenceQuantity',
      label: 'Number of preference shares',
      type: 'text',
      section: PART_B_SECTION.preferenceCapital,
      placeholder: 'e.g. 1000',
      required: true,
      showWhen: { field: 'preferenceShares', value: 'yes' },
      layout: 'short',
    },
    {
      id: 'preferenceNominalValue',
      label: 'Nominal amount per share (in INR)',
      type: 'text',
      section: PART_B_SECTION.preferenceCapital,
      placeholder: 'e.g. 100',
      required: true,
      showWhen: { field: 'preferenceShares', value: 'yes' },
      layout: 'short',
    },
    {
      id: 'preferenceTotal',
      label: 'Total amount (in INR)',
      type: 'text',
      section: PART_B_SECTION.preferenceCapital,
      helperText: 'Shares × nominal value.',
      showWhen: { field: 'preferenceShares', value: 'yes' },
      layout: 'full',
    },
  ],
  'pre-14': [
    {
      id: 'registeredOfficeCompleteAddress',
      label: 'Correspondence Address (Line 1, Line 2, Pin code, Area/Locality, City, District)',
      type: 'textarea',
      section: PART_B_SECTION.correspondenceAddress,
      required: true,
    },
    {
      id: 'registeredOfficeState',
      label: 'State/UT',
      type: 'select',
      section: PART_B_SECTION.correspondenceAddress,
      options: toOptions(INDIAN_STATE_OPTIONS),
      helperText: `Printed in clause II of the memorandum. ${NEEDED_FOR_DOCUMENTS}`,
    },
    {
      id: 'registeredOfficeNocUrl',
      label: 'Proof of Office address along with NOC, if applicable (Conveyance / Lease deed / Rent Agreement along with rent receipts)',
      type: 'file',
      section: PART_B_SECTION.officeProof,
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'registeredOfficeUtilityBillType',
      label: 'Utility bill type',
      type: 'select',
      section: PART_B_SECTION.officeProof,
      options: [...PRE6_UTILITY_BILL_OPTIONS],
      required: true,
    },
    {
      id: 'registeredOfficeUtilityBillNumber',
      label: 'Utility bill number',
      type: 'text',
      section: PART_B_SECTION.officeProof,
      required: true,
    },
    {
      id: 'registeredOfficeUtilityBillCopyUrl',
      label: 'Copy of the utility bills (not older than two months)',
      type: 'file',
      section: PART_B_SECTION.officeProof,
      accept: '.pdf,image/*',
      required: true,
    },
  ],
  'pre-15': [
    {
      id: 'directors',
      label: 'Particulars of Subscriber(s) cum Directors/Director of the Company',
      type: 'repeat',
      section: PART_B_SECTION.directors,
      entryLabel: 'Director',
      minEntries: 2,
      maxEntries: 15,
      helperText:
        'At least two directors, at least one of them resident in India. The KYC captured here feeds DIR-2, DIR-8, INC-9 and the DSC application.',
      required: true,
      entryFields: [
        // 7A(i) / 7D(i) Basic details, in the order of the MCA SPICe+ Part B form.
        // DR-01: ask first; with no DIN the director gets one through SPICe+. A blank answer on an
        // older project reads as "yes", so its typed DIN stays on screen.
        {
          id: 'hasDin',
          label: 'Whether the director has a valid DIN',
          type: 'segmented',
          options: [...PRE1_INDIA_RESIDENT_OPTIONS],
        },
        { id: 'din', label: 'Director Identification Number (DIN)', type: 'text', showWhen: { field: 'hasDin', value: 'yes', anyOf: ['yes', ''] } },
        {
          id: 'dinStatus',
          label: 'DIN check against MCA director master data',
          type: 'select',
          options: [...DIN_STATUS_OPTIONS],
          helperText: 'The project lead compares the name, father’s name and date of birth on the MCA portal and records the result.',
          showWhen: { field: 'hasDin', value: 'yes', anyOf: ['yes', ''] },
        },
        {
          id: 'dinMismatchNote',
          label: 'Details that differ from MCA',
          type: 'text',
          placeholder: 'e.g. Date of birth: MCA shows 06/07/1973',
          showWhen: { field: 'dinStatus', value: 'mismatch' },
        },
        {
          id: 'dinProofUrl',
          label: 'Screenshot of the MCA check',
          type: 'file',
          accept: '.pdf,image/*',
          showWhen: { field: 'hasDin', value: 'yes', anyOf: ['yes', ''] },
        },
        { id: 'firstName', label: 'First Name', type: 'text', required: true },
        { id: 'middleName', label: 'Middle Name', type: 'text' },
        { id: 'lastName', label: 'Surname', type: 'text', required: true },
        { id: 'fatherName', label: "Father's name (First Name, Middle Name, Surname)", type: 'text', required: true },
        { id: 'gender', label: 'Gender', type: 'segmented', options: [...PRE1_GENDER_OPTIONS], required: true },
        { id: 'dob', label: 'Date of Birth (DD/MM/YYYY)', type: 'date', required: true },
        {
          id: 'nationality',
          label: 'Nationality',
          type: 'select',
          options: toOptions(COUNTRY_OPTIONS),
          helperText: `Printed on DIR-2, the PAN undertaking and the subscription sheets. Blank = India for a resident. ${NEEDED_FOR_DOCUMENTS}`,
        },
        {
          id: 'indiaResident',
          label: 'Whether resident in India',
          type: 'segmented',
          options: [...PRE1_INDIA_RESIDENT_OPTIONS],
          required: true,
        },
        {
          id: 'occupationType',
          label: 'Occupation type',
          type: 'select',
          options: [...PRE6_OCCUPATION_OPTIONS],
          required: true,
        },
        {
          id: 'highestEducationalQualification',
          label: 'Educational Qualification',
          type: 'select',
          options: PART_B_QUALIFICATION_OPTIONS,
          required: true,
        },
        { id: 'mobileNumber', label: 'Mobile No (with country code)', type: 'text', required: true },
        { id: 'personalMailId', label: 'email ID', type: 'text', required: true },
        { id: 'officialMailId', label: 'Official email ID', type: 'text' },
        // Resident: Aadhaar + PAN. Non-resident: passport (+ driving licence).
        { id: 'aadhaarNumber', label: 'Aadhaar number', type: 'text', required: true, showWhen: { field: 'indiaResident', value: 'yes' } },
        { id: 'aadhaarCopyUrl', label: 'Copy of Aadhaar card', type: 'file', required: true, showWhen: { field: 'indiaResident', value: 'yes' } },
        { id: 'panNumber', label: 'Income tax-PAN', type: 'text', required: true, showWhen: { field: 'indiaResident', value: 'yes' } },
        { id: 'panCopyUrl', label: 'Copy of PAN card', type: 'file', required: true, showWhen: { field: 'indiaResident', value: 'yes' } },
        { id: 'passportNumber', label: 'Passport number', type: 'text', required: true, showWhen: { field: 'indiaResident', value: 'no' } },
        { id: 'passportCopyUrl', label: 'Copy of passport', type: 'file', required: true, showWhen: { field: 'indiaResident', value: 'no' } },
        { id: 'drivingLicenceNumber', label: 'Driving licence number', type: 'text', showWhen: { field: 'indiaResident', value: 'no' } },
        { id: 'drivingLicenceCopyUrl', label: 'Copy of driving licence', type: 'file', showWhen: { field: 'indiaResident', value: 'no' } },
        {
          id: 'notaryApostilleMethod',
          label: 'How will notary and apostille be completed?',
          type: 'segmented',
          options: [
            { value: 'self', label: 'Self' },
            { value: 'consultant', label: 'Consultant' },
          ],
          required: true,
          showWhen: { field: 'indiaResident', value: 'no' },
        },
        {
          id: 'signingPlace',
          label: 'Place of signing the incorporation documents (city, country)',
          type: 'text',
          placeholder: 'e.g. Austin, United States of America',
          showWhen: { field: 'indiaResident', value: 'no' },
          helperText: NEEDED_FOR_DOCUMENTS,
        },
        {
          id: 'identityProofType',
          label: 'Identity Proof',
          type: 'select',
          options: PART_B_IDENTITY_PROOF_OPTIONS,
          helperText: 'Blank = Aadhaar card for a resident, passport for a non-resident.',
        },
        {
          id: 'residenceProofType',
          label: 'Residential Proof',
          type: 'select',
          options: toOptions(DIRECTOR_RESIDENCE_PROOF_OPTIONS),
          showWhen: { field: 'indiaResident', value: 'no' },
          helperText: NEEDED_FOR_DOCUMENTS,
        },
        {
          id: 'residenceProofOther',
          label: 'Residential Proof — document name',
          type: 'text',
          showWhen: { field: 'residenceProofType', value: 'other' },
        },
        // Address proof.
        {
          id: 'utilityBillType',
          label: 'Utility bill type',
          type: 'select',
          options: [...PRE6_UTILITY_BILL_OPTIONS],
          required: true,
        },
        { id: 'utilityBillNumber', label: 'Utility bill number', type: 'text', required: true },
        { id: 'utilityBillAddress', label: 'Address as per utility bill', type: 'textarea', required: true },
        { id: 'utilityBillCopyUrl', label: 'Copy of utility bill', type: 'file', required: true },
        { id: 'recentPhotographUrl', label: 'Recent passport-size photograph', type: 'file', required: true },
        // Existing interests (INC-9 / DIR-8 disclosure).
        {
          id: 'hasOtherCompanyInterest',
          label: 'Whether the director has interest in other entities (7A(ii))',
          type: 'segmented',
          options: [...PRE1_INDIA_RESIDENT_OPTIONS],
          required: true,
        },
        {
          id: 'otherCompanyInterestDetails',
          label: 'Entities in which the director has interest — Name, CIN/LLPIN/FCRN/Registration Number, Designation, Percentage of Shareholding, dates',
          type: 'textarea',
          required: true,
          showWhen: { field: 'hasOtherCompanyInterest', value: 'yes' },
        },
        // Structured copies for the DIR-8 table and the DIR-2 count (up to three).
        ...pre15OtherInterestFields(),
        {
          id: 'csMembershipOrCopNumber',
          label: 'CS membership no. / COP no., if any (printed on DIR-2)',
          type: 'text',
        },
        // Not on the MCA form: the DSC application needs these.
        { id: 'hasDsc', label: 'Has a valid DSC token?', type: 'segmented', options: [...PRE1_INDIA_RESIDENT_OPTIONS] },
        {
          id: 'dscExpiryDate',
          label: 'DSC token expiry date',
          type: 'date',
          required: true,
          showWhen: { field: 'hasDsc', value: 'yes' },
        },
        {
          id: 'dscAvailabilitySlots',
          label: 'Two 30-minute slots for the DSC video verification',
          type: 'text',
          showWhen: { field: 'hasDsc', value: 'no' },
        },
      ],
    },
  ],
  'pre-16': [
    {
      id: 'subscribers',
      label: 'First subscriber(s) to MOA',
      type: 'repeat',
      section: PART_B_SECTION.subscribers,
      entryLabel: 'Subscriber',
      minEntries: 0,
      maxEntries: 50,
      emptyLabel:
        'No subscribers listed — submit as is only when the parent company is the sole subscriber.',
      helperText:
        'Add every person or entity subscribing to the memorandum, including proposed directors who subscribe, with the shares each takes.',
      entryFields: [
        {
          id: 'type',
          label: 'Subscriber type',
          type: 'segmented',
          options: [
            { value: 'individual', label: 'Individual' },
            { value: 'non-individual', label: 'Non-individual' },
          ],
          required: true,
        },
        {
          // SB-03: an individual holds shares in their own name or as a nominee.
          id: 'holding',
          label: 'Shareholder or nominee shareholder',
          type: 'segmented',
          options: [
            { value: 'shareholder', label: 'Shareholder' },
            { value: 'nominee', label: 'Nominee shareholder' },
          ],
          required: true,
          showWhen: { field: 'type', value: 'individual' },
        },
        {
          // MCA 6A(i) calls this the category of the entity.
          id: 'entityType',
          label: 'Category',
          type: 'segmented',
          options: [
            { value: 'body-corporate', label: 'Body Corporate' },
            { value: 'llp', label: 'LLP' },
          ],
          required: true,
          showWhen: { field: 'type', value: 'non-individual' },
        },
        {
          // SB-03 and MCA 6A(i): a body corporate is an Indian company (CIN) or a company
          // incorporated outside India (its unique identification number). An LLP is not
          // asked this question; it gives its LLPIN instead.
          id: 'bodyCorporateOrigin',
          label: 'Domestic company or foreign company',
          type: 'segmented',
          options: [
            { value: 'domestic', label: 'Domestic company' },
            { value: 'foreign', label: 'Foreign company' },
          ],
          required: true,
          showWhen: { field: 'entityType', value: 'body-corporate' },
        },
        {
          id: 'name',
          label: 'Subscriber name (First Name, Middle Name, Surname)',
          type: 'text',
          required: true,
          labelWhen: [
            { field: 'entityType', value: 'body-corporate', label: 'Name of the body corporate' },
            { field: 'entityType', value: 'llp', label: 'Name of the LLP' },
          ],
        },
        {
          id: 'cin',
          label: 'Corporate identity number (CIN)',
          type: 'text',
          placeholder: 'U72900KA2026PTC123456',
          required: true,
          showWhen: { field: 'bodyCorporateOrigin', value: 'domestic' },
          layout: 'short',
        },
        {
          // The id stays foreignRegistrationNumber so that answers already stored keep working;
          // the owner asked on 11 November 2026 for the question to read as the UIN.
          id: 'foreignRegistrationNumber',
          label: 'Unique Identification Number (UIN)',
          helperText: 'The unique identification number of the foreign company.',
          type: 'text',
          required: true,
          showWhen: { field: 'bodyCorporateOrigin', value: 'foreign' },
          layout: 'short',
        },
        {
          id: 'address',
          label: 'Registered office address or Principal place of business',
          type: 'textarea',
          required: true,
          showWhen: { field: 'entityType', value: 'body-corporate' },
        },
        {
          // SB-03 (owner, 11 November 2026): an LLP is asked nothing beyond the name, shares and
          // value, so this question shows for a body corporate only. The LLPIN question was removed
          // for the same reason; an LLPIN stored on an older project is no longer read.
          id: 'authorisedPerson',
          label: 'Name of the person authorized by the entity (6A(ii))',
          type: 'text',
          required: true,
          showWhen: { field: 'entityType', value: 'body-corporate' },
        },
        { id: 'shares', label: 'Number of equity shares', type: 'text', required: true, layout: 'short' },
        { id: 'shareValue', label: 'Total amount (in INR)', type: 'text', required: true, layout: 'short' },
      ],
    },
    {
      id: 'shareholderAuthorizedPerson',
      label: 'Authorised person subscribing on behalf of the parent entity (INC-35)',
      type: 'text',
      section: PART_B_SECTION.agileNominee,
      helperText: 'Dependent companies only — the parent’s representative who signs the subscription.',
    },
    {
      id: 'shareholderNominee',
      label: 'Nominee shareholder of one share (INC-35)',
      type: 'text',
      section: PART_B_SECTION.agileNominee,
      helperText: 'The individual holding one share as nominee where the parent is the sole subscriber.',
    },
  ],
  'pre-9': [
    {
      id: 'spicePartBApplicationReview',
      label: 'Application review notes',
      type: 'textarea',
      section: 'SPICe+ Confirmation',
      helperText: 'Summarize your review of the shared SPICe+ Part B application.',
      required: true,
    },
    {
      id: 'spicePartBConfirmation',
      label: 'Confirmation',
      type: 'select',
      section: 'SPICe+ Confirmation',
      options: [
        { value: 'confirmed', label: 'Confirmed — proceed to filing' },
        { value: 'changes-recommended', label: 'Changes recommended' },
      ],
      required: true,
    },
    {
      id: 'spicePartBRecommendedChanges',
      label: 'Recommended changes',
      type: 'textarea',
      section: 'SPICe+ Confirmation',
      showWhen: { field: 'spicePartBConfirmation', value: 'changes-recommended' },
      required: true,
    },
  ],
  'pre-10': [
    srnField('Filing completion'),
    {
      id: 'spicePartBAndAgileFiledNotes',
      label: 'SPICe+ Part B and AGILE-PRO-S filing note',
      type: 'textarea',
      section: 'Filing completion',
      filledBy: 'intern',
      required: true,
      helperText: 'Mention that SPICe+ Part B and AGILE-PRO-S were filled and submitted.',
    },
  ],
  // Every MCA Remarks field is optional: a SPICe+ form that MCA approves the first time has
  // no remarks, no clarification and no resubmission (owner, 2026-12-14).
  'pre-11': [
    {
      id: 'rocObservationReceivedOn',
      label: 'ROC observation received on',
      type: 'date',
      section: 'MCA Remarks',
      filledBy: 'intern',
      required: false,
      helperText: 'The date MCA marked the form for resubmission. Leave blank if MCA approved it without remarks.',
    },
    {
      id: 'mcaRemarksSummary',
      label: 'MCA remarks summary',
      type: 'textarea',
      section: 'MCA Remarks',
      filledBy: 'intern',
      required: false,
    },
    {
      id: 'clientInformationRequested',
      label: 'Client information or documents requested',
      type: 'textarea',
      section: 'MCA Remarks',
      filledBy: 'intern',
      required: false,
      helperText: 'Leave blank if no client input was needed.',
    },
    {
      id: 'clarificationLetterUrl',
      label: 'Clarification letter',
      type: 'file',
      section: 'MCA Remarks',
      filledBy: 'intern',
      required: false,
      accept: '.pdf,image/*',
    },
    {
      id: 'mcaResubmittedOn',
      label: 'Resubmitted to MCA on',
      type: 'date',
      section: 'MCA Remarks',
      filledBy: 'intern',
      required: false,
    },
    {
      id: 'resubmissionNotes',
      label: 'Resubmission notes',
      type: 'textarea',
      section: 'MCA Remarks',
      filledBy: 'intern',
      required: false,
    },
  ],
  'pre-12': [
    {
      id: 'incorporatedCompanyName',
      label: 'Company Name',
      type: 'text',
      section: 'MCA Approval',
      filledBy: 'intern',
      required: true,
      helperText:
        'The legal name of the company as approved and registered with the Ministry of Corporate Affairs (MCA). This name will appear on all statutory registrations and official documents.',
    },
    {
      id: 'dateOfIncorporation',
      label: 'Date of Incorporation',
      type: 'date',
      section: 'MCA Approval',
      filledBy: 'intern',
      required: true,
    },
    {
      id: 'cin',
      label: 'Corporate Identification Number (CIN)',
      type: 'text',
      section: 'MCA Approval',
      filledBy: 'intern',
      required: true,
      helperText:
        'A unique 21-character identification number assigned to every company incorporated in India. The CIN contains details such as listing status, industry type, state of registration, and year of incorporation. It serves as the primary reference number for MCA records and filings.',
    },
    {
      id: 'pan',
      label: 'Permanent Account Number (PAN)',
      type: 'text',
      section: 'MCA Approval',
      filledBy: 'intern',
      required: true,
      helperText:
        "The company's tax identification number issued by the Income Tax Department. It is required for filing income tax returns, opening bank accounts, and conducting financial transactions.",
    },
    {
      id: 'tan',
      label: 'Tax Deduction and Collection Account Number (TAN)',
      type: 'text',
      section: 'MCA Approval',
      filledBy: 'intern',
      required: true,
      helperText:
        'A unique number issued for entities responsible for deducting or collecting tax at source (withholding tax). It is mandatory for TDS and TCS compliance under the Income Tax Act. All TDS-related returns and payments must be filed using the TAN.',
    },
    {
      id: 'pfCode',
      label: 'Provident Fund Establishment Code (PF)',
      type: 'text',
      section: 'MCA Approval',
      filledBy: 'intern',
      required: true,
      helperText:
        "The registration number allotted by the Employees' Provident Fund Organisation (EPFO). It enables the company to comply with provident fund regulations for eligible employees. This code is used for PF contributions, filings, and employee benefit management.",
    },
    {
      id: 'esiCode',
      label: "Employees' State Insurance Code (ESI)",
      type: 'text',
      section: 'MCA Approval',
      filledBy: 'intern',
      required: true,
      helperText:
        "The registration number issued under the Employees' State Insurance (ESI) scheme. It is required for companies covered under the ESI Act to provide medical and social security benefits. The code is used for employee enrollment, contributions, and compliance reporting.",
    },
    {
      id: 'coiSignatureVerifiedByMca',
      label: 'Is the Certificate of Incorporation signature verified by MCA?',
      type: 'select',
      section: 'Attachments',
      filledBy: 'intern',
      options: [
        { value: 'yes', label: 'Yes' },
        { value: 'no', label: 'No' },
      ],
      required: true,
    },
    {
      id: 'certificateOfIncorporationFinalUrl',
      label: 'Certificate of Incorporation',
      type: 'file',
      section: 'Attachments',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'panCardFinalUrl',
      label: 'Permanent Account Number (PAN) Card',
      type: 'file',
      section: 'Attachments',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'tanCardFinalUrl',
      label: 'Tax Deduction and Collection Account Number (TAN) Card',
      type: 'file',
      section: 'Attachments',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: true,
    },
  ],
  'post-1': [
    { id: 'boardMeetingAgenda', label: 'Agenda of first board meeting', type: 'textarea' },
    { id: 'boardMeetingMinutes', label: 'Minutes / resolutions summary', type: 'textarea' },
    {
      id: 'firstMeetingResolutions',
      label: 'Resolutions passed',
      type: 'text',
      required: false,
      helperText: 'Filled when a past meeting is recorded with "This meeting already happened".',
    },
    {
      id: 'firstMeetingAttendance',
      label: 'Attendance sheet',
      type: 'file',
      section: 'Attachments',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
    },
  ],
  'post-2': [
    { id: 'auditorName', label: 'Proposed auditor / firm name', type: 'text' },
    { ...srnField('Filing'), label: `${SRN_LABEL} of ADT-1` },
    {
      id: 'auditorDocsNotes',
      label: 'Board resolution & consent letters status',
      type: 'textarea',
    },
    {
      id: 'adt1BoardResolution',
      label: 'Board resolution appointing the auditor',
      type: 'file',
      section: 'Attachments',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
    },
    {
      id: 'adt1FiledAcknowledgement',
      label: 'Filed ADT-1 acknowledgement',
      type: 'file',
      section: 'Attachments',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
    },
    {
      id: 'adt1PaymentReceipt',
      label: 'ADT-1 payment receipt (challan)',
      type: 'file',
      section: 'Attachments',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
    },
  ],
  'post-3': [
    {
      id: 'bankAccountNotes',
      label: 'HDFC bank account opening — documents status',
      type: 'textarea',
      placeholder: 'COI, PAN, rental deed, board resolution for bank account',
    },
    {
      id: 'bankWelcomeLetter',
      label: 'Bank welcome letter',
      type: 'file',
      section: 'Attachments',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
      helperText: 'The letter the bank sends when the account is opened.',
    },
  ],
  'post-4': [
    {
      id: 'capitalInfusionNotes',
      label: 'Share capital infusion details',
      type: 'textarea',
      placeholder: 'Bank statement reference, amount, date',
      helperText: 'Notify the Director by email when infusion is ready to proceed.',
    },
    {
      id: 'fircCopy',
      label: 'FIRC copy',
      type: 'file',
      section: 'Attachments',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
      helperText: 'Foreign Inward Remittance Certificate from the bank for the share capital received.',
    },
  ],
  'post-5': [
    { id: 'allotteeDetails', label: 'Details of allottees (Form SH-1)', type: 'textarea' },
    {
      id: 'shareCertificatesSigned',
      label: 'Signed share certificates',
      type: 'file',
      section: 'Attachments',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
      helperText: 'Upload the SH-1 certificates after the directors sign them.',
    },
  ],
  'post-6': [
    { ...srnField('Filing'), label: `${SRN_LABEL} of INC-20A` },
    {
      id: 'inc20aNotes',
      label: 'Commencement of business (INC-20A) status',
      type: 'textarea',
    },
    {
      id: 'inc20aSignedForm',
      label: 'Signed and filed INC-20A form',
      type: 'file',
      section: 'Attachments',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
    },
  ],
  'post-7': [
    {
      id: 'fcgprAllotmentDate',
      label: 'Date of allotment of shares',
      type: 'date',
      section: 'FC-GPR Filing',
      required: false,
      helperText: 'FC-GPR is due 30 days from this date. Until it is filled in, the due date counts from incorporation.',
    },
    {
      id: 'fcgprFirmsRegistrationNumber',
      label: 'FIRMS Portal Registration Number',
      type: 'text',
      section: 'FC-GPR Filing',
      placeholder: 'e.g. IN202XXXXXXXX',
      required: true,
    },
    {
      id: 'fcgprFircNumber',
      label: 'FIRC Number',
      type: 'text',
      section: 'FC-GPR Filing',
      placeholder: 'Foreign Inward Remittance Certificate number',
      required: true,
    },
    {
      id: 'fcgprRemittanceDate',
      label: 'Remittance Date',
      type: 'date',
      section: 'FC-GPR Filing',
      required: true,
    },
    {
      id: 'fcgprRemittanceAmount',
      label: 'Remittance Amount (INR)',
      type: 'text',
      section: 'FC-GPR Filing',
      placeholder: 'e.g. 1,00,000',
      required: true,
    },
    {
      id: 'fcgprAdBankName',
      label: 'Authorised Dealer (AD) Bank Name',
      type: 'text',
      section: 'FC-GPR Filing',
      required: true,
    },
    {
      id: 'fcgprFilingDate',
      label: 'FCGPR Filing Date with RBI',
      type: 'date',
      section: 'FC-GPR Filing',
      required: true,
    },
    {
      id: 'fcgprSrn',
      label: `${SRN_LABEL} of FC-GPR`,
      type: 'text',
      section: 'FC-GPR Filing',
      placeholder: 'Filing reference or SRN',
      required: true,
    },
    {
      id: 'fcgprInvestorKyc',
      label: 'KYC of the foreign investor (from the remitting bank)',
      type: 'file',
      section: 'FC-GPR Attachments',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
    },
    {
      id: 'fcgprAllotmentResolution',
      label: 'Board resolution for allotment',
      type: 'file',
      section: 'FC-GPR Attachments',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
    },
    {
      id: 'fcgprCsCertificate',
      label: 'Signed company secretary certificate',
      type: 'file',
      section: 'FC-GPR Attachments',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
      helperText: 'Download the draft above, get it signed, then upload it here.',
    },
    {
      id: 'fcgprDeclaration',
      label: 'Signed declaration of the authorised person',
      type: 'file',
      section: 'FC-GPR Attachments',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
      helperText: 'Download the draft above, get it signed, then upload it here.',
    },
    {
      id: 'fcgprAcknowledgement',
      label: 'FIRMS acknowledgement or RBI approval',
      type: 'file',
      section: 'FC-GPR Attachments',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
    },
    {
      id: 'fcgprNotes',
      label: 'Additional notes (optional)',
      required: false,
      type: 'textarea',
      section: 'FC-GPR Filing',
      placeholder: 'Any remarks about the filing or follow-up required…',
    },
  ],
  /**
   * Share transfer (owner, 14 Dec 2026): one entry for each transfer (subscriber shares to the
   * foreign parent, or the nominee share). VCFO Suite drafts an SH-4 for each entry. FC-TRS is
   * filed on the FIRMS portal when a resident transfers to a non-resident.
   */
  'post-12': [
    {
      id: 'transfers',
      label: 'Share transfers',
      type: 'repeat',
      section: 'SH-4 Transfer',
      entryLabel: 'Transfer',
      minEntries: 0,
      maxEntries: 20,
      emptyLabel: 'No transfers added. Mark the step not applicable when there is no transfer.',
      helperText: 'Add one entry for each transfer. Each entry gets its own SH-4 draft.',
      entryFields: [
        {
          id: 'kind',
          label: 'Transfer type',
          type: 'segmented',
          options: [
            { value: 'to-parent', label: 'To the foreign parent' },
            { value: 'nominee', label: 'Nominee share' },
            { value: 'other', label: 'Other' },
          ],
          required: true,
        },
        { id: 'transferor', label: 'Transferor (seller)', type: 'text', required: true },
        { id: 'transferorAddress', label: 'Transferor address', type: 'text', required: false },
        { id: 'transferee', label: 'Transferee (buyer)', type: 'text', required: true },
        { id: 'transfereeAddress', label: 'Transferee address', type: 'text', required: false },
        { id: 'shares', label: 'Number of shares', type: 'text', required: true, layout: 'short' },
        { id: 'distinctiveFrom', label: 'Distinctive number from', type: 'text', required: false, layout: 'short' },
        { id: 'distinctiveTo', label: 'Distinctive number to', type: 'text', required: false, layout: 'short' },
        { id: 'folio', label: 'Transferor folio number', type: 'text', required: false, layout: 'short' },
        { id: 'consideration', label: 'Consideration (INR)', type: 'text', required: false, layout: 'short' },
        { id: 'executionDate', label: 'Date of execution', type: 'date', required: false },
        { id: 'stampDuty', label: 'Stamp duty paid (INR)', type: 'text', required: false, layout: 'short' },
        { id: 'eStampNumber', label: 'E-stamp certificate number', type: 'text', required: false },
      ],
    },
    {
      id: 'sh4Signed',
      label: 'Signed SH-4 forms',
      type: 'file',
      section: 'SH-4 Attachments',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
    },
    {
      id: 'sh4StampDutyProof',
      label: 'Stamp duty proof',
      type: 'file',
      section: 'SH-4 Attachments',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
    },
    {
      id: 'sh4BoardResolution',
      label: 'Board resolution approving the transfer',
      type: 'file',
      section: 'SH-4 Attachments',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
    },
    {
      id: 'sh4EndorsedCertificate',
      label: 'Endorsed share certificate',
      type: 'file',
      section: 'SH-4 Attachments',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
    },
    {
      id: 'fctrsFilingDate',
      label: 'FC-TRS Filing Date',
      type: 'date',
      section: 'FC-TRS (resident to non-resident)',
      required: false,
      helperText: 'Only when a resident transfers shares to a non-resident. Due within 60 days of the transfer.',
    },
    {
      id: 'fctrsSrn',
      label: 'FC-TRS reference number',
      type: 'text',
      section: 'FC-TRS (resident to non-resident)',
      required: false,
    },
    {
      id: 'fctrsValuation',
      label: 'Valuation certificate',
      type: 'file',
      section: 'FC-TRS (resident to non-resident)',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
    },
    {
      id: 'fctrsAcknowledgement',
      label: 'FIRMS acknowledgement of FC-TRS',
      type: 'file',
      section: 'FC-TRS (resident to non-resident)',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
    },
    {
      id: 'shareTransferNotes',
      label: 'Additional notes (optional)',
      required: false,
      type: 'textarea',
      section: 'SH-4 Transfer',
    },
  ],
  'post-9': [
    {
      id: 'letterheadNotes',
      label: 'Letterhead design / print status',
      type: 'textarea',
      placeholder: 'Design, printing, and delivery status for company letterhead…',
    },
    {
      id: 'letterheadFile',
      label: 'Company letterhead',
      type: 'file',
      section: 'Attachments',
      filledBy: 'intern',
      accept: '.docx,.png,.jpg,.jpeg',
      required: false,
      helperText: 'Upload the final letterhead as a Word file (.docx) or an image of the header (.png or .jpg). The first board meeting notice and agenda are printed on it.',
    },
  ],
  'post-10': [
    {
      id: 'nameBoardNotes',
      label: 'Name board display status',
      type: 'textarea',
      placeholder: 'Name board fabrication, installation, and display details…',
    },
    {
      id: 'nameBoardPhoto',
      label: 'Photo evidence of name board at registered office',
      type: 'file',
      accept: '.pdf,image/*',
      required: false,
    },
  ],
  'post-11': [
    {
      id: 'inc22NewAddress',
      label: 'Updated registered office address',
      type: 'textarea',
      section: 'INC-22 Filing',
      placeholder: 'Full new registered office address…',
      required: true,
    },
    {
      id: 'inc22FilingDate',
      label: 'INC-22 Filing Date',
      type: 'date',
      section: 'INC-22 Filing',
      required: true,
    },
    {
      id: 'inc22Srn',
      label: `${SRN_LABEL} of INC-22`,
      type: 'text',
      section: 'INC-22 Filing',
      placeholder: 'Service Request Number from MCA portal',
      required: true,
    },
    {
      id: 'inc22Notes',
      label: 'Additional notes (optional)',
      required: false,
      type: 'textarea',
      section: 'INC-22 Filing',
      placeholder: 'Proof of address / occupancy status, or remarks…',
    },
    {
      id: 'inc22BoardResolution',
      label: 'Board resolution for the registered office',
      type: 'file',
      section: 'INC-22 Filing',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
    },
    {
      id: 'inc22FiledAcknowledgement',
      label: 'Filed INC-22 acknowledgement',
      type: 'file',
      section: 'INC-22 Filing',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
      helperText: 'Once this is uploaded with the new address above, VCFO Suite uses the new address as the registered office everywhere.',
    },
    {
      id: 'inc22PaymentReceipt',
      label: 'INC-22 payment receipt (challan)',
      type: 'file',
      section: 'INC-22 Filing',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
    },
  ],
  /**
   * Nominee shareholder (owner, 14 Dec 2026): MGT-4 (the nominee's declaration) and MGT-5 (the
   * beneficial owner's declaration) are offline forms that go as attachments to MGT-6, so VCFO
   * Suite drafts them as Word files on this step; MGT-6 is the MCA e-form, with its SRN and the
   * filed acknowledgement. The old MGT-4 and MGT-5 date and SRN answers stay in stored state.
   */
  'post-8': [
    {
      id: 'mgt6FilingDate',
      label: 'MGT-6 Filing Date',
      type: 'date',
      section: 'Nominee Shareholder',
      required: true,
    },
    {
      id: 'mgt6Srn',
      label: `${SRN_LABEL} of MGT-6`,
      type: 'text',
      section: 'Nominee Shareholder',
      placeholder: 'Service Request Number from MCA portal',
      required: true,
    },
    {
      id: 'mgt6FiledAcknowledgement',
      label: 'Filed MGT-6 acknowledgement',
      type: 'file',
      section: 'Nominee Shareholder',
      filledBy: 'intern',
      accept: '.pdf,image/*',
      required: false,
      helperText: 'Attach the signed MGT-4 and MGT-5 to MGT-6 on the MCA portal, then upload the acknowledgement here.',
    },
    {
      id: 'nomineeShareholderNotes',
      label: 'Additional notes (optional)',
      required: false,
      type: 'textarea',
      section: 'Nominee Shareholder',
      placeholder: 'Beneficial owner details, declarations status, or remarks…',
    },
  ],
  'reg-1': [
    {
      id: 'pfRegistrationNumber',
      label: 'Provident Fund (PF) Registration Number',
      type: 'text',
      section: 'PF Registration',
      placeholder: 'e.g. APBAN0000000000',
      required: true,
    },
    {
      id: 'pfRegistrationDate',
      label: 'Provident Fund (PF) Registration Date',
      type: 'date',
      section: 'PF Registration',
      required: true,
    },
    {
      id: 'dscEsignCredentialsNotes',
      label: 'DSC / E-Sign activation notes',
      type: 'textarea',
      section: 'DSC / E-Sign',
      placeholder: 'Credentials status, activation date, or remarks…',
    },
    ...signatoryDscFields('DSC / E-Sign', 'EPFO'),
  ],
  'reg-2': [
    {
      id: 'panNumber',
      label: 'Permanent Account Number (PAN)',
      type: 'text',
      section: 'PAN and TAN',
      placeholder: 'e.g. AABCS1429B',
      required: true,
    },
    {
      id: 'tanNumber',
      label: 'Tax Deduction and Collection Account Number (TAN)',
      type: 'text',
      section: 'PAN and TAN',
      placeholder: 'e.g. BLRB01234A',
      required: true,
    },
    {
      id: 'panTanAllotmentDate',
      label: 'Allotment Date',
      type: 'date',
      section: 'PAN and TAN',
      required: true,
    },
  ],
  'reg-3': [
    {
      id: 'esiRegistrationNumber',
      label: "Employees' State Insurance (ESI) Registration Number",
      type: 'text',
      section: 'ESI Registration',
      placeholder: 'e.g. 74000000000000001',
      required: true,
    },
    {
      id: 'esiRegistrationDate',
      label: "Employees' State Insurance (ESI) Registration Date",
      type: 'date',
      section: 'ESI Registration',
      required: true,
    },
  ],
  'reg-4': [
    {
      id: 'gstinNumber',
      label: 'GSTIN',
      type: 'text',
      section: 'GST Registration',
      placeholder: 'e.g. 29AABCS1429B1Z1',
      required: true,
    },
    {
      id: 'gstRegistrationDate',
      label: 'GST Registration Date',
      type: 'date',
      section: 'GST Registration',
      required: true,
    },
    {
      id: 'gstCertificateUrl',
      label: 'GST Certificate',
      type: 'file',
      section: 'GST Registration',
      accept: '.pdf,image/*',
      required: true,
    },
    {
      id: 'lutFilingDate',
      label: 'LUT Filing Date',
      type: 'date',
      section: 'LUT Filing',
    },
    {
      id: 'lutArn',
      label: 'LUT ARN / Acknowledgement',
      type: 'text',
      section: 'LUT Filing',
      placeholder: 'Application Reference Number',
    },
    {
      id: 'lutNotes',
      label: 'LUT notes (optional)',
      required: false,
      type: 'textarea',
      section: 'LUT Filing',
      placeholder: 'Witness KYC status, portal remarks…',
    },
  ],
  'reg-5': [
    {
      id: 'lutFilingDate',
      label: 'LUT Filing Date',
      type: 'date',
      section: 'LUT Filing',
      required: true,
    },
    {
      id: 'lutArn',
      label: 'LUT ARN / Acknowledgement',
      type: 'text',
      section: 'LUT Filing',
      placeholder: 'Application Reference Number',
      required: true,
    },
    {
      id: 'lutNotes',
      label: 'LUT notes (optional)',
      required: false,
      type: 'textarea',
      section: 'LUT Filing',
      placeholder: 'Witness KYC status, portal remarks…',
    },
  ],
  'reg-6': [
    {
      id: 'leiNumber',
      label: 'LEI Number',
      type: 'text',
      section: 'LEI Registration',
      placeholder: '20-character LEI code',
      required: true,
    },
    {
      id: 'leiRegistrationDate',
      label: 'LEI Registration Date',
      type: 'date',
      section: 'LEI Registration',
      required: true,
    },
    {
      id: 'leiExpiryDate',
      label: 'LEI Expiry Date',
      type: 'date',
      section: 'LEI Registration',
      required: true,
    },
  ],
  'reg-7': [
    {
      id: 'ptRegistrationNumberCompany',
      label: 'PT Registration Number — Company',
      type: 'text',
      section: 'PT Registration',
      required: true,
    },
    {
      id: 'ptRegistrationNumberDirectors',
      label: 'PT Registration Number — Directors',
      type: 'text',
      section: 'PT Registration',
      required: true,
    },
    {
      id: 'ptRegistrationDate',
      label: 'PT Registration Date',
      type: 'date',
      section: 'PT Registration',
      required: true,
    },
  ],
  'reg-8': [
    {
      id: 'iecCode',
      label: 'IEC Code',
      type: 'text',
      section: 'IEC Registration',
      placeholder: 'e.g. AABCS1234A',
      required: true,
    },
    {
      id: 'iecRegistrationDate',
      label: 'IEC Registration Date',
      type: 'date',
      section: 'IEC Registration',
      required: true,
    },
    {
      id: 'iecCertificateUrl',
      label: 'IEC Certificate',
      type: 'file',
      section: 'IEC Registration',
      accept: '.pdf,image/*',
      required: true,
    },
  ],
  // Registrations that lapse ask for their expiry, which goes on every role's compliance calendar
  // (src/lib/registrations/registration-facts.ts SOURCES, then src/lib/expiries/seed.ts).
  'reg-9': [
    {
      id: 'shopsLicenceExpiryDate',
      label: 'Shops & Establishment certificate valid until (leave blank if it has no expiry)',
      type: 'date',
      section: 'Shops & Establishment',
      required: false,
    },
  ],
  'reg-10': [
    {
      id: 'tradeLicenceExpiryDate',
      label: 'Trade licence valid until',
      type: 'date',
      section: 'Trade Licence',
      required: false,
    },
  ],
  'reg-11': [],
  'reg-12': [
    {
      id: 'trademarkValidUntil',
      label: 'Trademark registration valid until (10 years from the application date)',
      type: 'date',
      section: 'Trademark Registration',
      required: false,
    },
  ],
  'reg-13': [
    {
      id: 'clraRegistrationNumber',
      label: 'CLRA Registration Number',
      type: 'text',
      section: 'CLRA Registration',
      placeholder: 'Registration / licence number',
    },
    {
      id: 'clraNotes',
      label: 'CLRA registration status',
      type: 'textarea',
      section: 'CLRA Registration',
      placeholder: 'Applicability, filing status, and contractor details…',
    },
  ],
  'reg-14': [
    {
      id: 'poshSheBoxId',
      label: 'SHE Box / POSH registration ID',
      type: 'text',
      section: 'POSH / SHE Box',
      placeholder: 'Portal registration or acknowledgement ID',
    },
    {
      id: 'poshNotes',
      label: 'POSH / SHE Box status',
      type: 'textarea',
      section: 'POSH / SHE Box',
      placeholder: 'ICC constitution, portal registration, and policy status…',
    },
  ],
  'reg-15': [
    {
      id: 'msmeUdyamNumber',
      label: 'Udyam / MSME Registration Number',
      type: 'text',
      section: 'MSME Registration',
      placeholder: 'e.g. UDYAM-XX-00-0000000',
      required: true,
    },
    {
      id: 'msmeRegistrationDate',
      label: 'MSME Registration Date',
      type: 'date',
      section: 'MSME Registration',
    },
    {
      id: 'msmeNotes',
      label: 'Additional notes (optional)',
      required: false,
      type: 'textarea',
      section: 'MSME Registration',
      placeholder: 'NIC codes, category (Micro/Small/Medium), or remarks…',
    },
  ],
  'reg-16': [...signatoryDscFields('ICEGATE Registration', 'ICEGATE')],
  'reg-17': [
    {
      id: 'trademarkRenewedValidUntil',
      label: 'Renewed trademark valid until (10 years from the last expiry)',
      type: 'date',
      section: 'Trademark Renewal',
      required: false,
    },
  ],
};

const GENERIC_FIELD: ChecklistField = {
  id: 'details',
  label: 'Your information',
  type: 'textarea',
  placeholder: 'Share the details your engagement team needs for this milestone…',
};

/** Optional notes on any checklist step — shared by client and project lead. */
export const STEP_REMARKS_FIELD_ID = 'stepRemarks';

export const STEP_REMARKS_FIELD: ChecklistField = {
  id: STEP_REMARKS_FIELD_ID,
  label: 'Remarks (optional)',
  type: 'textarea',
  placeholder: 'Add any notes for this step…',
  helperText: 'Optional notes from client or project lead — blank is fine.',
  required: false,
};

export function isStepRemarksField(fieldOrId: ChecklistField | string): boolean {
  const id = typeof fieldOrId === 'string' ? fieldOrId : fieldOrId.id;
  return id === STEP_REMARKS_FIELD_ID;
}

function withStepRemarksField(fields: ChecklistField[]): ChecklistField[] {
  if (fields.some((f) => isStepRemarksField(f))) return fields;
  return [...fields, STEP_REMARKS_FIELD];
}

/** Ensure optional remarks appear after step-specific conditional fields (e.g. pre-6). */
export function appendStepRemarksToVisible(
  visible: ChecklistField[],
  allFields: ChecklistField[],
): ChecklistField[] {
  const remarks = allFields.find((f) => isStepRemarksField(f));
  if (!remarks || visible.some((f) => isStepRemarksField(f))) return visible;
  return [...visible, remarks];
}

export function getClientResponseFields(item: ChecklistItem): ChecklistField[] {
  let base: ChecklistField[];
  if (item.fields?.length) {
    base = [...item.fields];
  } else if (Object.prototype.hasOwnProperty.call(CLIENT_RESPONSE_FIELDS, item.id)) {
    base = [...(CLIENT_RESPONSE_FIELDS[item.id] ?? [])];
  } else if (item.bucket === 'pre-inc' || item.bucket === 'post-inc') {
    base = [{ ...GENERIC_FIELD, placeholder: `Details for: ${item.title}` }];
  } else {
    base = [];
  }
  return withStepRemarksField(base);
}

export type ChecklistItemResponses = Record<string, string>;

const ITEM_META_KEYS = new Set([
  'status',
  'assigneeId',
  'notes',
  'completedOn',
  'responses',
  'clientSubmittedAt',
  'locked',
  'unlockedFields',
  'reviewStatus',
  'reviewedAt',
  'reviewedBy',
  'rejectionNote',
]);

/** Field ids for a checklist item (for legacy flat jsonb shapes). */
export function responseFieldIdsForItem(itemId: string): string[] {
  const item = checklist.find((c) => c.id === itemId);
  if (!item) return [STEP_REMARKS_FIELD_ID];
  return getClientResponseFields(item).map((f) => f.id);
}

/** Coerce stored jsonb / localStorage shapes into a flat responses map. */
export function extractItemResponses(
  item: ChecklistItem,
  slice?: { responses?: ChecklistItemResponses } | Record<string, unknown> | null,
): ChecklistItemResponses {
  if (!slice || typeof slice !== 'object') return {};

  const fieldIds = new Set(
    getClientResponseFields(item).map((f) => f.id),
  );
  const out: ChecklistItemResponses = {};

  const mergeResponses = (raw: unknown) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
    const obj = raw as Record<string, unknown>;
    if (
      obj.responses &&
      typeof obj.responses === 'object' &&
      !Array.isArray(obj.responses)
    ) {
      mergeResponses(obj.responses);
    }
    for (const [key, value] of Object.entries(obj)) {
      if (key === 'responses') continue;
      if (typeof value === 'string' && value.trim()) {
        out[key] = value;
      }
    }
  };

  mergeResponses(slice.responses);

  for (const id of fieldIds) {
    const v = slice[id];
    if (typeof v === 'string' && v.trim()) {
      out[id] = v;
    }
  }

  for (const [key, value] of Object.entries(slice)) {
    if (ITEM_META_KEYS.has(key) || !fieldIds.has(key)) continue;
    if (typeof value === 'string' && value.trim()) {
      out[key] = value;
    }
  }

  return out;
}

const SUMMARY_MAX = 72;

function truncateSummary(value: string, max = SUMMARY_MAX): string {
  const compact = value.trim().replace(/\s+/g, ' ');
  if (compact.length <= max) return compact;
  return `${compact.slice(0, max - 1)}…`;
}

function joinSummaryParts(parts: (string | undefined)[], separator = ' · '): string | null {
  const values = parts.map((p) => p?.trim()).filter((p): p is string => Boolean(p));
  if (!values.length) return null;
  return truncateSummary(values.join(separator));
}

export interface ResponseSummaryResult {
  /** One-line (or two-line clamped) preview; null when nothing filled */
  summary: string | null;
  filledCount: number;
  fieldCount: number;
  isComplete: boolean;
  hasAny: boolean;
}

/** Compact row preview for saved client responses on milestone lists. */
export function formatResponseSummary(
  item: ChecklistItem,
  responses?: ChecklistItemResponses,
  context?: { pre1Responses?: ChecklistItemResponses },
): ResponseSummaryResult {
  const r = responses ?? {};
  const allFields = withoutUnusedDirectorSlots(item.id, getClientResponseFields(item), r);
  const pre1 = context?.pre1Responses ?? {};
  const fields = appendStepRemarksToVisible(
    item.id === 'pre-1'
      ? getPre1VisibleFields(allFields, r)
      : item.id === 'pre-6'
        ? getPre6VisibleFields(allFields, r, pre1)
        : allFields,
    allFields,
  );
  const countableFields = fields.filter((f) => f.required !== false);
  const filled = countableFields.filter((f) => (r[f.id] ?? '').trim().length > 0);
  const filledCount = filled.length;
  const fieldCount = countableFields.length;
  const isComplete = fieldCount > 0 && filledCount === fieldCount;
  // A step whose fields are all optional (pre-11, MCA Remarks) still shows a summary once
  // any of them is filled.
  const hasAny =
    filledCount > 0 ||
    (fieldCount === 0 && fields.some((f) => (r[f.id] ?? '').trim().length > 0));

  if (!hasAny) {
    return { summary: null, filledCount, fieldCount, isComplete, hasAny };
  }

  let summary: string | null = null;

  switch (item.id) {
    case 'pre-1': {
      // Proposed directors moved to Part B (`pre-15`); Part A summarises the
      // parent and the first proposed name only.
      summary = joinSummaryParts([r.parentEntityName?.trim(), r.proposedName1?.trim()]);
      break;
    }
    case 'pre-2':
      summary = null;
      break;
    case 'pre-3':
      summary = r.signedBoardResolutionUrl?.trim()
        ? 'Signed Board Resolutioned'
        : null;
      break;
    case 'pre-4':
      summary = r.acknowledgementNumber?.trim()
        ? `SRN ${r.acknowledgementNumber.trim()}`
        : r.nameApplicationAcknowledgementUrl?.trim()
        ? 'ROC acknowledgement on file'
        : r.nameApplicationFilingNotes?.trim()
          ? truncateSummary(r.nameApplicationFilingNotes)
          : null;
      break;
    case 'pre-5': {
      const approvalDate = r.nameApprovalDate?.trim();
      const expiryDate =
        r.nameApprovalExpiryDate?.trim() ||
        (approvalDate ? computeMcaNameApprovalExpiryDate(approvalDate) : undefined);
      summary = joinSummaryParts([
        r.approvedCompanyName?.trim(),
        approvalDate,
        expiryDate ? `Expires ${expiryDate}` : undefined,
      ]);
      break;
    }
    case 'pre-6': {
      const directorNames = getPre6DirectorNameOptions(r, pre1).map((o) => o.label);
      summary = joinSummaryParts([
        directorNames.length ? directorNames.join(', ') : undefined,
        r.registeredOfficeCompleteAddress?.trim()
          ? truncateSummary(r.registeredOfficeCompleteAddress)
          : undefined,
      ]);
      break;
    }
    case 'pre-7':
      summary = joinSummaryParts([
        r.kycReviewStatus?.trim(),
        r.kycReviewNotes?.trim(),
      ]);
      break;
    case 'pre-8':
      summary = r.moaSubscriptionSheetSignedUrl?.trim()
        ? 'Signed incorporation documents on file'
        : null;
      break;
    case 'pre-9':
      summary = joinSummaryParts([
        r.spicePartBConfirmation?.trim() === 'changes-recommended'
          ? 'Changes recommended'
          : r.spicePartBConfirmation?.trim() === 'confirmed'
            ? 'Confirmed'
            : undefined,
        r.spicePartBApplicationReview?.trim()
          ? truncateSummary(r.spicePartBApplicationReview)
          : undefined,
      ]);
      break;
    case 'pre-10':
      summary = r.acknowledgementNumber?.trim()
        ? `SRN ${r.acknowledgementNumber.trim()}`
        : r.spicePartBAndAgileFiledNotes?.trim()
        ? truncateSummary(r.spicePartBAndAgileFiledNotes)
        : null;
      break;
    case 'pre-11':
      summary = r.mcaRemarksSummary?.trim()
        ? truncateSummary(r.mcaRemarksSummary)
        : joinSummaryParts([
            r.rocObservationReceivedOn?.trim() ? `Observation ${r.rocObservationReceivedOn.trim()}` : undefined,
            r.mcaResubmittedOn?.trim() ? `Resubmitted ${r.mcaResubmittedOn.trim()}` : undefined,
          ]);
      break;
    case 'pre-15': {
      // The repeat group stores entry ids ("e413…,e41b…"); show the directors' names instead.
      const group = allFields.find((f) => f.id === 'directors');
      const names = group && isRepeatField(group)
        ? repeatEntries(r, group)
            .map((e) => [e.values.firstName, e.values.middleName, e.values.lastName].map((v) => (v ?? '').trim()).filter(Boolean).join(' '))
            .filter(Boolean)
        : [];
      summary = names.length ? truncateSummary(names.join(', ')) : null;
      break;
    }
    case 'pre-12':
      summary = joinSummaryParts([
        r.incorporatedCompanyName?.trim(),
        r.dateOfIncorporation?.trim(),
        r.cin?.trim(),
      ]);
      break;
    case 'post-1':
      summary = r.boardMeetingAgenda?.trim()
        ? truncateSummary(r.boardMeetingAgenda)
        : null;
      break;
    case 'post-2':
      summary = joinSummaryParts([r.auditorName?.trim(), r.acknowledgementNumber?.trim() ? `SRN ${r.acknowledgementNumber.trim()}` : undefined]);
      if (!summary && r.auditorDocsNotes?.trim()) {
        summary = truncateSummary(r.auditorDocsNotes);
      }
      break;
    case 'post-3':
      summary = r.bankAccountNotes?.trim() ? truncateSummary(r.bankAccountNotes) : null;
      break;
    case 'post-4':
      summary = r.capitalInfusionNotes?.trim() ? truncateSummary(r.capitalInfusionNotes) : null;
      break;
    case 'post-5':
      summary = r.allotteeDetails?.trim() ? truncateSummary(r.allotteeDetails) : null;
      break;
    case 'post-6':
      summary = r.acknowledgementNumber?.trim()
        ? `SRN ${r.acknowledgementNumber.trim()}`
        : r.inc20aNotes?.trim()
          ? truncateSummary(r.inc20aNotes)
          : null;
      break;
    case 'post-7':
      summary = joinSummaryParts([
        r.fcgprFirmsRegistrationNumber?.trim(),
        r.fcgprFilingDate?.trim(),
        r.fcgprSrn?.trim(),
      ]);
      break;
    case 'post-8':
      summary = r.mgt6Srn?.trim() ? `MGT-6 SRN ${r.mgt6Srn.trim()}` : null;
      break;
    case 'post-12': {
      const group = allFields.find((f) => f.id === 'transfers');
      const count = group && isRepeatField(group) ? repeatEntries(r, group).length : 0;
      summary = count ? `${count} transfer${count === 1 ? '' : 's'}` : null;
      break;
    }
    case 'post-9':
      summary = r.letterheadNotes?.trim() ? truncateSummary(r.letterheadNotes) : null;
      break;
    case 'post-10':
      summary = r.nameBoardPhoto?.trim()
        ? 'Name board photo on file'
        : r.nameBoardNotes?.trim()
          ? truncateSummary(r.nameBoardNotes)
          : null;
      break;
    case 'post-11':
      summary = joinSummaryParts([r.inc22Srn?.trim(), r.inc22NewAddress?.trim()]);
      break;
    case 'reg-4':
      summary = joinSummaryParts([r.gstinNumber?.trim(), r.lutArn?.trim()]);
      break;
    case 'reg-5':
      summary = joinSummaryParts([r.lutArn?.trim(), r.lutFilingDate?.trim()]);
      break;
    case 'reg-13':
      summary = r.clraRegistrationNumber?.trim()
        ? truncateSummary(r.clraRegistrationNumber)
        : r.clraNotes?.trim()
          ? truncateSummary(r.clraNotes)
          : null;
      break;
    case 'reg-14':
      summary = r.poshSheBoxId?.trim()
        ? truncateSummary(r.poshSheBoxId)
        : r.poshNotes?.trim()
          ? truncateSummary(r.poshNotes)
          : null;
      break;
    case 'reg-15':
      summary = joinSummaryParts([r.msmeUdyamNumber?.trim()]);
      break;
    default:
      break;
  }

  if (!summary && filledCount === 1) {
    summary = truncateSummary(r[filled[0].id] ?? '');
  } else if (!summary && filledCount > 1) {
    summary =
      fieldCount > 0
        ? `${filledCount} of ${fieldCount} fields completed`
        : `${filledCount} fields completed`;
  }

  return { summary, filledCount, fieldCount, isComplete, hasAny };
}

/**
 * The step's fields for this company. Part A is the only step with an
 * ownership-dependent section list; the decision lives in `part-a-sections.ts`.
 */
export function fieldsForOwnership(
  itemId: string,
  fields: ChecklistField[],
  ownershipType: OwnershipType | undefined,
): ChecklistField[] {
  if (itemId !== PART_A_STEP_ID) return fields;
  return partAFieldsFor(fields, ownershipType);
}

/** Steps where project lead fills data and delivers to the client portal. */
export const INTERN_DELIVERY_STEP_IDS = new Set([
  'pre-4',
  'pre-5',
  'pre-7',
  'pre-10',
  'pre-11',
  'pre-12',
]);

export function validateInternDelivery(
  itemId: string,
  responses: ChecklistItemResponses,
): { ok: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};

  if (SRN_STEP_IDS.has(itemId) && !responses.acknowledgementNumber?.trim()) {
    errors.acknowledgementNumber = 'Enter the acknowledgement number (SRN) of this filing.';
  }

  if (itemId === 'pre-4') {
    if (!responses.nameApplicationAcknowledgementUrl?.trim()) {
      errors.nameApplicationAcknowledgementUrl = 'Upload the ROC filing acknowledgement.';
    }
  }

  if (itemId === 'pre-5') {
    if (!responses.approvedCompanyName?.trim()) {
      errors.approvedCompanyName = 'Enter the approved company name.';
    }
    if (!responses.nameApprovalDate?.trim()) {
      errors.nameApprovalDate = 'Enter the name approval date.';
    }
    if (!responses.mcaApprovalLetterUrl?.trim()) {
      errors.mcaApprovalLetterUrl = 'Upload the MCA name approval letter.';
    }
  }

  return { ok: Object.keys(errors).length === 0, errors };
}
