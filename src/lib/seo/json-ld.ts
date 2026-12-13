import { OG_IMAGE, PUBLISHER, SITE_NAME, SITE_ORIGIN, absoluteUrl } from './site';

/**
 * schema.org structured data for the public pages, as JSON-LD. Each entity has a stable "@id", so
 * the pages describe one organisation, one website and one software product, and link to them
 * instead of repeating them. Validate with https://validator.schema.org and Google's Rich Results
 * Test after a change.
 *
 * Only facts that the page itself shows go here. Google ignores (and can act against) markup that
 * says what the visible page does not.
 */

export type JsonLdNode = Record<string, unknown>;

export const ORG_ID = `${PUBLISHER.url}/#organization`;
export const WEBSITE_ID = `${SITE_ORIGIN}/#website`;
export const SOFTWARE_ID = `${SITE_ORIGIN}/#software`;

export function organizationLd(): JsonLdNode {
  return {
    '@type': 'Organization',
    '@id': ORG_ID,
    name: PUBLISHER.name,
    alternateName: PUBLISHER.alternateName,
    url: PUBLISHER.url,
    email: PUBLISHER.email,
    logo: { '@type': 'ImageObject', url: absoluteUrl('/apple-icon.png'), width: 180, height: 180 },
    address: {
      '@type': 'PostalAddress',
      addressLocality: PUBLISHER.city,
      addressRegion: PUBLISHER.region,
      addressCountry: PUBLISHER.country,
    },
  };
}

export function websiteLd(): JsonLdNode {
  return {
    '@type': 'WebSite',
    '@id': WEBSITE_ID,
    url: absoluteUrl('/'),
    name: SITE_NAME,
    alternateName: ['VCFO', 'vcfosuite'],
    inLanguage: 'en-IN',
    publisher: { '@id': ORG_ID },
  };
}

export function softwareApplicationLd(description: string): JsonLdNode {
  return {
    '@type': 'SoftwareApplication',
    '@id': SOFTWARE_ID,
    name: SITE_NAME,
    url: absoluteUrl('/'),
    description,
    applicationCategory: 'BusinessApplication',
    applicationSubCategory: 'Compliance management software',
    operatingSystem: 'Web browser',
    inLanguage: 'en-IN',
    areaServed: { '@type': 'Country', name: 'India' },
    audience: {
      '@type': 'BusinessAudience',
      audienceType: 'Chartered accountant, company secretary and virtual CFO firms, and their clients',
    },
    featureList: [
      'Company incorporation tracking from name reservation to the certificate of incorporation',
      'SPICe+ checklist with generated board resolution, MOA, AOA, DIR-2 and INC-9',
      'Post-incorporation checklist for the first 45 days',
      'Registrations across tax, labour, trade, RBI and intellectual property',
      'Statutory compliance calendar for MCA, GST, Income tax, Payroll, FEMA and Labour',
      'Client portal for uploads, approvals and status',
      'Email and WhatsApp reminders before each due date',
      'Ask VCFO assistant that answers from the project record',
      'Role-based access and an audit trail',
    ],
    screenshot: absoluteUrl('/landing/hero-incorporation.webp'),
    image: absoluteUrl(OG_IMAGE.url),
    publisher: { '@id': ORG_ID },
    provider: { '@id': ORG_ID },
  };
}

export function webPageLd(input: { path: string; name: string; description: string; type?: string }): JsonLdNode {
  const url = absoluteUrl(input.path);
  return {
    '@type': input.type ?? 'WebPage',
    '@id': `${url}#webpage`,
    url,
    name: input.name,
    description: input.description,
    inLanguage: 'en-IN',
    isPartOf: { '@id': WEBSITE_ID },
    about: { '@id': SOFTWARE_ID },
    publisher: { '@id': ORG_ID },
  };
}

/** Google no longer shows FAQ rich results (2026), but the markup still states the page's Q&A plainly. */
export function faqPageLd(path: string, items: { q: string; a: string }[]): JsonLdNode {
  return {
    '@type': 'FAQPage',
    '@id': `${absoluteUrl(path)}#faq`,
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  };
}

/** The trail from the home page to this page, for example Home > Features > Client portal. */
export function breadcrumbLd(trail: { name: string; path: string }[]): JsonLdNode {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((crumb, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: crumb.name,
      item: absoluteUrl(crumb.path),
    })),
  };
}

/** A glossary: one DefinedTerm per entry, each with its own anchor on the page. */
export function definedTermSetLd(
  path: string,
  name: string,
  terms: { id: string; term: string; expansion?: string; definition: string }[],
): JsonLdNode {
  const url = absoluteUrl(path);
  return {
    '@type': 'DefinedTermSet',
    '@id': `${url}#terms`,
    name,
    url,
    hasDefinedTerm: terms.map((t) => ({
      '@type': 'DefinedTerm',
      '@id': `${url}#${t.id}`,
      name: t.term,
      ...(t.expansion ? { alternateName: t.expansion } : {}),
      description: t.definition,
      url: `${url}#${t.id}`,
      inDefinedTermSet: { '@id': `${url}#terms` },
    })),
  };
}

/** A list of links to other pages, such as the feature hub. */
export function itemListLd(path: string, items: { name: string; path: string }[]): JsonLdNode {
  return {
    '@type': 'ItemList',
    '@id': `${absoluteUrl(path)}#list`,
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      url: absoluteUrl(item.path),
    })),
  };
}

/** A person who writes or reviews guides. */
export function personLd(input: { path: string; name: string; jobTitle: string; description: string; sameAs: string[] }): JsonLdNode {
  const url = absoluteUrl(input.path);
  return {
    '@type': 'Person',
    '@id': `${url}#person`,
    name: input.name,
    jobTitle: input.jobTitle,
    description: input.description,
    url,
    ...(input.sameAs.length > 0 ? { sameAs: input.sameAs } : {}),
    worksFor: { '@id': ORG_ID },
  };
}

/** A guide. `author` is an @id reference to a Person node, or the firm when absent. */
export function articleLd(input: {
  path: string;
  headline: string;
  description: string;
  datePublished: string;
  dateModified: string;
  authorPath?: string;
}): JsonLdNode {
  const url = absoluteUrl(input.path);
  return {
    '@type': 'Article',
    '@id': `${url}#article`,
    headline: input.headline,
    description: input.description,
    url,
    mainEntityOfPage: { '@id': `${url}#webpage` },
    image: absoluteUrl(OG_IMAGE.url),
    datePublished: input.datePublished,
    dateModified: input.dateModified,
    inLanguage: 'en-IN',
    author: input.authorPath ? { '@id': `${absoluteUrl(input.authorPath)}#person` } : { '@id': ORG_ID },
    publisher: { '@id': ORG_ID },
  };
}

/** One graph per page: the nodes share @ids, so search engines read them as one connected record. */
export function graph(nodes: JsonLdNode[]): JsonLdNode {
  return { '@context': 'https://schema.org', '@graph': nodes };
}

/**
 * The JSON text for a <script type="application/ld+json"> tag. "<" is escaped so a value can never
 * close the script tag (the Next.js JSON-LD guide's advice); ">" and "&" are escaped for the same
 * reason, and U+2028/U+2029 because some parsers treat them as line ends.
 */
const LINE_SEPARATOR = new RegExp('\\u2028', 'g');
const PARAGRAPH_SEPARATOR = new RegExp('\\u2029', 'g');

export function serializeJsonLd(data: JsonLdNode): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(LINE_SEPARATOR, '\\u2028')
    .replace(PARAGRAPH_SEPARATOR, '\\u2029');
}
