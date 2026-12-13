# SEO and the public pages

Added 13 Dec 2026. This note says how the public site is set up for search engines and AI
assistants, and how to add a public page.

## How it works

- **Private by default.** `app/layout.tsx` sets `robots: noindex, follow` for every page. A page is
  listed by search engines only when it builds its metadata with `publicPageMetadata`
  (`src/lib/seo/site.ts`). A new signed-in screen is therefore never indexed by mistake.
- **One list of public pages.** `src/lib/seo/public-pages.ts` holds every indexable page with its
  title, description, summary and the date its words last changed. `app/sitemap.ts`,
  `app/llms.txt/route.ts` and `src/lib/seo/seo.test.ts` all read it.
- **Canonical origin.** `SITE_ORIGIN` is fixed to `https://vcfosuite.com`. Canonical tags, Open
  Graph URLs, the sitemap and structured data all use it, never the request host.
- **robots.txt** (`app/robots.ts`) lets every crawler read the public pages, including AI search
  crawlers, and keeps them out of `/app/`, `/api/` and the one-time link pages. It does not block
  `/login`, because a crawler must read that page's `noindex`.
- **Structured data** (`src/lib/seo/json-ld.ts`, rendered by `src/components/seo/JsonLd.tsx`): one
  `@graph` per page. The home page states the Organization (SBC), the WebSite, the
  SoftwareApplication, the WebPage and the FAQPage. Other pages state a WebPage and a
  BreadcrumbList. Only state what the page visibly shows.
- **Share card.** `public/og/vcfo-suite.png` (1200 x 630), built by `npx tsx scripts/og-image.tsx`.
- **FAQ.** The landing FAQ copy lives in `FAQ` in `src/components/marketing/landing/content.ts`; the
  page and the FAQPage structured data both read it.

## Add a public page

1. Add an entry to `PUBLIC_PAGES` (title 60 characters or fewer with " | VCFO Suite", description
   110 to 160 characters, `updated` set to today).
2. In the page, `export const metadata = publicPageMetadata(requirePublicPage('/your-path'))`.
3. Render `<JsonLd data={graph([webPageLd(...), breadcrumbLd(...)])} />`.
4. Link to it from at least one other public page (footer or a related-links block).
5. Run `npx vitest run src/lib/seo`.

## Checks after a deploy

- https://vcfosuite.com/robots.txt, /sitemap.xml and /llms.txt load.
- Google Rich Results Test and https://validator.schema.org on `/`: no errors.
- PageSpeed Insights (mobile) on `/`: Core Web Vitals good (LCP 2.5 s or less, INP under 200 ms,
  CLS under 0.1).
- Search Console: sitemap submitted, pages indexed, no "Duplicate without user-selected canonical".

## Feature, solution and glossary pages

- Feature and solution pages are data in `src/lib/seo/marketing-pages.ts`. `app/features/[slug]` and
  `app/solutions/[slug]` render them with `MarketingPageView` (breadcrumbs, one H1, sections, FAQ,
  related links, demo CTA). `dynamicParams = false`, so an unknown slug is a 404.
- A new feature page = one entry in `FEATURE_PAGES`. It joins the sitemap, `llms.txt` and `/features`
  by itself. Write only what the product does today, and set `updated` to the day the words changed.
- `/glossary` reads `src/lib/seo/glossary.ts`. Each term has an anchor (`/glossary#fc-gpr`). A CA or CS
  checks the definitions before release and after any change in the law.
- Internal links: the landing footer, `MarketingNav` and `MarketingFooter` link to the hub, the main
  feature pages and the glossary. Every page links to at least two related pages.

## Guides and author pages

- Guides are data in `src/lib/seo/guides.ts`; authors are `AUTHORS` in the same file (empty today).
- A guide is live only when `status` is `'published'`, it has `published` and `reviewed` dates, and
  `reviewer` is an `AUTHORS` id (`isLive`). A draft is a 404: it is not in the sitemap, `llms.txt`,
  `/guides` or the footer. `/guides` itself is a 404 until one guide is live.
- To publish a guide: a named CA or CS reads it and says yes; add them to `AUTHORS` (with their
  consent: name, job title, credential, a 110 to 160 character bio, profile links); set `reviewer`,
  `reviewed`, `published`, `updated` and `status: 'published'`. Their page `/authors/<id>` then goes live.
- The guide page shows "Reviewed by <name>, <credential>, on <date>" and sends Article, WebPage
  (`reviewedBy`, `lastReviewed`), Person, BreadcrumbList and FAQPage structured data.
- Do not publish many AI-written guides at once: Google treats scaled, unreviewed content as spam.
  One reviewed guide every two weeks is the plan.
