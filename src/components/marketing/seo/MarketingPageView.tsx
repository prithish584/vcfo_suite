import { ArticleFaq, ArticleImage, ArticleSection, MarketingArticle, RelatedLinks } from './MarketingArticle';
import { breadcrumbLd, faqPageLd, graph, webPageLd } from '@/lib/seo/json-ld';
import type { MarketingPageData } from '@/lib/seo/marketing-pages';
import { marketingPath } from '@/lib/seo/marketing-pages';
import { requirePublicPage } from '@/lib/seo/public-pages';

const HUB: Record<MarketingPageData['kind'], { name: string; path: string }> = {
  features: { name: 'Features', path: '/features' },
  solutions: { name: 'Features', path: '/features' },
};

/** One feature or solution page, from its entry in src/lib/seo/marketing-pages.ts. */
export function MarketingPageView({ page }: { page: MarketingPageData }) {
  const path = marketingPath(page);
  const hub = HUB[page.kind];
  const crumbs = [{ name: 'Home', path: '/' }, hub, { name: page.name, path }];
  const structuredData = graph([
    webPageLd({ path, name: page.title, description: page.description }),
    breadcrumbLd(crumbs),
    ...(page.faq.length > 0 ? [faqPageLd(path, page.faq)] : []),
  ]);
  const related = page.related.map((p) => {
    const entry = requirePublicPage(p);
    return { path: p, name: entry.title, summary: entry.summary };
  });

  return (
    <MarketingArticle
      eyebrow={page.kind === 'features' ? 'Feature' : 'Solution'}
      h1={page.h1}
      intro={page.intro}
      crumbs={crumbs}
      structuredData={structuredData}
    >
      {page.image && <ArticleImage {...page.image} />}
      {page.sections.map((section) => (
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
      <ArticleFaq items={page.faq} />
      <RelatedLinks links={related} />
    </MarketingArticle>
  );
}
