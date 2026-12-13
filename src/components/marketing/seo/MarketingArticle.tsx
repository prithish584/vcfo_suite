import Image from 'next/image';
import Link from 'next/link';
import { MarketingShell } from '@/components/marketing/MarketingShell';
import { LandingCta } from '@/components/marketing/sections/LandingCta';
import { Eyebrow } from '@/components/noir';
import { JsonLd } from '@/components/seo/JsonLd';
import type { JsonLdNode } from '@/lib/seo/json-ld';

export type Crumb = { name: string; path: string };

/**
 * The page frame for the public feature, solution and resource pages: breadcrumbs, one H1, the
 * body, and the demo call to action. It uses the same shell, type and colours as /roles, so these
 * pages follow the landing page's look without changing it.
 */
export function MarketingArticle({
  eyebrow,
  h1,
  intro,
  crumbs,
  structuredData,
  children,
}: {
  eyebrow: string;
  h1: string;
  intro: string;
  crumbs: Crumb[];
  structuredData: JsonLdNode;
  children: React.ReactNode;
}) {
  return (
    <MarketingShell>
      <JsonLd data={structuredData} />
      <section className="border-b border-line bg-surface">
        <div className="mx-auto max-w-4xl px-5 pb-12 pt-32 sm:px-8 sm:pt-36 lg:px-10">
          <nav aria-label="Breadcrumb" className="text-xs text-ink-muted">
            <ol className="flex flex-wrap items-center gap-1.5">
              {crumbs.map((crumb, i) => (
                <li key={crumb.path} className="flex items-center gap-1.5">
                  {i > 0 && <span aria-hidden="true">/</span>}
                  {i < crumbs.length - 1 ? (
                    <Link href={crumb.path} className="hover:text-brand">
                      {crumb.name}
                    </Link>
                  ) : (
                    <span aria-current="page" className="text-ink">
                      {crumb.name}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </nav>
          <div className="mt-8">
            <Eyebrow>{eyebrow}</Eyebrow>
          </div>
          <div className="mt-5 h-px w-12 bg-brand" />
          <h1 className="mt-7 max-w-3xl font-serif text-[clamp(2rem,4vw,2.9rem)] font-medium leading-[1.1] tracking-[-0.02em] text-ink">
            {h1}
          </h1>
          <p className="mt-5 max-w-2xl text-[15px] leading-[1.7] text-ink-muted sm:text-base">{intro}</p>
        </div>
      </section>
      <div className="mx-auto max-w-4xl px-5 py-14 sm:px-8 lg:px-10">{children}</div>
      <LandingCta />
    </MarketingShell>
  );
}

export function ArticleImage({ src, alt, width, height }: { src: string; alt: string; width: number; height: number }) {
  return (
    <figure className="mb-12 overflow-hidden rounded-xl border border-line bg-surface-sunken">
      <Image src={src} alt={alt} width={width} height={height} sizes="(min-width: 896px) 832px, 100vw" className="h-auto w-full" priority />
    </figure>
  );
}

export function ArticleSection({ heading, children }: { heading: string; children: React.ReactNode }) {
  return (
    <section className="mb-12">
      <h2 className="font-serif text-2xl font-medium tracking-[-0.01em] text-ink">{heading}</h2>
      <div className="mt-4 space-y-4 text-[15px] leading-[1.75] text-ink-muted">{children}</div>
    </section>
  );
}

export function ArticleFaq({ items }: { items: { q: string; a: string }[] }) {
  if (items.length === 0) return null;
  return (
    <section className="mb-12" aria-labelledby="faq-heading">
      <h2 id="faq-heading" className="font-serif text-2xl font-medium tracking-[-0.01em] text-ink">
        Questions
      </h2>
      <div className="mt-4 divide-y divide-line border-y border-line">
        {items.map((item) => (
          <div key={item.q} className="py-5">
            <h3 className="text-base font-medium text-ink">{item.q}</h3>
            <p className="mt-2 text-[15px] leading-[1.7] text-ink-muted">{item.a}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function RelatedLinks({ links }: { links: { name: string; path: string; summary: string }[] }) {
  if (links.length === 0) return null;
  return (
    <section aria-labelledby="related-heading">
      <h2 id="related-heading" className="font-serif text-2xl font-medium tracking-[-0.01em] text-ink">
        Related
      </h2>
      <ul className="mt-4 grid gap-4 sm:grid-cols-2">
        {links.map((link) => (
          <li key={link.path}>
            <Link
              href={link.path}
              className="block h-full rounded-xl border border-line p-5 transition-colors hover:border-brand"
            >
              <span className="text-base font-medium text-ink">{link.name}</span>
              <span className="mt-2 block text-sm leading-relaxed text-ink-muted">{link.summary}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
