import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArticleSection, MarketingArticle } from '@/components/marketing/seo/MarketingArticle';
import { LIVE_AUTHORS, LIVE_GUIDES, authorPath, guidePath } from '@/lib/seo/guides';
import { breadcrumbLd, graph, personLd, webPageLd } from '@/lib/seo/json-ld';
import { requirePublicPage } from '@/lib/seo/public-pages';
import { absoluteUrl, publicPageMetadata } from '@/lib/seo/site';

/** An author page exists only for a person with a live guide (see src/lib/seo/guides.ts). */
export const dynamicParams = false;

export function generateStaticParams() {
  return LIVE_AUTHORS.map((a) => ({ slug: a.id }));
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const author = LIVE_AUTHORS.find((a) => a.id === slug);
  if (!author) return {};
  return publicPageMetadata(requirePublicPage(authorPath(author)));
}

export default async function AuthorPage({ params }: Props) {
  const { slug } = await params;
  const author = LIVE_AUTHORS.find((a) => a.id === slug);
  if (!author) notFound();
  const path = authorPath(author);
  const guides = LIVE_GUIDES.filter((g) => g.author === author.id || g.reviewer === author.id);
  const crumbs = [
    { name: 'Home', path: '/' },
    { name: 'Guides', path: '/guides' },
    { name: author.name, path },
  ];
  const structuredData = graph([
    {
      ...webPageLd({ path, name: author.name, description: author.bio, type: 'ProfilePage' }),
      mainEntity: { '@id': `${absoluteUrl(path)}#person` },
    },
    personLd({ path, name: author.name, jobTitle: author.jobTitle, description: author.bio, sameAs: author.sameAs }),
    breadcrumbLd(crumbs),
  ]);
  return (
    <MarketingArticle eyebrow={author.credential} h1={author.name} intro={author.bio} crumbs={crumbs} structuredData={structuredData}>
      <ArticleSection heading="Guides">
        <ul className="list-disc space-y-2 pl-5">
          {guides.map((g) => (
            <li key={g.slug}>
              <Link href={guidePath(g)} className="font-medium text-brand underline-offset-4 hover:underline">
                {g.title}
              </Link>
            </li>
          ))}
        </ul>
      </ArticleSection>
    </MarketingArticle>
  );
}
