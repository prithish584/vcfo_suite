import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArticleFaq, ArticleSection, MarketingArticle, RelatedLinks } from '@/components/marketing/seo/MarketingArticle';
import { LIVE_GUIDES, authorPath, findAuthor, guidePath } from '@/lib/seo/guides';
import { articleLd, breadcrumbLd, faqPageLd, graph, organizationLd, personLd, webPageLd } from '@/lib/seo/json-ld';
import { requirePublicPage } from '@/lib/seo/public-pages';
import { PUBLISHER, absoluteUrl, publicPageMetadata } from '@/lib/seo/site';

/** Only reviewed, published guides render; a draft is a 404 (see src/lib/seo/guides.ts). */
export const dynamicParams = false;

export function generateStaticParams() {
  return LIVE_GUIDES.map((g) => ({ slug: g.slug }));
}

type Props = { params: Promise<{ slug: string }> };

function liveGuide(slug: string) {
  return LIVE_GUIDES.find((g) => g.slug === slug);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const guide = liveGuide((await params).slug);
  if (!guide) return {};
  const author = findAuthor(guide.author);
  return publicPageMetadata({
    ...requirePublicPage(guidePath(guide)),
    ogType: 'article',
    publishedTime: guide.published,
    modifiedTime: guide.updated,
    authors: [author?.name ?? PUBLISHER.name],
  });
}

function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export default async function GuidePage({ params }: Props) {
  const guide = liveGuide((await params).slug);
  if (!guide || !guide.published || !guide.reviewed) notFound();
  const path = guidePath(guide);
  const author = findAuthor(guide.author);
  const reviewer = findAuthor(guide.reviewer);
  if (!reviewer) notFound();
  const crumbs = [
    { name: 'Home', path: '/' },
    { name: 'Guides', path: '/guides' },
    { name: guide.title, path },
  ];
  const people = [author, reviewer].filter((p, i, all): p is NonNullable<typeof p> => !!p && all.indexOf(p) === i);
  const structuredData = graph([
    {
      ...webPageLd({ path, name: guide.title, description: guide.description }),
      reviewedBy: { '@id': `${absoluteUrl(authorPath(reviewer))}#person` },
      lastReviewed: guide.reviewed,
    },
    articleLd({
      path,
      headline: guide.h1,
      description: guide.description,
      datePublished: guide.published,
      dateModified: guide.updated,
      authorPath: author ? authorPath(author) : undefined,
    }),
    organizationLd(),
    ...people.map((p) =>
      personLd({ path: authorPath(p), name: p.name, jobTitle: p.jobTitle, description: p.bio, sameAs: p.sameAs }),
    ),
    breadcrumbLd(crumbs),
    ...(guide.faq.length > 0 ? [faqPageLd(path, guide.faq)] : []),
  ]);
  const related = guide.related.map((p) => {
    const entry = requirePublicPage(p);
    return { path: p, name: entry.title, summary: entry.summary };
  });

  return (
    <MarketingArticle eyebrow="Guide" h1={guide.h1} intro={guide.intro} crumbs={crumbs} structuredData={structuredData}>
      <p className="mb-12 border-l-2 border-brand pl-4 text-sm leading-relaxed text-ink-muted">
        {author ? (
          <>
            Written by{' '}
            <Link href={authorPath(author)} className="font-medium text-ink hover:text-brand">
              {author.name}
            </Link>
            .{' '}
          </>
        ) : (
          <>Written by {PUBLISHER.name}. </>
        )}
        Reviewed by{' '}
        <Link href={authorPath(reviewer)} className="font-medium text-ink hover:text-brand">
          {reviewer.name}
        </Link>
        , {reviewer.credential}, on {formatDate(guide.reviewed)}. Updated {formatDate(guide.updated)}.
      </p>
      {guide.sections.map((section) => (
        <ArticleSection key={section.heading} heading={section.heading}>
          {section.paragraphs?.map((text) => <p key={text}>{text}</p>)}
          {section.bullets && (
            <ul className="list-disc space-y-2 pl-5">
              {section.bullets.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          )}
        </ArticleSection>
      ))}
      <ArticleFaq items={guide.faq} />
      <RelatedLinks links={related} />
    </MarketingArticle>
  );
}
