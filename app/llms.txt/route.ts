import { PUBLIC_PAGES, type PublicPage } from '@/lib/seo/public-pages';
import { PUBLISHER, SITE_NAME, absoluteUrl } from '@/lib/seo/site';

export const dynamic = 'force-static';

const SECTION_ORDER: PublicPage['section'][] = ['Product', 'Features', 'Solutions', 'Resources', 'Company'];

/**
 * /llms.txt (llmstxt.org): a plain map of the public pages for AI assistants. Google says it does
 * not read this file; some other assistants do. It is built from the same list as the sitemap, so
 * it cannot drift again (the old static file still said "ComplianceOS" and listed private routes).
 */
export function buildLlmsTxt(pages: PublicPage[] = PUBLIC_PAGES): string {
  const lines: string[] = [
    `# ${SITE_NAME}`,
    '',
    `> ${SITE_NAME} is compliance software for chartered accountant, company secretary and virtual CFO (vCFO) firms in India. It runs company incorporation from name reservation to the certificate, the first 45 days after it, registrations, and the yearly statutory filing calendar (MCA, GST, Income tax, Payroll, FEMA and Labour) on one record that the firm and its clients share.`,
    '',
    `${SITE_NAME} is built and used by ${PUBLISHER.name} (${PUBLISHER.alternateName}), ${PUBLISHER.city}, India. Client data is hosted on AWS in the Mumbai region. Contact: ${PUBLISHER.email}.`,
  ];
  for (const section of SECTION_ORDER) {
    const inSection = pages.filter((p) => p.section === section);
    if (inSection.length === 0) continue;
    lines.push('', `## ${section}`, '');
    for (const page of inSection) lines.push(`- [${page.title}](${absoluteUrl(page.path)}): ${page.summary}`);
  }
  return `${lines.join('\n')}\n`;
}

export function GET() {
  return new Response(buildLlmsTxt(), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  });
}
