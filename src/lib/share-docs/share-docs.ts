import { simpleDocx, TEXT_WIDTH, type Block } from '@/lib/board-meetings/notice-docx';
import type { ShareFacts } from './share-facts';

export { shareFactsFromState, type ShareFacts, type ShareHolder, type ShareTransfer, type ShareProjectFields } from './share-facts';

/**
 * Share documents (owner, 14 Dec 2026): Word drafts of the SH-1 share certificates (post-5), the
 * FC-GPR company secretary certificate and declaration of the authorised person (post-7), and
 * one SH-4 for each share transfer (post-12). They are filled from what the project already
 * knows; anything unknown prints as a blank line. Signatures, stamps, place and date stay blank.
 */
export type ShareDoc = 'sh-1' | 'fcgpr-cs-certificate' | 'fcgpr-declaration' | 'sh-4';

export const SHARE_DOCS: readonly ShareDoc[] = ['sh-1', 'fcgpr-cs-certificate', 'fcgpr-declaration', 'sh-4'];

export function isShareDoc(value: string | null | undefined): value is ShareDoc {
  return (SHARE_DOCS as readonly string[]).includes(value ?? '');
}

const BLANK = '____________________';

const or = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? BLANK : String(v));
const rows = (r: Array<[string, string]>, labelWidth = 3600): Block => ({ table: r, labelWidth, width: TEXT_WIDTH });

function title(form: string, pursuant: string, heading: string): Block[] {
  return [
    { text: 'DRAFT', bold: true, center: true, size: 18, after: 120 },
    { text: form, bold: true, center: true, size: 26, after: 60 },
    { text: pursuant, center: true, size: 20, after: 120 },
    { text: heading, bold: true, underline: true, center: true, after: 240 },
  ];
}

function signatures(lines: string[]): Block[] {
  return [
    { text: '', after: 240 },
    rows([['Place', BLANK], ['Date', BLANK]], 1700),
    { text: '', after: 360 },
    ...lines.flatMap((l) => [{ text: 'Signature: ____________________________', after: 0 } as Block, { text: l, after: 240 } as Block]),
  ];
}

/** SH-1: one certificate page for each holder, numbered in subscriber order. */
export function sh1Blocks(f: ShareFacts): Block[] {
  const holders = f.holders.length ? f.holders : [{ name: '', address: null, shares: null, amount: null, foreign: false }];
  let next = 1;
  return holders.flatMap((h, i) => {
    const from = h.shares ? next : null;
    const to = h.shares ? next + h.shares - 1 : null;
    if (h.shares) next += h.shares;
    const page: Block[] = [
      ...title(
        'FORM NO. SH-1',
        '[Pursuant to sub-section (3) of section 46 of the Companies Act, 2013 and rule 5(2) of the Companies (Share Capital and Debentures) Rules, 2014]',
        'SHARE CERTIFICATE',
      ),
      { text: or(f.companyName), bold: true, center: true, after: 0 },
      { text: `CIN: ${or(f.cin)}`, center: true, after: 0 },
      { text: `Registered office: ${or(f.registeredOffice)}`, center: true, after: 240 },
      rows([
        ['Certificate number', String(i + 1)],
        ['Folio number', String(i + 1)],
        ['Name of the holder', or(h.name)],
        ['Kind of shares', 'Equity shares'],
        ['Number of shares', or(h.shares)],
        ['Distinctive numbers', from && to ? `${from} to ${to}` : BLANK],
        ['Nominal value per share (INR)', or(f.nominalValue)],
        ['Amount paid up per share (INR)', or(f.nominalValue)],
      ]),
      {
        text: 'This is to certify that the person named in this certificate is the registered holder of the shares described above in the company, subject to its memorandum and articles of association, and that the amount stated above has been paid up on each share.',
        justify: true,
        after: 120,
      },
      { text: 'Given under the common seal of the company, or signed by the persons authorised, on ____________________.', justify: true, after: 0 },
      ...signatures(['Director', 'Director', 'Company secretary or authorised person']),
    ];
    if (i > 0) page[0] = { ...(page[0] as object), pageBreakBefore: true } as Block;
    return page;
  });
}

/** FC-GPR: the certificate of the company secretary (or a practising company secretary). */
export function fcgprCsCertificateBlocks(f: ShareFacts): Block[] {
  return [
    ...title('FC-GPR', '[Foreign Exchange Management (Non-debt Instruments) Rules, 2019]', 'Certificate by the Company Secretary'),
    { text: `In respect of the issue of equity shares by ${or(f.companyName)} (CIN ${or(f.cin)}) to ${or(f.foreignInvestor.name)}, a person resident outside India, on ${or(f.allotmentDate)}, I certify that:`, justify: true, after: 160 },
    { text: '1. All the requirements of the Companies Act, 2013 have been complied with.', after: 60 },
    { text: '2. The terms and conditions of the Government approval, if any, have been complied with.', after: 60 },
    { text: '3. The company is eligible to issue shares under the Foreign Exchange Management (Non-debt Instruments) Rules, 2019.', after: 60 },
    { text: '4. The company has all the original certificates issued by authorised dealer banks in India showing receipt of the consideration.', after: 160 },
    rows([
      ['Foreign investor', or(f.foreignInvestor.name)],
      ['FIRC number', or(f.fircNumber)],
      ['Remittance date', or(f.remittanceDate)],
      ['Amount (INR)', or(f.remittanceAmount)],
      ['Authorised dealer bank', or(f.adBank)],
    ]),
    ...signatures(['Name: ____________________', 'Company secretary, membership number: __________', 'UDIN: ____________________']),
  ];
}

/** FC-GPR: the declaration of the authorised representative of the company. */
export function fcgprDeclarationBlocks(f: ShareFacts): Block[] {
  const shares = f.holders.filter((h) => h.foreign).reduce((n, h) => n + (h.shares ?? 0), 0);
  return [
    ...title('FC-GPR', '[Foreign Exchange Management (Non-debt Instruments) Rules, 2019]', 'Declaration by the authorised representative of the company'),
    { text: `We, ${or(f.companyName)}, declare that:`, after: 160 },
    { text: '1. We have followed the procedure for the issue of shares laid down under the FDI scheme as given in the Foreign Exchange Management (Non-debt Instruments) Rules, 2019.', justify: true, after: 60 },
    { text: '2. The investment is within the sectoral cap and the entry route, and the company meets the conditions that apply to its sector.', justify: true, after: 60 },
    { text: '3. The shares have been issued at a price not less than the price worked out under the pricing guidelines.', justify: true, after: 60 },
    { text: '4. The information given in this form is true and complete.', after: 160 },
    rows([
      ['Name of the foreign investor', or(f.foreignInvestor.name)],
      ['Address', or(f.foreignInvestor.address)],
      ['Registration number', or(f.foreignInvestor.registration)],
      ['Date of allotment', or(f.allotmentDate)],
      ['Number of equity shares', shares ? String(shares) : BLANK],
      ['Face value per share (INR)', or(f.nominalValue)],
    ]),
    ...signatures(['Name and designation of the authorised representative: ____________________']),
  ];
}

/** SH-4: one securities transfer form for the transfer at `index` (0-based). */
export function sh4Blocks(f: ShareFacts, index: number): Block[] {
  const t = f.transfers[index];
  return [
    ...title(
      'FORM NO. SH-4',
      '[Pursuant to section 56 of the Companies Act, 2013 and rule 11(1) of the Companies (Share Capital and Debentures) Rules, 2014]',
      'SECURITIES TRANSFER FORM',
    ),
    { text: `Date of execution: ${or(t?.executionDate)}`, after: 160 },
    {
      text: 'For the consideration stated below, the transferor named below transfers to the transferee named below the securities described below, on the conditions on which the transferor now holds them, and the transferee agrees to accept and hold them on those conditions.',
      justify: true,
      after: 160,
    },
    rows([
      ['CIN', or(f.cin)],
      ['Name of the company', or(f.companyName)],
      ['Name of the stock exchange', 'Not applicable'],
      ['Kind of securities', 'Equity shares'],
      ['Nominal value per share (INR)', or(f.nominalValue)],
      ['Amount paid up per share (INR)', or(f.nominalValue)],
      ['Number of shares', or(t?.shares)],
      ['Distinctive numbers', t?.distinctiveFrom || t?.distinctiveTo ? `${or(t?.distinctiveFrom)} to ${or(t?.distinctiveTo)}` : BLANK],
      ['Consideration received (INR)', or(t?.consideration)],
    ]),
    { text: 'Transferor', bold: true, after: 60 },
    rows([
      ['Name', or(t?.transferor)],
      ['Address', or(t?.transferorAddress)],
      ['Registered folio number', or(t?.folio)],
    ]),
    { text: 'Signature of the transferor: ____________________________', after: 120 },
    { text: 'Witness: name, address and signature ____________________________', after: 160 },
    { text: 'Transferee', bold: true, after: 60 },
    rows([
      ['Name', or(t?.transferee)],
      ['Address', or(t?.transfereeAddress)],
      ["Father's or spouse's name", BLANK],
      ['Occupation', BLANK],
      ['Existing folio number, if any', BLANK],
    ]),
    { text: 'Signature of the transferee: ____________________________', after: 160 },
    rows([
      ['Value of stamp affixed (INR)', or(t?.stampDuty)],
      ['Enclosures', 'Share certificate; other documents, if any'],
    ]),
  ];
}

export function shareDocDocx(doc: ShareDoc, facts: ShareFacts, index = 0): Buffer {
  switch (doc) {
    case 'sh-1':
      return simpleDocx(sh1Blocks(facts));
    case 'fcgpr-cs-certificate':
      return simpleDocx(fcgprCsCertificateBlocks(facts));
    case 'fcgpr-declaration':
      return simpleDocx(fcgprDeclarationBlocks(facts));
    case 'sh-4':
      return simpleDocx(sh4Blocks(facts, index));
  }
}

const DOC_NAMES: Record<ShareDoc, string> = {
  'sh-1': 'SH-1-share-certificates',
  'fcgpr-cs-certificate': 'FC-GPR-CS-certificate',
  'fcgpr-declaration': 'FC-GPR-declaration',
  'sh-4': 'SH-4',
};

export function shareDocFilename(doc: ShareDoc, companyName: string | null, index = 0): string {
  const company = (companyName ?? 'Company').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'Company';
  return `${DOC_NAMES[doc]}${doc === 'sh-4' ? `-${index + 1}` : ''}-draft-${company}.docx`;
}
