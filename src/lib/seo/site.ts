import type { Metadata } from 'next';

/**
 * The public face of VCFO Suite for search engines and link previews. Every public page builds its
 * metadata with `publicPageMetadata`, so the title pattern, the canonical address, the share card
 * and the index rule are the same on every page.
 *
 * The canonical origin is fixed on purpose. A canonical address taken from the request or from an
 * environment variable would change on a tunnel, a preview or localhost, and search engines would
 * then see two addresses for one page. The live site answers on this origin (apex, https).
 */
export const SITE_ORIGIN = 'https://vcfosuite.com';
export const SITE_NAME = 'VCFO Suite';

/** The firm that builds and runs VCFO Suite. Its own site is the footer's "sbcllp.in" link. */
export const PUBLISHER = {
  name: 'Steadfast Business Consulting LLP',
  alternateName: 'SBC',
  url: 'https://sbcllp.in',
  email: 'info@sbcllp.in',
  city: 'Hyderabad',
  region: 'Telangana',
  country: 'IN',
} as const;

/**
 * The root layout's robots rule: every page is "noindex" unless it is a public page built with
 * publicPageMetadata. "follow" stays on, so links on a private page still count.
 */
export const PRIVATE_BY_DEFAULT = { index: false, follow: true, googleBot: { index: false, follow: true } } as const;

/** The share card, built by scripts/og-image.tsx (1200 x 630). */
export const OG_IMAGE = {
  url: '/og/vcfo-suite.png',
  width: 1200,
  height: 630,
  alt: 'VCFO Suite: incorporation, registrations and the statutory compliance calendar for India companies, on one record.',
} as const;

/** A full address on the canonical origin for a site path such as "/features/compliance-calendar". */
export function absoluteUrl(path: string): string {
  if (/^https?:\/\//.test(path)) return path;
  const clean = path.startsWith('/') ? path : `/${path}`;
  return clean === '/' ? `${SITE_ORIGIN}/` : `${SITE_ORIGIN}${clean}`;
}

export type PublicPageInput = {
  /** The site path, for example "/" or "/features/client-portal". */
  path: string;
  /**
   * The page title without the brand. The brand is added after a separator, unless `absoluteTitle`
   * is set. Aim for a full title of 60 characters or fewer, so search results do not cut it.
   */
  title: string;
  /** Use `title` as the whole title, with no " | VCFO Suite" after it (the home page). */
  absoluteTitle?: boolean;
  /** The search-result snippet. Aim for 120 to 160 characters. */
  description: string;
  /** "article" for guides; every other page is a "website". */
  ogType?: 'website' | 'article';
  /** Set false for a public page that search engines must not list, such as the sign-in page. */
  index?: boolean;
  /** Article dates, ISO 8601, for guides. */
  publishedTime?: string;
  modifiedTime?: string;
  authors?: string[];
};

/** The title as it is shown in the browser tab, search results and share cards. */
export function fullTitle(input: Pick<PublicPageInput, 'title' | 'absoluteTitle'>): string {
  return input.absoluteTitle ? input.title : `${input.title} | ${SITE_NAME}`;
}

/**
 * Metadata for a public page: title, description, canonical address, Open Graph and X cards, and
 * the robots rule. The root layout marks every page "noindex" by default, so a private page is
 * never listed by mistake; only a page built with this helper (and `index` not false) is indexed.
 */
export function publicPageMetadata(input: PublicPageInput): Metadata {
  const title = fullTitle(input);
  const url = absoluteUrl(input.path);
  const index = input.index !== false;
  const isArticle = input.ogType === 'article';
  return {
    title: { absolute: title },
    description: input.description,
    alternates: { canonical: url },
    robots: index
      ? {
          index: true,
          follow: true,
          googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1, 'max-video-preview': -1 },
        }
      : { index: false, follow: true, googleBot: { index: false, follow: true } },
    openGraph: {
      type: isArticle ? 'article' : 'website',
      url,
      siteName: SITE_NAME,
      locale: 'en_IN',
      title,
      description: input.description,
      images: [{ ...OG_IMAGE }],
      ...(isArticle
        ? {
            publishedTime: input.publishedTime,
            modifiedTime: input.modifiedTime ?? input.publishedTime,
            authors: input.authors,
          }
        : {}),
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description: input.description,
      images: [{ url: OG_IMAGE.url, alt: OG_IMAGE.alt }],
    },
  };
}
