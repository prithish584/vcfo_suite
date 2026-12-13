import Link from 'next/link';
import { MarketingArticle } from '@/components/marketing/seo/MarketingArticle';
import { breadcrumbLd, graph, itemListLd, webPageLd } from '@/lib/seo/json-ld';
import { FEATURE_PAGES, SOLUTION_PAGES, marketingPath } from '@/lib/seo/marketing-pages';
import { requirePublicPage } from '@/lib/seo/public-pages';
import { publicPageMetadata } from '@/lib/seo/site';

const PAGE = requirePublicPage('/features');

export const metadata = publicPageMetadata(PAGE);

const CRUMBS = [
  { name: 'Home', path: '/' },
  { name: 'Features', path: PAGE.path },
];

const ALL = [...FEATURE_PAGES, ...SOLUTION_PAGES];

const STRUCTURED_DATA = graph([
  webPageLd({ path: PAGE.path, name: PAGE.title, description: PAGE.description, type: 'CollectionPage' }),
  breadcrumbLd(CRUMBS),
  itemListLd(PAGE.path, ALL.map((p) => ({ name: p.name, path: marketingPath(p) }))),
]);

function Cards({ pages }: { pages: typeof ALL }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {pages.map((page) => (
        <li key={page.slug}>
          <Link
            href={marketingPath(page)}
            className="block h-full rounded-xl border border-line p-5 transition-colors hover:border-brand"
          >
            <h3 className="text-base font-medium text-ink">{page.name}</h3>
            <p className="mt-2 text-sm leading-relaxed text-ink-muted">{page.summary}</p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function FeaturesPage() {
  return (
    <MarketingArticle
      eyebrow="Product"
      h1="Compliance software features for CA, CS and vCFO firms"
      intro="VCFO Suite runs a company's compliance in India from the first name on a wish list to every statutory filing after. Each feature below has its own page."
      crumbs={CRUMBS}
      structuredData={STRUCTURED_DATA}
    >
      <section className="mb-12">
        <h2 className="mb-5 font-serif text-2xl font-medium text-ink">Features</h2>
        <Cards pages={FEATURE_PAGES} />
      </section>
      <section className="mb-12">
        <h2 className="mb-5 font-serif text-2xl font-medium text-ink">Solutions</h2>
        <Cards pages={SOLUTION_PAGES} />
      </section>
      <section>
        <h2 className="mb-5 font-serif text-2xl font-medium text-ink">Resources</h2>
        <p className="text-[15px] leading-[1.7] text-ink-muted">
          The{' '}
          <Link href="/glossary" className="font-medium text-brand underline-offset-4 hover:underline">
            compliance glossary
          </Link>{' '}
          explains the MCA, GST, tax, labour and FEMA forms a new company meets in its first year.
        </p>
      </section>
    </MarketingArticle>
  );
}
