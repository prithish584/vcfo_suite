import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { LandingPage } from '@/components/marketing/LandingPage';
import { FAQ } from '@/components/marketing/landing/content';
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

// The landing keeps the old v6 type: Public Sans for text, IBM Plex Mono for labels.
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
  faqPageLd(PAGE.path, FAQ),
]);

/**
 * LP-01: apply the visitor's landing theme before the first paint, so there is never a flash of the
 * wrong theme. Dark is the default; a visitor who chose light on this device gets light.
 */
const THEME_BEFORE_PAINT = `try{if(localStorage.getItem('vcfo.lp-theme')==='light')delete document.documentElement.dataset.lpTheme;else document.documentElement.dataset.lpTheme='dark'}catch(e){document.documentElement.dataset.lpTheme='dark'}`;

export default function HomePage() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: THEME_BEFORE_PAINT }} />
      <JsonLd data={STRUCTURED_DATA} />
      <LandingPage fontClass={`${sans.variable} ${mono.variable}`} />
    </>
  );
}
