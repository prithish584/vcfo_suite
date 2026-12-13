/**
 * The feature and solution pages: one page per thing a firm searches for. The words come from the
 * landing page and the product as built (src/data/checklist.ts, the registrations catalogue, the
 * compliance calendar); nothing here describes a feature the app does not have. When a feature
 * changes, change its page here and set `updated` to the day.
 *
 * Each page is rendered by src/components/marketing/seo/MarketingArticle.tsx at /features/<slug>
 * or /solutions/<slug>, and listed in the sitemap through PUBLIC_PAGES.
 */

export type PageSection = {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
};

export type PageImage = { src: string; alt: string; width: number; height: number };

export type MarketingPageData = {
  kind: 'features' | 'solutions';
  slug: string;
  /** Short name for links, breadcrumbs and the hub cards. */
  name: string;
  /** Title for the browser tab and search results, without " | VCFO Suite". */
  title: string;
  description: string;
  /** One line for llms.txt and the hub card. */
  summary: string;
  h1: string;
  intro: string;
  image?: PageImage;
  sections: PageSection[];
  faq: { q: string; a: string }[];
  /** Paths of the related pages linked at the foot of the page. */
  related: string[];
  updated: string;
};

const HERO_INCORPORATION: PageImage = {
  src: '/landing/hero-incorporation.webp',
  alt: 'VCFO Suite client portal, incorporation view: days to the Certificate of Incorporation, steps done, the current steps with who holds each one, and what is up next.',
  width: 2400,
  height: 1376,
};
const CALENDAR: PageImage = {
  src: '/landing/calendar-client.webp',
  alt: 'Compliance calendar month view in VCFO Suite: a grid of the month with each statutory filing on its due date.',
  width: 2268,
  height: 1258,
};
const FILINGS: PageImage = {
  src: '/landing/filings-client.webp',
  alt: 'Client filings view in VCFO Suite: filings by month for the financial year, progress by area, and each filing with its status and acknowledgement.',
  width: 2000,
  height: 1622,
};
const ASK: PageImage = {
  src: '/landing/ask-vcfo.webp',
  alt: "Ask VCFO panel inside the client portal, answering from the client's own project data, with suggested questions.",
  width: 760,
  height: 1120,
};

export const FEATURE_PAGES: MarketingPageData[] = [
  {
    kind: 'features',
    slug: 'company-incorporation',
    name: 'Company incorporation',
    title: 'Company Incorporation Software (SPICe+)',
    description:
      'Track private company incorporation in India from name reservation to the certificate: one questionnaire, generated MCA documents and a shared SPICe+ checklist.',
    summary: 'Incorporation from the client questionnaire to the Certificate of Incorporation, step by step, with generated documents.',
    h1: 'Company incorporation, from a name on a wish list to the certificate',
    intro:
      'VCFO Suite runs a private company incorporation in India as one shared checklist. The client answers one questionnaire, the firm drafts and files, and the Ministry of Corporate Affairs (MCA) approves. Every step shows who holds it, when it is due and the document that proves it.',
    image: HERO_INCORPORATION,
    sections: [
      {
        heading: 'One questionnaire, answered once',
        paragraphs: [
          'The client gives the names they like, the directors, the share capital, the registered office and the parent company in one questionnaire. Every document after this is generated from those answers, so nobody retypes a director name or a capital figure into a second form.',
        ],
      },
      {
        heading: 'The incorporation steps, in order',
        bullets: [
          'Board resolution: the firm drafts it from the answers; the client signs it on the parent letterhead and uploads it, and the project lead checks it.',
          'Name reservation: the firm files the name application (RUN or SPICe+ Part A). The approved name is held for 20 days while the rest is prepared.',
          'Documents: the memorandum (MOA), the articles (AOA), each director’s consent (DIR-2) and declaration (INC-9) and the subscriber sheets are generated, then signed with each director’s digital signature (DSC).',
          'Filing: the firm files SPICe+ Part B with AGILE-PRO-S and answers any MCA remarks.',
          'Certificate: the Certificate of Incorporation arrives with the CIN, PAN and TAN, and the post-incorporation clock starts.',
        ],
      },
      {
        heading: 'What the client sees',
        paragraphs: [
          'The client portal shows the days to the certificate, the steps done, the steps that wait on the client, and what comes next. The client uploads and approves from the same screen instead of an email thread, and reads the same status words the firm reads.',
        ],
      },
      {
        heading: 'Built for foreign subsidiaries too',
        paragraphs: [
          'Many incorporations are Indian subsidiaries of a foreign parent, or a global capability centre (GCC). The parent entity, the Indian team and the firm log in to the same record, and the FEMA steps that follow, such as FC-GPR, are tracked on the same timeline.',
        ],
      },
    ],
    faq: [
      {
        q: 'Which MCA forms does VCFO Suite generate for incorporation?',
        a: 'The board resolution, the MOA and AOA, DIR-2 and INC-9 for each director, and the subscriber sheets are generated from the client questionnaire. The firm still reviews each document and files SPICe+ on the MCA portal.',
      },
      {
        q: 'Does VCFO Suite file SPICe+ on the MCA portal for us?',
        a: 'No. The firm files on the MCA portal. VCFO Suite holds the checklist, the documents and the status, and shows each step to the client.',
      },
      {
        q: 'Can the foreign parent company see the incorporation?',
        a: 'Yes. The parent entity, the Indian team and the firm can all log in to the same engagement, each with access scoped by role.',
      },
    ],
    related: ['/features/post-incorporation-checklist', '/features/client-portal', '/solutions/foreign-subsidiary-india'],
    updated: '2026-12-13',
  },
  {
    kind: 'features',
    slug: 'post-incorporation-checklist',
    name: 'First 45 days',
    title: 'Post-Incorporation Checklist: First 45 Days',
    description:
      'The 11 post-incorporation steps after the certificate: bank account, first board meeting, ADT-1, INC-22, SH-1, FC-GPR and INC-20A, each with its legal clock.',
    summary: 'The eleven steps after the Certificate of Incorporation, with the legal deadline for each and a reminder before it.',
    h1: 'The first 45 days after the certificate of incorporation',
    intro:
      'Eleven steps start the day the Certificate of Incorporation arrives. The law allows up to 180 days for some of them; a firm that runs them in VCFO Suite closes all eleven in about 45 days, and the portal still counts every statutory deadline and sends a reminder before each one runs out.',
    sections: [
      {
        heading: 'Day 0: the certificate',
        paragraphs: ['The CIN, PAN and TAN arrive with the certificate. Every clock below starts on this date.'],
      },
      {
        heading: 'By day 7: bank account, letterhead and name board',
        paragraphs: [
          'The bank account opens as soon as the bank clears KYC. The law gives 30 days for the name board and the stationery; the bank sets no clock.',
        ],
      },
      {
        heading: 'By day 15: the first board meeting',
        paragraphs: [
          'The first board meeting appoints the first auditor (ADT-1), confirms the registered office (INC-22) and records the nominee shareholder declarations (MGT-4, MGT-5 and MGT-6). The law gives 30 days.',
        ],
      },
      {
        heading: 'By day 30: capital in and share certificates',
        paragraphs: [
          'The subscribers, often the parent company, send the subscription money, the shares are allotted and the share certificates (SH-1) are issued. The law gives 60 days for SH-1.',
        ],
      },
      {
        heading: 'By day 45: FC-GPR and commencement of business',
        paragraphs: [
          'Where foreign capital came in, FC-GPR goes to the RBI within 30 days of allotment. INC-20A, the declaration for commencement of business, is filed; the law gives 180 days. Then the company may start business and the registrations begin.',
        ],
      },
      {
        heading: 'Why the day targets are shorter than the law',
        paragraphs: [
          'The day targets assume the bank clears KYC and the capital arrives on time. Finishing early leaves room when one of them is late. The client sees the same countdown the project lead sees, so nobody is surprised by a deadline.',
        ],
      },
    ],
    faq: [
      {
        q: 'What is the deadline for INC-20A?',
        a: 'INC-20A, the declaration for commencement of business, must be filed within 180 days of incorporation. VCFO Suite targets day 45 and reminds the owner before the statutory date.',
      },
      {
        q: 'When must the first auditor be appointed?',
        a: 'The board appoints the first auditor within 30 days of incorporation, and the appointment is reported on ADT-1. VCFO Suite puts both on the checklist with their dates.',
      },
      {
        q: 'Is FC-GPR needed for every new company?',
        a: 'No. FC-GPR reports shares issued to a person resident outside India. A company with no foreign capital never sees it in VCFO Suite.',
      },
    ],
    related: ['/features/company-incorporation', '/features/registrations', '/features/compliance-calendar'],
    updated: '2026-12-13',
  },
  {
    kind: 'features',
    slug: 'registrations',
    name: 'Registrations',
    title: 'GST, PF, ESI, IEC and FEMA Registration Tracker',
    description:
      'Track 32 registrations, reportings and MCA filings across company law, tax, labour, trade, RBI/FEMA and IP, each switched on only where it applies.',
    summary: 'Thirty-two registrations and reportings in six areas, each switched on only where it applies to the company.',
    h1: 'Every registration the company needs, and none it does not',
    intro:
      'VCFO Suite tracks thirty-two registrations, reportings and MCA filings across six areas. The firm switches on the ones that apply to the company, and each becomes a step with an owner, a due date and the document that proves it.',
    sections: [
      {
        heading: 'Company law (MCA)',
        bullets: ['ADT-1', 'INC-20A', 'INC-22', 'DIR-3 KYC', 'DPT-3', 'MSME-1', 'AOC-4', 'MGT-7'],
      },
      { heading: 'Tax', bullets: ['PAN and TAN', 'GST registration', 'LUT for exports', 'Professional tax'] },
      {
        heading: 'Labour',
        bullets: ['Provident Fund (PF)', 'Employees’ State Insurance (ESI)', 'Shops and Establishment', 'Contract labour (CLRA)', 'POSH internal committee'],
      },
      {
        heading: 'Trade',
        bullets: ['Import Export Code (IEC)', 'ICEGATE', 'Trade licence', 'MSME (Udyam)', 'Legal Entity Identifier (LEI)', 'STPI', 'Sector regulator licence'],
      },
      { heading: 'RBI and FEMA', bullets: ['FC-GPR', 'FDI reporting', 'ODI reporting', 'FLA return', 'FC-TRS'] },
      { heading: 'Intellectual property', bullets: ['Trademark', 'Trademark renewal', 'Patent'] },
      {
        heading: 'Only what applies',
        paragraphs: [
          'A software subsidiary with no exports never sees IEC or ICEGATE. A company with no foreign capital never sees FC-GPR. The MCA filings run on their own clocks from the certificate date and the financial year, and then move into the compliance calendar.',
        ],
      },
    ],
    faq: [
      {
        q: 'Which registrations does a new private limited company need in India?',
        a: 'It depends on the business. Most need PAN and TAN, GST once turnover or the business type requires it, professional tax in many states, and PF and ESI once headcount crosses the thresholds. Exporters need an IEC and often an LUT. VCFO Suite lists every one and the firm switches on those that apply.',
      },
      {
        q: 'Does VCFO Suite file the registrations on the government portals?',
        a: 'The firm files on each portal. VCFO Suite tracks each registration as a step with its owner, its date, the documents it needs and the certificate once issued.',
      },
    ],
    related: ['/features/post-incorporation-checklist', '/features/compliance-calendar', '/glossary'],
    updated: '2026-12-13',
  },
  {
    kind: 'features',
    slug: 'compliance-calendar',
    name: 'Compliance calendar',
    title: 'Statutory Compliance Calendar Software (India)',
    description:
      'A statutory compliance calendar for every client company: MCA, GST, Income tax, Payroll, FEMA and Labour due dates, with owners, reminders and proof of filing.',
    summary: 'Every statutory due date of the financial year, by regulator, with an owner, a reminder and the filed acknowledgement.',
    h1: 'A statutory compliance calendar that runs itself',
    intro:
      'A private company files something almost every week of the year. VCFO Suite generates each company’s compliance calendar from its certificate date and the registrations it holds, and every filing gets a due date, an owner and a reminder. Nothing depends on someone remembering.',
    image: CALENDAR,
    sections: [
      {
        heading: 'What a financial year looks like',
        bullets: [
          'GST: GSTR-1 by the 11th and GSTR-3B by the 20th every month for monthly filers, and the GSTR-9 annual return.',
          'Income tax: TDS paid by the 7th of each month, TDS returns each quarter, advance tax in June, September, December and March, and Form 16.',
          'MCA: MBP-1 and DIR-8 at the first board meeting of the year, MSME-1 twice a year, DPT-3, DIR-3 KYC, and AOC-4 and MGT-7 after the annual general meeting.',
          'Labour and payroll: professional tax, PF and ESI every month.',
          'RBI: the FLA return by 15 July for every company with foreign investment.',
        ],
      },
      {
        heading: 'Due date, reminder, proof',
        paragraphs: [
          'Each filing carries its statutory due date. Before it is due, the owner of the step gets an email, and a WhatsApp reminder where the person has agreed to one. Email is always the record. Once filed, the acknowledgement is attached to the row, so the proof sits beside the date.',
        ],
      },
      {
        heading: 'The same year, inside the portal',
        paragraphs: [
          'The client sees one month at a time, filtered by regulator, with the next deadline counting down. The filings list shows each row with its due date, frequency, status word and acknowledgement. Overdue is a word in red, never a surprise.',
        ],
      },
    ],
    faq: [
      {
        q: 'Are the due dates in the calendar updated when the government extends a deadline?',
        a: 'Statutory dates are set from the law and the firm can move a due date when a deadline is extended. The client then sees the new date.',
      },
      {
        q: 'Which regulators does the compliance calendar cover?',
        a: 'MCA, GST, Income tax, Payroll, FEMA and Labour obligations for the financial year, generated from the certificate date and the registrations the company holds.',
      },
      {
        q: 'How are reminders sent?',
        a: 'Every due date emails the owner of the step. With consent, a WhatsApp reminder goes out as well. The email is always the record.',
      },
    ],
    related: ['/features/registrations', '/features/client-portal', '/solutions/vcfo-software'],
    updated: '2026-12-13',
  },
  {
    kind: 'features',
    slug: 'client-portal',
    name: 'Client portal',
    title: 'Client Compliance Portal for CA and CS Firms',
    description:
      'Give clients one portal to see what waits on them, upload documents, approve resolutions and track every filing, instead of chasing them on email and WhatsApp.',
    summary: 'The client portal: what waits on the client, uploads, approvals, filings and an audit trail, on the same record as the firm.',
    h1: 'A client portal that ends the email chase',
    intro:
      'In VCFO Suite the firm and the client read one record. The client sees what is waiting on them, what the firm holds and when the next filing is due, and acts on it from one screen.',
    image: FILINGS,
    sections: [
      {
        heading: 'What the client does in the portal',
        bullets: [
          'Answers the incorporation questionnaire once.',
          'Uploads the documents each step asks for.',
          'Approves board resolutions and signs with a DSC.',
          'Watches the timeline and the filings list, with the acknowledgement of each filing.',
          'Asks Ask VCFO, or the people named on the engagement.',
        ],
      },
      {
        heading: 'Every step has an owner, a date and a proof',
        paragraphs: [
          'Work enters as a step, a filing or a document request. The firm reviews it, and it leaves as a status word with a date behind it. The owner is the client, the firm or MCA, never "someone". The client reads the same word the firm reads.',
        ],
      },
      {
        heading: 'Security the client can trust',
        bullets: [
          'Hosted in India, on AWS in the Mumbai region, with encrypted storage.',
          'Portal and registration logins are stored encrypted and shown only to the people on the engagement.',
          'Every change is logged with who and when, and clients can read their own trail.',
          'Access is scoped by role, so a client sees only their own companies.',
        ],
      },
    ],
    faq: [
      {
        q: 'Can a client see other clients of the firm?',
        a: 'No. Access is scoped by role, so a client sees only their own companies and the firm’s people assigned to them.',
      },
      {
        q: 'Do clients need training to use the portal?',
        a: 'The portal shows the client only what waits on them, with plain status words, and Ask VCFO answers questions about their own project.',
      },
    ],
    related: ['/features/ask-vcfo', '/features/compliance-calendar', '/roles'],
    updated: '2026-12-13',
  },
  {
    kind: 'features',
    slug: 'ask-vcfo',
    name: 'Ask VCFO',
    title: 'Ask VCFO: AI Compliance Assistant',
    description:
      'Ask VCFO answers where an incorporation stands, which documents are missing and when a filing is due, from the client’s own engagement data, not a brochure.',
    summary: 'Ask VCFO, the assistant that answers from the project record and hands anything else to the firm with context.',
    h1: 'Ask VCFO answers from the project, not from a brochure',
    intro:
      'A client asks where the incorporation stands, which documents are missing or when a filing is due, and gets the answer from their own engagement data. Anything the assistant cannot answer is handed to the firm’s team with the context attached.',
    image: ASK,
    sections: [
      {
        heading: 'Questions it answers',
        bullets: ['What is my next step?', 'Where is my incorporation now?', 'Which documents are missing?', 'When is the next filing due?'],
      },
      {
        heading: 'For the firm’s team',
        paragraphs: [
          'Staff use Ask VCFO to find a client’s record, read documents in the engagement and draft the next step. Answers come from the firm’s own data, scoped to what that person may see.',
        ],
      },
      {
        heading: 'Hand-off, not guesswork',
        paragraphs: [
          'When the record does not hold the answer, Ask VCFO does not invent one. It passes the question to the people on the engagement with the context attached, so the client gets a real answer from the firm.',
        ],
      },
    ],
    faq: [
      {
        q: 'Does Ask VCFO see other clients’ data?',
        a: 'No. It answers from the data the person asking may see, scoped by their role and their engagements.',
      },
      {
        q: 'What happens when Ask VCFO does not know the answer?',
        a: 'It hands the question to the firm’s team with the context attached, instead of guessing.',
      },
    ],
    related: ['/features/client-portal', '/features/company-incorporation', '/solutions/vcfo-software'],
    updated: '2026-12-13',
  },
];

export const SOLUTION_PAGES: MarketingPageData[] = [
  {
    kind: 'solutions',
    slug: 'vcfo-software',
    name: 'vCFO software',
    title: 'Virtual CFO Software for CA Firms in India',
    description:
      'Practice software for virtual CFO firms in India: client compliance, incorporation, registrations and filings for every company you run, on one record.',
    summary: 'How a virtual CFO (vCFO) or CA firm runs compliance for all its client companies in VCFO Suite.',
    h1: 'Software for virtual CFO firms that keep companies compliant',
    intro:
      'A virtual CFO (vCFO) firm runs finance and compliance for many companies at once. VCFO Suite gives the firm one record per company: incorporation, registrations, the statutory calendar and every filing, with the client on the same page.',
    sections: [
      {
        heading: 'One view of every client company',
        paragraphs: [
          'The admin sees every client with its stage, its manager, who it is waiting on and the next date. Managers see each lead’s workload and on-time rate. Project leads get today’s action queue across every company they run.',
        ],
      },
      {
        heading: 'What the firm runs in VCFO Suite',
        bullets: [
          'Company incorporation, from the questionnaire to the certificate.',
          'The first 45 days after incorporation.',
          'Thirty-two registrations and reportings, switched on per company.',
          'The yearly statutory calendar: MCA, GST, Income tax, Payroll, FEMA and Labour.',
          'A client portal for uploads, approvals and status.',
          'Ask VCFO, an assistant that answers from the record.',
        ],
      },
      {
        heading: 'Built by a firm that files',
        paragraphs: [
          'Steadfast Business Consulting LLP (SBC), a compliance and advisory practice in Hyderabad, built VCFO Suite and runs its own client engagements on it every day.',
        ],
      },
      {
        heading: 'Compared with spreadsheets and generic task tools',
        bullets: [
          'Every incorporation step tracked, from name to certificate.',
          'The client sees what waits on them, live.',
          'MCA, GST, Income tax, Payroll, FEMA and Labour on one calendar.',
          'Late filings flagged before the fees build up.',
          'Each step has an owner, a date and a proof.',
        ],
      },
    ],
    faq: [
      {
        q: 'What is a virtual CFO?',
        a: 'A virtual CFO (vCFO) is an outsourced chief financial officer, usually a CA or finance firm, who runs a company’s finance, reporting and compliance part-time or on a retainer instead of as a full-time employee.',
      },
      {
        q: 'Who in the firm uses VCFO Suite?',
        a: 'Admins, managers and project leads in the firm, and the firm’s clients through the client portal. Each role sees the pages and data that belong to it.',
      },
    ],
    related: ['/features/compliance-calendar', '/features/client-portal', '/roles'],
    updated: '2026-12-13',
  },
  {
    kind: 'solutions',
    slug: 'foreign-subsidiary-india',
    name: 'Foreign subsidiaries and GCCs',
    title: 'Foreign Subsidiary and GCC Setup in India',
    description:
      'For foreign parents setting up an Indian subsidiary or global capability centre (GCC): incorporation, FC-GPR, FLA and each Indian filing, seen by the parent.',
    summary: 'How a foreign parent and its Indian firm run a subsidiary or GCC setup and its yearly compliance in VCFO Suite.',
    h1: 'An Indian subsidiary or GCC, set up and kept compliant',
    intro:
      'Foreign companies setting up an Indian subsidiary or a global capability centre (GCC) need incorporation, FEMA reporting and a year of Indian filings done right, often from another time zone. In VCFO Suite the parent entity, the Indian team and the firm share one record.',
    sections: [
      {
        heading: 'Incorporation with the parent in the loop',
        paragraphs: [
          'The parent answers the questionnaire, signs the board resolution on its letterhead and uploads it. The firm generates the MOA, AOA, DIR-2 and INC-9 and files SPICe+, and the parent sees every step and who holds it.',
        ],
      },
      {
        heading: 'FEMA and RBI reporting',
        bullets: [
          'FC-GPR within 30 days of allotting shares to the parent.',
          'The FLA return every year by 15 July.',
          'FC-TRS when shares change hands between a resident and a non-resident.',
          'ODI reporting where the Indian company invests abroad.',
        ],
      },
      {
        heading: 'A year of Indian compliance the parent can see',
        paragraphs: [
          'After incorporation, the compliance calendar covers MCA, GST, Income tax, Payroll, FEMA and Labour. The parent’s finance team sees each filing’s status and acknowledgement without asking for a report.',
        ],
      },
    ],
    faq: [
      {
        q: 'Can the foreign parent log in?',
        a: 'Yes. The parent entity, the Indian team and the firm can all log in to the same engagement, each with access scoped by role.',
      },
      {
        q: 'Where is the data hosted?',
        a: 'On AWS in the Mumbai region, with encrypted storage.',
      },
    ],
    related: ['/features/company-incorporation', '/features/post-incorporation-checklist', '/features/registrations'],
    updated: '2026-12-13',
  },
];

export const MARKETING_PAGES: MarketingPageData[] = [...FEATURE_PAGES, ...SOLUTION_PAGES];

export function marketingPath(page: Pick<MarketingPageData, 'kind' | 'slug'>): string {
  return `/${page.kind}/${page.slug}`;
}

export function findMarketingPage(kind: MarketingPageData['kind'], slug: string): MarketingPageData | undefined {
  return MARKETING_PAGES.find((p) => p.kind === kind && p.slug === slug);
}
