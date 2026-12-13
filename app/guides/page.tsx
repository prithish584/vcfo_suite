import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MarketingArticle } from '@/components/marketing/seo/MarketingArticle';
import { LIVE_GUIDES, guidePath } from '@/lib/seo/guides';
import { breadcrumbLd, graph, itemListLd, webPageLd } from '@/lib/seo/json-ld';
import { publicPage } from '@/lib/seo/public-pages';
import { PRIVATE_BY_DEFAULT, publicPageMetadata } from '@/lib/seo/site';

/** The hub exists only once a reviewed guide is live; until then it is a 404 and not listed. */
const PAGE = publicPage('/guides');

export const metadata = PAGE ? publicPageMetadata(PAGE) : { robots: PRIVATE_BY_DEFAULT };

const CRUMBS = [
  { name: 'Home', path: '/' },
  { name: 'Guides', path: '/guides' },
];

export default function GuidesPage() {
  if (!PAGE) notFound();
  const structuredData = graph([
    webPageLd({ path: PAGE.path, name: PAGE.title, description: PAGE.description, type: 'CollectionPage' }),
    breadcrumbLd(CRUMBS),
    itemListLd(PAGE.path, LIVE_GUIDES.map((g) => ({ name: g.title, path: guidePath(g) }))),
  ]);
  return (
    <MarketingArticle
      eyebrow="Resources"
      h1="Compliance guides for companies in India"
      intro="Practical guides to incorporation and compliance in India. A Chartered Accountant or Company Secretary reviews every guide, and the review date is on each page."
      crumbs={CRUMBS}
      structuredData={structuredData}
    >
      <ul className="grid gap-4 sm:grid-cols-2">
        {LIVE_GUIDES.map((guide) => (
          <li key={guide.slug}>
            <Link
              href={guidePath(guide)}
              className="block h-full rounded-xl border border-line p-5 transition-colors hover:border-brand"
            >
              <h2 className="text-base font-medium text-ink">{guide.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-ink-muted">{guide.summary}</p>
            </Link>
          </li>
        ))}
      </ul>
    </MarketingArticle>
  );
}
