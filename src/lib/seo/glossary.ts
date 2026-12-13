/**
 * The glossary at /glossary: the forms, registrations and terms a company in India meets in its
 * first year. Each term has an anchor (#<id>) so feature pages can link to it. Keep each
 * definition to what the law requires; the product's own words live on the feature pages.
 *
 * A CA or CS at SBC reviews this list before it goes live and after any change in the law.
 */
export type GlossaryTerm = {
  id: string;
  term: string;
  /** The long form, when the term is an abbreviation. */
  expansion?: string;
  definition: string;
  area: 'Incorporation' | 'MCA filings' | 'Tax' | 'Labour' | 'Trade' | 'RBI and FEMA' | 'General';
  /** A feature page that tracks this term. */
  link?: string;
};

export const GLOSSARY: GlossaryTerm[] = [
  // Incorporation
  {
    id: 'spice-plus',
    term: 'SPICe+',
    expansion: 'Simplified Proforma for Incorporating Company Electronically Plus',
    definition:
      'The MCA web form used to incorporate a company in India. Part A reserves the name; Part B carries the incorporation details and, through linked forms, applies for PAN, TAN, EPFO, ESIC and other registrations.',
    area: 'Incorporation',
    link: '/features/company-incorporation',
  },
  {
    id: 'run',
    term: 'RUN',
    expansion: 'Reserve Unique Name',
    definition:
      'The MCA web service to reserve a name for a new company or for a change of name. An approved name for a new company is reserved for 20 days.',
    area: 'Incorporation',
    link: '/features/company-incorporation',
  },
  {
    id: 'agile-pro-s',
    term: 'AGILE-PRO-S',
    definition:
      'The linked web form filed with SPICe+ Part B. It applies for GSTIN, EPFO and ESIC registration, professional tax registration in some states, and the opening of a bank account.',
    area: 'Incorporation',
    link: '/features/company-incorporation',
  },
  {
    id: 'moa',
    term: 'MOA',
    expansion: 'Memorandum of Association',
    definition:
      'The charter of a company: its name, registered state, objects, liability and capital. It is filed electronically with SPICe+ as e-MOA (INC-33).',
    area: 'Incorporation',
  },
  {
    id: 'aoa',
    term: 'AOA',
    expansion: 'Articles of Association',
    definition:
      'The rules for the internal management of a company, such as how directors are appointed and how shares are transferred. It is filed electronically with SPICe+ as e-AOA (INC-34).',
    area: 'Incorporation',
  },
  {
    id: 'dir-2',
    term: 'DIR-2',
    definition: 'The written consent of a person to act as a director of a company.',
    area: 'Incorporation',
  },
  {
    id: 'inc-9',
    term: 'INC-9',
    definition:
      'The declaration by each subscriber and first director that they are not convicted of an offence connected with company promotion or management, and that the documents filed are correct.',
    area: 'Incorporation',
  },
  {
    id: 'din',
    term: 'DIN',
    expansion: 'Director Identification Number',
    definition:
      'The unique number allotted by the MCA to a person appointed as a director. Up to three first directors can get a DIN through SPICe+.',
    area: 'Incorporation',
  },
  {
    id: 'dsc',
    term: 'DSC',
    expansion: 'Digital Signature Certificate',
    definition:
      'The electronic signature that directors and professionals use to sign forms filed on the MCA and other government portals.',
    area: 'Incorporation',
  },
  {
    id: 'cin',
    term: 'CIN',
    expansion: 'Corporate Identity Number',
    definition: 'The 21-character number the Registrar of Companies gives a company in its Certificate of Incorporation.',
    area: 'Incorporation',
  },
  // MCA filings
  {
    id: 'inc-20a',
    term: 'INC-20A',
    definition:
      'The declaration for commencement of business. A company with share capital files it within 180 days of incorporation, with proof that subscribers paid for their shares.',
    area: 'MCA filings',
    link: '/features/post-incorporation-checklist',
  },
  {
    id: 'inc-22',
    term: 'INC-22',
    definition:
      'The form that confirms or changes the registered office of a company. A new company must have its registered office within 30 days of incorporation.',
    area: 'MCA filings',
    link: '/features/post-incorporation-checklist',
  },
  {
    id: 'adt-1',
    term: 'ADT-1',
    definition:
      'The notice of appointment of an auditor. The board appoints the first auditor within 30 days of incorporation.',
    area: 'MCA filings',
    link: '/features/post-incorporation-checklist',
  },
  {
    id: 'sh-1',
    term: 'SH-1',
    definition:
      'The format of a share certificate. A new company issues share certificates to its subscribers within 60 days of incorporation.',
    area: 'MCA filings',
    link: '/features/post-incorporation-checklist',
  },
  {
    id: 'dir-3-kyc',
    term: 'DIR-3 KYC',
    definition: 'The KYC of every person who holds a DIN, filed with the MCA as the rules require.',
    area: 'MCA filings',
    link: '/features/compliance-calendar',
  },
  {
    id: 'dpt-3',
    term: 'DPT-3',
    definition:
      'The return of deposits and of outstanding money received that is not a deposit, filed every year by 30 June.',
    area: 'MCA filings',
    link: '/features/compliance-calendar',
  },
  {
    id: 'msme-1',
    term: 'MSME-1',
    definition:
      'The half-yearly return of amounts owed to micro and small enterprises for more than 45 days, filed by 30 April and 31 October.',
    area: 'MCA filings',
    link: '/features/compliance-calendar',
  },
  {
    id: 'aoc-4',
    term: 'AOC-4',
    definition: 'The form to file the financial statements of a company, within 30 days of the annual general meeting.',
    area: 'MCA filings',
    link: '/features/compliance-calendar',
  },
  {
    id: 'mgt-7',
    term: 'MGT-7',
    definition:
      'The annual return of a company, filed within 60 days of the annual general meeting. Small companies and one person companies file MGT-7A.',
    area: 'MCA filings',
    link: '/features/compliance-calendar',
  },
  {
    id: 'roc',
    term: 'ROC',
    expansion: 'Registrar of Companies',
    definition: 'The office of the MCA that registers companies and receives their filings, one for each state or region.',
    area: 'MCA filings',
  },
  // Tax
  {
    id: 'gstr-1',
    term: 'GSTR-1',
    definition: 'The GST return of outward supplies. Monthly filers file it by the 11th of the next month.',
    area: 'Tax',
    link: '/features/compliance-calendar',
  },
  {
    id: 'gstr-3b',
    term: 'GSTR-3B',
    definition: 'The summary GST return in which tax is paid. Monthly filers file it by the 20th of the next month.',
    area: 'Tax',
    link: '/features/compliance-calendar',
  },
  {
    id: 'gstr-9',
    term: 'GSTR-9',
    definition: 'The annual GST return, filed by 31 December after the financial year, where the taxpayer must file it.',
    area: 'Tax',
    link: '/features/compliance-calendar',
  },
  {
    id: 'lut',
    term: 'LUT',
    expansion: 'Letter of Undertaking',
    definition:
      'The undertaking filed on the GST portal, in form GST RFD-11, to export goods or services without paying IGST. It is filed for each financial year.',
    area: 'Tax',
    link: '/features/registrations',
  },
  {
    id: 'tds',
    term: 'TDS',
    expansion: 'Tax Deducted at Source',
    definition:
      'Income tax deducted by the payer when making a payment. Tax deducted in a month is paid by the 7th of the next month (30 April for March), and TDS returns are filed every quarter.',
    area: 'Tax',
    link: '/features/compliance-calendar',
  },
  {
    id: 'pt',
    term: 'Professional tax',
    definition: 'A tax on employment levied by some states, deducted from salaries and paid on the schedule each state sets.',
    area: 'Tax',
    link: '/features/registrations',
  },
  // Labour
  {
    id: 'pf',
    term: 'PF',
    expansion: 'Employees’ Provident Fund',
    definition:
      'The retirement savings scheme run by the EPFO. An establishment with 20 or more employees must register, and contributions are paid every month by the 15th.',
    area: 'Labour',
    link: '/features/registrations',
  },
  {
    id: 'esi',
    term: 'ESI',
    expansion: 'Employees’ State Insurance',
    definition:
      'The health insurance scheme run by the ESIC for employees up to a wage limit. An establishment with 10 or more employees in a covered area must register, and contributions are paid every month by the 15th.',
    area: 'Labour',
    link: '/features/registrations',
  },
  // Trade
  {
    id: 'iec',
    term: 'IEC',
    expansion: 'Importer Exporter Code',
    definition: 'The ten-character code from the DGFT that a business needs to import or export goods, and for some service exports.',
    area: 'Trade',
    link: '/features/registrations',
  },
  {
    id: 'lei',
    term: 'LEI',
    expansion: 'Legal Entity Identifier',
    definition:
      'The global 20-character code for a legal entity. The RBI requires it for some large-value payments and cross-border transactions.',
    area: 'Trade',
    link: '/features/registrations',
  },
  // RBI and FEMA
  {
    id: 'fc-gpr',
    term: 'FC-GPR',
    definition:
      'The report to the RBI, on the FIRMS portal, of shares or other capital instruments issued to a person resident outside India. It is filed within 30 days of the issue.',
    area: 'RBI and FEMA',
    link: '/features/post-incorporation-checklist',
  },
  {
    id: 'fc-trs',
    term: 'FC-TRS',
    definition:
      'The report to the RBI of a transfer of capital instruments between a person resident in India and a person resident outside India, filed within 60 days of the transfer or of the payment, whichever is earlier.',
    area: 'RBI and FEMA',
    link: '/features/registrations',
  },
  {
    id: 'fla',
    term: 'FLA return',
    expansion: 'Annual Return on Foreign Liabilities and Assets',
    definition:
      'The annual return to the RBI by every Indian company that has received foreign direct investment or made overseas direct investment, filed by 15 July.',
    area: 'RBI and FEMA',
    link: '/features/compliance-calendar',
  },
  // General
  {
    id: 'vcfo',
    term: 'vCFO',
    expansion: 'Virtual Chief Financial Officer',
    definition:
      'An outsourced CFO, usually a CA or finance firm, who runs a company’s finance, reporting and compliance part-time or on a retainer instead of as a full-time employee.',
    area: 'General',
    link: '/solutions/vcfo-software',
  },
  {
    id: 'gcc',
    term: 'GCC',
    expansion: 'Global Capability Centre',
    definition:
      'An offshore centre that a multinational sets up, often as an Indian subsidiary, to run technology, operations or other work for the group.',
    area: 'General',
    link: '/solutions/foreign-subsidiary-india',
  },
];

export const GLOSSARY_AREAS: GlossaryTerm['area'][] = [
  'Incorporation',
  'MCA filings',
  'Tax',
  'Labour',
  'Trade',
  'RBI and FEMA',
  'General',
];
