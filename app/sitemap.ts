import type { MetadataRoute } from 'next';
import { PUBLIC_PAGES } from '@/lib/seo/public-pages';
import { absoluteUrl } from '@/lib/seo/site';

/**
 * /sitemap.xml: every public page in src/lib/seo/public-pages.ts, on the canonical origin, with the
 * date its words last changed. robots.txt names this file, and Search Console reads it.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PAGES.map((page) => ({
    url: absoluteUrl(page.path),
    lastModified: page.updated,
    changeFrequency: page.changeFrequency,
    priority: page.priority,
  }));
}
