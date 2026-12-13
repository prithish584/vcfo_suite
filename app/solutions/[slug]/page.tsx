import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { MarketingPageView } from '@/components/marketing/seo/MarketingPageView';
import { MARKETING_PAGES, findMarketingPage, marketingPath } from '@/lib/seo/marketing-pages';
import { requirePublicPage } from '@/lib/seo/public-pages';
import { publicPageMetadata } from '@/lib/seo/site';

/** Only the pages listed in src/lib/seo/marketing-pages.ts exist; any other slug is a 404. */
export const dynamicParams = false;

export function generateStaticParams() {
  return MARKETING_PAGES.filter((p) => p.kind === 'solutions').map((p) => ({ slug: p.slug }));
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = findMarketingPage('solutions', (await params).slug);
  if (!page) return {};
  return publicPageMetadata(requirePublicPage(marketingPath(page)));
}

export default async function SolutionPage({ params }: Props) {
  const page = findMarketingPage('solutions', (await params).slug);
  if (!page) notFound();
  return <MarketingPageView page={page} />;
}
