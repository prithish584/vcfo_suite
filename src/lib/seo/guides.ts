/**
 * Guides: long articles that answer the questions a firm or a founder searches for. They are the
 * content that earns links and ranks over time, so each one follows two rules:
 *
 * 1. A person writes or edits it, and a named Chartered Accountant or Company Secretary reviews it.
 *    The reviewer's name, credential and review date show on the page and in its structured data.
 * 2. Nothing goes live until that review is done. A guide with `status: 'draft'`, or with no
 *    reviewer, does not render (404), is not in the sitemap or llms.txt, and is not linked.
 *
 * Google treats mass-produced, unreviewed AI text as spam. The drafts below were written as a
 * starting point; the reviewer checks every date and form against the law on the review day.
 */
import type { PageSection } from './marketing-pages';

export type Author = {
  /** URL slug, for example "priya-sharma" → /authors/priya-sharma. */
  id: string;
  name: string;
  jobTitle: string;
  /** For example "Chartered Accountant (ICAI membership 123456)". Shown on the page. */
  credential: string;
  /** Two sentences, 110 to 160 characters: shown on the author page and as its search snippet. */
  bio: string;
  /** Public profile pages of the same person, such as LinkedIn or the ICAI directory. */
  sameAs: string[];
};

/**
 * The people who write and review guides. SBC adds each person here, with their consent, before
 * their first guide goes live. An author page exists only for a person with a published guide.
 */
export const AUTHORS: Author[] = [];

export type Guide = {
  slug: string;
  title: string;
  description: string;
  summary: string;
  h1: string;
  intro: string;
  status: 'draft' | 'published';
  /** Author id from AUTHORS; omit to credit the firm (Steadfast Business Consulting LLP). */
  author?: string;
  /** Reviewer id from AUTHORS. Required before a guide may be published. */
  reviewer?: string;
  /** YYYY-MM-DD. */
  published?: string;
  /** YYYY-MM-DD: the day the words last changed. */
  updated: string;
  /** YYYY-MM-DD: the day the reviewer last checked the guide against the law. */
  reviewed?: string;
  sections: PageSection[];
  faq: { q: string; a: string }[];
  /** Paths of public pages linked at the foot of the guide. */
  related: string[];
};

export const GUIDES: Guide[] = [
  {
    slug: 'private-limited-company-annual-compliance-calendar',
    title: 'Private Limited Company Compliance Calendar',
    description:
      'Every recurring filing of a private limited company in India in a financial year: MCA, GST, income tax, payroll and RBI dates, month by month, by form.',
    summary: 'The recurring MCA, GST, income tax, payroll and RBI filings of a private limited company, month by month.',
    h1: 'The annual compliance calendar of a private limited company in India',
    intro:
      'A private limited company in India files with at least four regulators every year. This guide lists the recurring filings in date order, so a founder or a finance team can see the year on one page. Dates are the statutory dates; the government sometimes extends them.',
    status: 'draft',
    updated: '2026-12-13',
    sections: [
      {
        heading: 'Every month',
        bullets: [
          'TDS: deposit tax deducted in the month by the 7th of the next month (for March, by 30 April).',
          'GSTR-1: monthly filers file outward supplies by the 11th of the next month.',
          'GSTR-3B: monthly filers file the summary return and pay tax by the 20th of the next month.',
          'PF and ESI: pay contributions by the 15th of the next month, once registered.',
          'Professional tax: pay on the schedule your state sets, in states that levy it.',
        ],
      },
      {
        heading: 'Every quarter',
        bullets: [
          'TDS returns: file Form 24Q (salaries) and 26Q (other payments) by 31 July, 31 October, 31 January and 31 May.',
          'Advance tax: pay instalments by 15 June, 15 September, 15 December and 15 March.',
          'Board meetings: hold at least four in a year, with no more than 120 days between two meetings (small companies and one person companies have lighter rules).',
        ],
      },
      {
        heading: 'Once a year: MCA',
        bullets: [
          'MSME-1: half-yearly return of dues to micro and small suppliers, by 30 April and 31 October.',
          'DPT-3: return of deposits and outstanding loans, by 30 June.',
          'DIR-3 KYC: KYC of each director, as the current MCA rules require.',
          'Annual general meeting: within six months of the year end, so by 30 September.',
          'AOC-4: financial statements, within 30 days of the AGM.',
          'MGT-7 or MGT-7A: annual return, within 60 days of the AGM.',
          'ADT-1: auditor appointment at the AGM, filed within 15 days.',
        ],
      },
      {
        heading: 'Once a year: tax and RBI',
        bullets: [
          'Form 16: issue to employees by 15 June.',
          'Income tax return: by 31 October for a company that needs a tax audit, or 30 November where transfer pricing applies.',
          'Tax audit report: one month before the return due date, where an audit applies.',
          'GSTR-9: annual GST return by 31 December, where the turnover requires it.',
          'LUT: renew before the first export of the financial year, if the company exports without paying IGST.',
          'FLA return: by 15 July, for every company with foreign investment.',
        ],
      },
      {
        heading: 'How to keep the calendar',
        paragraphs: [
          'Put every filing on one calendar with an owner and a due date, and attach the acknowledgement once it is filed. Late fees under the Companies Act run per day for many forms, so a reminder a week before each date costs far less than a missed one.',
          'VCFO Suite generates this calendar for each client company from its incorporation date and its registrations, and reminds the owner of each step before the date.',
        ],
      },
    ],
    faq: [
      {
        q: 'What is the due date for AOC-4 and MGT-7?',
        a: 'AOC-4 is due within 30 days of the annual general meeting and MGT-7 within 60 days. With an AGM on 30 September, that is 30 October and 29 November.',
      },
      {
        q: 'Does a small company need four board meetings a year?',
        a: 'No. A small company, a one person company and a dormant company may hold one board meeting in each half of the calendar year, with at least 90 days between the two.',
      },
    ],
    related: ['/features/compliance-calendar', '/glossary', '/features/registrations'],
  },
  {
    slug: 'set-up-indian-subsidiary-of-foreign-company',
    title: 'How to Set Up an Indian Subsidiary',
    description:
      'How to incorporate an Indian subsidiary of a foreign company: name approval, SPICe+, the first 45 days, FC-GPR and registrations, with a realistic timeline.',
    summary: 'How a foreign company sets up a private limited subsidiary in India, step by step, with the FEMA reporting.',
    h1: 'How a foreign company sets up a subsidiary in India',
    intro:
      'Most foreign companies enter India through a private limited subsidiary. This guide walks through the steps from the board resolution to the first filings, with the documents the parent signs and the FEMA reports that follow.',
    status: 'draft',
    updated: '2026-12-13',
    sections: [
      {
        heading: 'Before you start',
        bullets: [
          'Two directors, at least one of whom stays in India for 182 days or more in the financial year.',
          'Two shareholders: usually the parent company and a nominee.',
          'A registered office address in India, with proof and an owner’s no-objection letter.',
          'Apostilled or notarised identity and address documents for foreign directors and the parent.',
          'A check that the business falls under the automatic route for foreign investment.',
        ],
      },
      {
        heading: 'Step 1: the parent’s board resolution',
        paragraphs: [
          'The parent’s board approves the investment, names its authorised representative and approves the subscription. The resolution is signed on the parent’s letterhead and legalised as the destination country requires.',
        ],
      },
      {
        heading: 'Step 2: name and incorporation',
        paragraphs: [
          'The name is reserved through SPICe+ Part A or RUN. SPICe+ Part B is then filed with the e-MOA, e-AOA, DIR-2 and INC-9 for each director, and AGILE-PRO-S. Directors sign with their digital signature certificates. When the Registrar approves, the Certificate of Incorporation arrives with the CIN, PAN and TAN.',
        ],
      },
      {
        heading: 'Step 3: the first 45 days',
        bullets: [
          'Open the bank account and receive the share subscription from the parent.',
          'Hold the first board meeting and appoint the first auditor within 30 days.',
          'Allot shares and issue share certificates (SH-1) within 60 days.',
          'Report the foreign investment to the RBI in FC-GPR within 30 days of allotment.',
          'File INC-20A, the declaration for commencement of business, within 180 days.',
        ],
      },
      {
        heading: 'Step 4: registrations',
        paragraphs: [
          'GST, professional tax, Shops and Establishment, PF and ESI follow, as the business and the headcount require. An exporter of services also files an LUT to export without paying IGST.',
        ],
      },
      {
        heading: 'How long it takes',
        paragraphs: [
          'With documents ready, incorporation usually takes two to four weeks, and the post-incorporation steps another four to six. Legalising foreign documents is the step most likely to add time.',
        ],
      },
    ],
    faq: [
      {
        q: 'Does an Indian subsidiary need an Indian resident director?',
        a: 'Yes. Every company in India needs at least one director who stays in India for 182 days or more in the financial year. For a new company the period is counted in proportion to the part of the year since incorporation.',
      },
      {
        q: 'When is FC-GPR due?',
        a: 'FC-GPR is due within 30 days of allotting shares to the foreign parent.',
      },
    ],
    related: ['/solutions/foreign-subsidiary-india', '/features/company-incorporation', '/features/post-incorporation-checklist'],
  },
];

export function guidePath(guide: Pick<Guide, 'slug'>): string {
  return `/guides/${guide.slug}`;
}

export function findAuthor(id: string | undefined): Author | undefined {
  return id ? AUTHORS.find((a) => a.id === id) : undefined;
}

/** A guide is live only when it is marked published, has a published date and a known reviewer. */
export function isLive(guide: Guide): boolean {
  return guide.status === 'published' && !!guide.published && !!guide.reviewed && !!findAuthor(guide.reviewer);
}

export const LIVE_GUIDES: Guide[] = GUIDES.filter(isLive);

/** Authors who wrote or reviewed at least one live guide; only they get an author page. */
export const LIVE_AUTHORS: Author[] = AUTHORS.filter((a) =>
  LIVE_GUIDES.some((g) => g.author === a.id || g.reviewer === a.id),
);

export function authorPath(author: Pick<Author, 'id'>): string {
  return `/authors/${author.id}`;
}
