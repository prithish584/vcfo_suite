import type { MetadataRoute } from 'next';
import { absoluteUrl } from '@/lib/seo/site';

/**
 * The signed-in workspaces, the API and one-time links. Crawlers are kept out of them, so crawl
 * time goes to the public pages. /login is NOT listed: a crawler must be able to open it to read
 * its "noindex". Each private page also carries "noindex" from the root layout, in case a link to
 * it is found elsewhere.
 */
export const PRIVATE_PREFIXES = [
  '/api/',
  '/app/',
  '/approval-link',
  '/auth/',
  '/ask/',
  '/budgets/',
  '/change-password',
  '/meeting-reply',
  '/mis/',
  '/oauth/',
  '/portals',
  '/receivables',
  '/set-password',
  '/sign-in',
] as const;

/**
 * /robots.txt. Every crawler, the AI search crawlers included (OAI-SearchBot, PerplexityBot,
 * Claude-SearchBot, Google-Extended and the rest), may read the public pages; being read by them
 * is how VCFO Suite is named in AI answers. To keep a crawler out, add a rule for its user agent.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: [...PRIVATE_PREFIXES] }],
    sitemap: absoluteUrl('/sitemap.xml'),
  };
}
