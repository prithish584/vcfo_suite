import Link from 'next/link';
import { MarketingArticle } from '@/components/marketing/seo/MarketingArticle';
import { GLOSSARY, GLOSSARY_AREAS } from '@/lib/seo/glossary';
import { breadcrumbLd, definedTermSetLd, graph, webPageLd } from '@/lib/seo/json-ld';
import { requirePublicPage } from '@/lib/seo/public-pages';
import { publicPageMetadata } from '@/lib/seo/site';

const PAGE = requirePublicPage('/glossary');

export const metadata = publicPageMetadata(PAGE);

const CRUMBS = [
  { name: 'Home', path: '/' },
  { name: 'Glossary', path: PAGE.path },
];

const STRUCTURED_DATA = graph([
  webPageLd({ path: PAGE.path, name: PAGE.title, description: PAGE.description }),
  breadcrumbLd(CRUMBS),
  definedTermSetLd(PAGE.path, 'Company compliance glossary for India', GLOSSARY),
]);

export default function GlossaryPage() {
  return (
    <MarketingArticle
      eyebrow="Resources"
      h1="Company compliance glossary for India"
      intro="The forms, registrations and terms a private company in India meets in its first year, in plain words. Each term links to the VCFO Suite page that tracks it."
      crumbs={CRUMBS}
      structuredData={STRUCTURED_DATA}
    >
      <nav aria-label="Glossary areas" className="mb-12 flex flex-wrap gap-2 text-sm">
        {GLOSSARY_AREAS.map((area) => (
          <a
            key={area}
            href={`#${area.toLowerCase().replace(/[^a-z]+/g, '-')}`}
            className="rounded-full border border-line px-3 py-1 text-ink-muted hover:border-brand hover:text-ink"
          >
            {area}
          </a>
        ))}
      </nav>
      {GLOSSARY_AREAS.map((area) => (
        <section key={area} id={area.toLowerCase().replace(/[^a-z]+/g, '-')} className="mb-12 scroll-mt-28">
          <h2 className="font-serif text-2xl font-medium tracking-[-0.01em] text-ink">{area}</h2>
          <dl className="mt-4 divide-y divide-line border-y border-line">
            {GLOSSARY.filter((t) => t.area === area).map((t) => (
              <div key={t.id} id={t.id} className="scroll-mt-28 py-5">
                <dt className="text-base font-medium text-ink">
                  {t.term}
                  {t.expansion && <span className="font-normal text-ink-muted"> ({t.expansion})</span>}
                </dt>
                <dd className="mt-2 text-[15px] leading-[1.7] text-ink-muted">
                  {t.definition}
                  {t.link && (
                    <>
                      {' '}
                      <Link href={t.link} className="font-medium text-brand underline-offset-4 hover:underline">
                        How VCFO Suite tracks it
                      </Link>
                    </>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <p className="text-sm text-ink-muted">
        This glossary explains terms; it is not legal advice. Due dates change when the government extends them.
      </p>
    </MarketingArticle>
  );
}
