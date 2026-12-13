/**
 * Every public page that search engines and AI assistants may list. app/sitemap.ts, app/llms.txt
 * and the tests read this one list, so a new public page is added here once and appears in all of
 * them. A page that is not on this list keeps the root layout's "noindex".
 *
 * `updated` is the date the page's words last changed (YYYY-MM-DD). Change it only when the copy
 * changes, because search engines trust a sitemap date only while it is honest.
 */
import { LIVE_AUTHORS, LIVE_GUIDES, authorPath, guidePath } from './guides';
import { MARKETING_PAGES, marketingPath } from './marketing-pages';

export type PublicPage = {
  path: string;
  /** The page title without " | VCFO Suite". */
  title: string;
  /** The search snippet (120 to 160 characters). */
  description: string;
  /** One line for llms.txt: what a reader finds on the page. */
  summary: string;
  /** The section the page is listed under in llms.txt. */
  section: 'Product' | 'Features' | 'Solutions' | 'Resources' | 'Company';
  updated: string;
  /** Sitemap hint from 0.0 to 1.0. Google ignores it; Bing and others read it. */
  priority: number;
  changeFrequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
};

export const HOME_PAGE: PublicPage = {
  path: '/',
  title: 'VCFO Suite: Compliance and vCFO Software for Firms in India',
  description:
    'Compliance software for CA, CS and virtual CFO firms in India: incorporation, registrations and the statutory filing calendar on one record shared with clients.',
  summary:
    'What VCFO Suite is: incorporation from name to certificate, the first 45 days, registrations, and the yearly statutory compliance calendar, shared by the firm and its clients.',
  section: 'Product',
  updated: '2026-12-13',
  priority: 1,
  changeFrequency: 'weekly',
};

export const PUBLIC_PAGES: PublicPage[] = [
  HOME_PAGE,
  {
    path: '/roles',
    title: 'Manager, Project Lead and Client Portals',
    description:
      'How each seat at a compliance firm uses VCFO Suite: the manager overview, the project lead action queue and the client portal for uploads, approvals and status.',
    summary: 'What the manager, the project lead and the client each see in VCFO Suite.',
    section: 'Product',
    updated: '2026-12-13',
    priority: 0.6,
    changeFrequency: 'monthly',
  },
  {
    path: '/features',
    title: 'Compliance Software Features for CA Firms',
    description:
      'Every feature of VCFO Suite: company incorporation, the first 45 days, registrations, the statutory compliance calendar, the client portal and Ask VCFO.',
    summary: 'The list of VCFO Suite features, with a page for each.',
    section: 'Features',
    updated: '2026-12-13',
    priority: 0.8,
    changeFrequency: 'monthly',
  },
  ...MARKETING_PAGES.map(
    (page): PublicPage => ({
      path: marketingPath(page),
      title: page.title,
      description: page.description,
      summary: page.summary,
      section: page.kind === 'features' ? 'Features' : 'Solutions',
      updated: page.updated,
      priority: 0.8,
      changeFrequency: 'monthly',
    }),
  ),
  {
    path: '/glossary',
    title: 'Company Compliance Glossary: MCA, GST, FEMA',
    description:
      'Plain definitions of the forms and terms an Indian company meets in its first year: SPICe+, INC-20A, ADT-1, DIR-3 KYC, GSTR-3B, LUT, TDS, FC-GPR, FLA and more.',
    summary: 'Definitions of the MCA, GST, tax, labour and FEMA forms and terms a new company in India meets.',
    section: 'Resources',
    updated: '2026-12-13',
    priority: 0.6,
    changeFrequency: 'monthly',
  },
  // Guides appear only once at least one has passed its CA or CS review (src/lib/seo/guides.ts).
  ...(LIVE_GUIDES.length > 0
    ? [
        {
          path: '/guides',
          title: 'Compliance Guides for Companies in India',
          description:
            'Guides to company incorporation and compliance in India, written and reviewed by Chartered Accountants and Company Secretaries at Steadfast Business Consulting.',
          summary: 'Reviewed guides on incorporation and compliance in India.',
          section: 'Resources' as const,
          updated: LIVE_GUIDES.map((g) => g.updated).sort().at(-1) ?? '2026-12-13',
          priority: 0.7,
          changeFrequency: 'weekly' as const,
        },
      ]
    : []),
  ...LIVE_GUIDES.map(
    (guide): PublicPage => ({
      path: guidePath(guide),
      title: guide.title,
      description: guide.description,
      summary: guide.summary,
      section: 'Resources',
      updated: guide.updated,
      priority: 0.7,
      changeFrequency: 'monthly',
    }),
  ),
  ...LIVE_AUTHORS.map(
    (author): PublicPage => ({
      path: authorPath(author),
      title: `${author.name}, ${author.jobTitle}`,
      description: author.bio,
      summary: `Guides written or reviewed by ${author.name}.`,
      section: 'Company',
      updated: LIVE_GUIDES.filter((g) => g.author === author.id || g.reviewer === author.id)
        .map((g) => g.updated)
        .sort()
        .at(-1) ?? '2026-12-13',
      priority: 0.3,
      changeFrequency: 'monthly',
    }),
  ),
  {
    path: '/contact',
    title: 'Book a Demo of the Compliance Software',
    description:
      'Book a demo of VCFO Suite, the compliance software for incorporation, registrations and statutory filings in India. See the firm and client portals live.',
    summary: 'Book a demo of VCFO Suite.',
    section: 'Company',
    updated: '2026-12-13',
    priority: 0.5,
    changeFrequency: 'yearly',
  },
];

/** The entry for a path, or undefined when the path is not a public page. */
export function publicPage(path: string): PublicPage | undefined {
  return PUBLIC_PAGES.find((p) => p.path === path);
}

/** The entry for a path; throws at build time if a page forgot to register itself. */
export function requirePublicPage(path: string): PublicPage {
  const page = publicPage(path);
  if (!page) throw new Error(`${path} is not in PUBLIC_PAGES (src/lib/seo/public-pages.ts).`);
  return page;
}
