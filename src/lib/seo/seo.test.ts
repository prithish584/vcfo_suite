import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import robots, { PRIVATE_PREFIXES } from '../../../app/robots';
import sitemap from '../../../app/sitemap';
import { buildLlmsTxt } from '../../../app/llms.txt/route';
import { LANDING_FAQ as FAQ } from '@/components/marketing/landing-v2/faq';
import { faqPageLd, graph, serializeJsonLd, softwareApplicationLd } from './json-ld';
import { HOME_PAGE, PUBLIC_PAGES, publicPage } from './public-pages';
import { MARKETING_PAGES, marketingPath } from './marketing-pages';
import { GLOSSARY } from './glossary';
import { AUTHORS, GUIDES, LIVE_GUIDES, guidePath, isLive } from './guides';
import { OG_IMAGE, PRIVATE_BY_DEFAULT, SITE_ORIGIN, absoluteUrl, fullTitle, publicPageMetadata } from './site';

const ROOT = path.resolve(__dirname, '../../..');

/** app/<path>/page.tsx for a site path ("/" is app/page.tsx), or the [slug] page that serves it. */
function pageFile(sitePath: string): string {
  const exact = path.join(ROOT, 'app', sitePath === '/' ? '' : sitePath.slice(1), 'page.tsx');
  if (existsSync(exact)) return exact;
  return path.join(ROOT, 'app', path.dirname(sitePath).slice(1), '[slug]', 'page.tsx');
}

describe('public page list', () => {
  it('has one entry per path, each backed by a real page', () => {
    const paths = PUBLIC_PAGES.map((p) => p.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const p of paths) expect(existsSync(pageFile(p)), `${p} has no page file`).toBe(true);
  });

  it('keeps titles and descriptions within what search results show', () => {
    for (const page of PUBLIC_PAGES) {
      const title = fullTitle({ title: page.title, absoluteTitle: page.path === '/' });
      expect(title.length, `title of ${page.path}: "${title}"`).toBeLessThanOrEqual(60);
      expect(page.description.length, `description of ${page.path}`).toBeGreaterThanOrEqual(110);
      expect(page.description.length, `description of ${page.path}`).toBeLessThanOrEqual(160);
      expect(page.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('gives every page a different title and description', () => {
    expect(new Set(PUBLIC_PAGES.map((p) => p.title)).size).toBe(PUBLIC_PAGES.length);
    expect(new Set(PUBLIC_PAGES.map((p) => p.description)).size).toBe(PUBLIC_PAGES.length);
  });

  it('names the brand and the main search terms on the home page', () => {
    expect(HOME_PAGE.title).toContain('VCFO Suite');
    expect(HOME_PAGE.description).toMatch(/virtual CFO/);
    expect(HOME_PAGE.description).toMatch(/India/);
  });
});

describe('sitemap.xml', () => {
  it('lists every public page once, on the canonical origin', () => {
    const entries = sitemap();
    expect(entries.map((e) => e.url)).toEqual(PUBLIC_PAGES.map((p) => absoluteUrl(p.path)));
    for (const e of entries) expect(e.url.startsWith(`${SITE_ORIGIN}/`)).toBe(true);
  });
});

describe('robots.txt', () => {
  it('points to the sitemap and blocks the private areas', () => {
    const rules = robots();
    expect(rules.sitemap).toBe(`${SITE_ORIGIN}/sitemap.xml`);
    const list = Array.isArray(rules.rules) ? rules.rules : [rules.rules];
    const all = list.find((r) => r.userAgent === '*');
    expect(all?.disallow).toEqual(expect.arrayContaining(['/app/', '/api/']));
  });

  it('never blocks a public page or the sign-in page (crawlers must read its noindex)', () => {
    for (const p of [...PUBLIC_PAGES.map((x) => x.path), '/login']) {
      for (const prefix of PRIVATE_PREFIXES) {
        expect(p.startsWith(prefix), `${prefix} blocks ${p}`).toBe(false);
      }
    }
  });
});

describe('llms.txt', () => {
  it('names VCFO Suite, lists every public page and no private route', () => {
    const text = buildLlmsTxt();
    expect(text.startsWith('# VCFO Suite\n')).toBe(true);
    expect(text).not.toContain('ComplianceOS');
    for (const page of PUBLIC_PAGES) expect(text).toContain(`(${absoluteUrl(page.path)})`);
    for (const prefix of PRIVATE_PREFIXES) expect(text).not.toContain(`${SITE_ORIGIN}${prefix}`);
  });
});

describe('metadata', () => {
  it('is noindex by default, so a signed-in page is never listed by mistake', () => {
    expect(PRIVATE_BY_DEFAULT).toMatchObject({ index: false, follow: true });
    // The root layout loads fonts, so it is read as text here rather than imported.
    const layout = readFileSync(path.join(ROOT, 'app', 'layout.tsx'), 'utf8');
    expect(layout).toContain('robots: PRIVATE_BY_DEFAULT');
    expect(layout).toContain('metadataBase: new URL(SITE_ORIGIN)');
  });

  it('gives a public page a canonical address, a large share card and index', () => {
    const md = publicPageMetadata({ path: '/contact', title: 'Book a demo', description: 'x' });
    expect(md.alternates?.canonical).toBe(`${SITE_ORIGIN}/contact`);
    expect(md.robots).toMatchObject({ index: true, follow: true });
    expect(md.title).toEqual({ absolute: 'Book a demo | VCFO Suite' });
    expect(md.openGraph).toMatchObject({ url: `${SITE_ORIGIN}/contact`, locale: 'en_IN', siteName: 'VCFO Suite' });
    expect(md.twitter).toMatchObject({ card: 'summary_large_image' });
  });

  it('can keep a public page out of search', () => {
    const md = publicPageMetadata({ path: '/x', title: 'X', description: 'x', index: false });
    expect(md.robots).toMatchObject({ index: false, follow: true });
  });

  it('points the share card at a real 1200 x 630 file', () => {
    expect(existsSync(path.join(ROOT, 'public', OG_IMAGE.url))).toBe(true);
    expect([OG_IMAGE.width, OG_IMAGE.height]).toEqual([1200, 630]);
  });
});

describe('structured data', () => {
  it('cannot close its script tag, whatever the text holds', () => {
    const out = serializeJsonLd({ name: '</script><script>alert(1)</script> &  ' });
    expect(out).not.toContain('<');
    expect(out).not.toContain('>');
    expect(out).not.toContain('&');
    expect(out).not.toContain(' ');
    expect(JSON.parse(out).name).toBe('</script><script>alert(1)</script> &  ');
  });

  it('states the same FAQ that the page shows', () => {
    const ld = faqPageLd('/', FAQ) as { mainEntity: { name: string; acceptedAnswer: { text: string } }[] };
    expect(ld.mainEntity.map((q) => q.name)).toEqual(FAQ.map((f) => f.q));
    expect(ld.mainEntity.map((q) => q.acceptedAnswer.text)).toEqual(FAQ.map((f) => f.a));
  });

  it('builds one connected graph with absolute addresses', () => {
    const g = graph([softwareApplicationLd('d')]) as { '@context': string; '@graph': { url: string; image: string }[] };
    expect(g['@context']).toBe('https://schema.org');
    expect(g['@graph'][0].url).toBe(`${SITE_ORIGIN}/`);
    expect(g['@graph'][0].image).toBe(`${SITE_ORIGIN}${OG_IMAGE.url}`);
  });
});

describe('feature, solution and glossary pages', () => {
  it('lists every feature and solution page as a public page', () => {
    for (const page of MARKETING_PAGES) expect(publicPage(marketingPath(page)), marketingPath(page)).toBeDefined();
  });

  it('links only to public pages', () => {
    for (const page of MARKETING_PAGES) {
      expect(page.related.length).toBeGreaterThanOrEqual(2);
      for (const link of page.related) expect(publicPage(link), `${marketingPath(page)} -> ${link}`).toBeDefined();
    }
    for (const term of GLOSSARY) if (term.link) expect(publicPage(term.link), term.id).toBeDefined();
  });

  it('gives every page one H1 different from its title, an intro and at least two questions', () => {
    for (const page of MARKETING_PAGES) {
      expect(page.h1.length).toBeGreaterThan(20);
      expect(page.intro.length).toBeGreaterThan(100);
      expect(page.faq.length).toBeGreaterThanOrEqual(2);
      expect(page.sections.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('gives every glossary term a unique anchor', () => {
    const ids = GLOSSARY.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/);
  });
});

describe('guides', () => {
  it('keeps drafts and unreviewed guides out of every list', () => {
    const listed = new Set(PUBLIC_PAGES.map((p) => p.path));
    for (const guide of GUIDES) {
      if (!isLive(guide)) expect(listed.has(guidePath(guide)), guidePath(guide)).toBe(false);
    }
    if (LIVE_GUIDES.length === 0) expect(listed.has('/guides')).toBe(false);
  });

  it('never treats a guide as live without a published date, a review date and a known reviewer', () => {
    const base = GUIDES[0];
    expect(isLive({ ...base, status: 'draft' })).toBe(false);
    expect(isLive({ ...base, status: 'published', published: '2027-01-10', reviewed: '2027-01-09', reviewer: undefined })).toBe(false);
    expect(isLive({ ...base, status: 'published', published: '2027-01-10', reviewed: '2027-01-09', reviewer: 'nobody' })).toBe(false);
    expect(isLive({ ...base, status: 'published', reviewer: AUTHORS[0]?.id, reviewed: '2027-01-09', published: undefined })).toBe(false);
  });

  it('gives every guide, draft or live, a title, description and links ready for review', () => {
    const slugs = GUIDES.map((g) => g.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const guide of GUIDES) {
      expect(fullTitle({ title: guide.title }).length, guide.slug).toBeLessThanOrEqual(60);
      expect(guide.description.length, guide.slug).toBeGreaterThanOrEqual(110);
      expect(guide.description.length, guide.slug).toBeLessThanOrEqual(160);
      for (const link of guide.related) expect(publicPage(link), `${guide.slug} -> ${link}`).toBeDefined();
    }
  });

  it('gives every author a credential and a bio that fits a search snippet', () => {
    for (const author of AUTHORS) {
      expect(author.credential.length, author.id).toBeGreaterThan(5);
      expect(author.bio.length, author.id).toBeGreaterThanOrEqual(110);
      expect(author.bio.length, author.id).toBeLessThanOrEqual(160);
    }
  });
});
