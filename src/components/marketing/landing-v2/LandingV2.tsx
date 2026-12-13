import { LANDING_FAQ } from './faq';
import { LandingScript } from './LandingScript';
import { LANDING_CSS, LANDING_HTML } from './markup';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The FAQ markup, from the same list the home page's FAQPage structured data reads. */
const FAQ_HTML = LANDING_FAQ.map(
  (f) => `    <details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`,
).join('\n');

type Props = {
  /** next/font class names, so the font files load with the page. */
  fontClass: string;
  /** next/font family lists for Public Sans and IBM Plex Mono. */
  sansFamily: string;
  monoFamily: string;
};

/**
 * The public landing at "/", from Ishwar's redesign: one dark page with the turning record in the
 * hero, the journey line, the four pinned stages, the comparison, Ask VCFO, the FAQ and the guide.
 * All text is in the server HTML, so search engines read the page without running its script.
 */
export function LandingV2({ fontClass, sansFamily, monoFamily }: Props) {
  const css = LANDING_CSS.replaceAll('__LP_SANS__', sansFamily).replaceAll('__LP_MONO__', monoFamily);
  const html = LANDING_HTML.replace('__LP_FAQ__', FAQ_HTML);
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <div className={`lp2 ${fontClass}`} dangerouslySetInnerHTML={{ __html: html }} />
      <LandingScript />
    </>
  );
}
