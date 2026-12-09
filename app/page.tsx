import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { LandingPage } from '@/components/marketing/LandingPage';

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

const TITLE = 'VCFO Suite: your complete compliance companion';
const DESCRIPTION =
  'VCFO Suite: your complete compliance companion. Incorporation, registrations and the statutory calendar for India companies, on one record shared by the firm and the client.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  openGraph: { title: TITLE, description: DESCRIPTION },
};

/**
 * LP-01: apply the visitor's landing theme before the first paint, so there is never a flash of the
 * wrong theme. Dark is the default; a visitor who chose light on this device gets light.
 */
const THEME_BEFORE_PAINT = `try{if(localStorage.getItem('vcfo.lp-theme')==='light')delete document.documentElement.dataset.lpTheme;else document.documentElement.dataset.lpTheme='dark'}catch(e){document.documentElement.dataset.lpTheme='dark'}`;

export default function HomePage() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: THEME_BEFORE_PAINT }} />
      <LandingPage fontClass={`${sans.variable} ${mono.variable}`} />
    </>
  );
}
