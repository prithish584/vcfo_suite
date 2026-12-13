import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { LANDING_FAQ } from '@/components/marketing/landing-v2/faq';
import { LandingV2 } from '@/components/marketing/landing-v2/LandingV2';
import { JsonLd } from '@/components/seo/JsonLd';
import {
  faqPageLd,
  graph,
  organizationLd,
  softwareApplicationLd,
  webPageLd,
  websiteLd,
} from '@/lib/seo/json-ld';
import { HOME_PAGE } from '@/lib/seo/public-pages';
import { publicPageMetadata } from '@/lib/seo/site';

// The landing uses Public Sans for text and IBM Plex Mono for labels (VCFO Suite Design System v1.5).
// The variables are scoped to the landing root; the portals keep Roboto from app/layout.tsx.
// Public Sans is the file the v6 landing embedded: the current Google build sets about 3% wider and moves line breaks.
const sans = localFont({
  src: '../public/landing/public-sans.woff2',
  weight: '400 600',
  variable: '--lp-sans',
  display: 'swap',
});
// Kept in public/fonts so a build never downloads from Google Fonts.
const mono = localFont({
  src: [
    { path: '../public/fonts/ibm-plex-mono-400-latin.woff2', weight: '400', style: 'normal' },
    { path: '../public/fonts/ibm-plex-mono-500-latin.woff2', weight: '500', style: 'normal' },
  ],
  variable: '--lp-mono',
  display: 'swap',
});

const PAGE = HOME_PAGE;

export const metadata: Metadata = publicPageMetadata({
  path: PAGE.path,
  title: PAGE.title,
  absoluteTitle: true,
  description: PAGE.description,
});

/** What the home page says about VCFO Suite, its maker and its FAQ, as one schema.org graph. */
const STRUCTURED_DATA = graph([
  organizationLd(),
  websiteLd(),
  softwareApplicationLd(PAGE.description),
  webPageLd({ path: PAGE.path, name: PAGE.title, description: PAGE.description }),
  faqPageLd(PAGE.path, LANDING_FAQ),
]);

export default function HomePage() {
  return (
    <>
      <JsonLd data={STRUCTURED_DATA} />
      <LandingV2
        fontClass={`${sans.variable} ${mono.variable}`}
        sansFamily={sans.style.fontFamily}
        monoFamily={mono.style.fontFamily}
      />
    </>
  );
}
