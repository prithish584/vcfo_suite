/**
 * Builds public/og/vcfo-suite.png, the 1200 x 630 card that link previews (WhatsApp, LinkedIn, X,
 * Slack, Teams) and search engines show for the public pages. It is a static file so it is served
 * from the CDN path with a long cache, never through the proxy, and never rebuilt per request.
 *
 *   npx tsx scripts/og-image.tsx
 *
 * It uses next/og (the same engine as the opengraph-image file convention) and its bundled font.
 * The mark is the VCFO mark from public/icon.svg, white wing for the navy card.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ImageResponse } from 'next/og';
import React from 'react';

const MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-14 -94 802 802"><path fill="#f65f00" d="M429,158 L334,224 L334,326 L378,381 L429,344Z"/><path fill="#f65f00" d="M544,79 L449,144 L449,333 L544,272Z"/><path fill="#f65f00" d="M664,1 L565,65 L565,260 L664,199Z"/><path fill="#ffffff" d="M286,598 L370,395 C292,275 142,209 1,226 C104,344 193,473 286,598Z"/><path fill="#f65f00" d="M774,150 L378,403 L371,397 L288,599 L297,612 L300,613Z"/></svg>`;
const MARK_SRC = `data:image/svg+xml;base64,${Buffer.from(MARK).toString('base64')}`;

const NAVY = '#0b1521';
const INK = '#e9eff6';
const MUTED = '#a5b4c6';
const BRAND = '#6aa2e8';

export function Card() {
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '64px 72px',
        background: `radial-gradient(circle at 18% 0%, #17304d 0%, ${NAVY} 55%)`,
        color: INK,
        fontFamily: 'sans-serif',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={MARK_SRC} width={84} height={84} alt="" />
        <div style={{ display: 'flex', fontSize: 44, fontWeight: 700, letterSpacing: -1 }}>VCFO Suite</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
        <div style={{ display: 'flex', fontSize: 64, fontWeight: 700, lineHeight: 1.08, letterSpacing: -1.5, maxWidth: 1000 }}>
          Compliance software for CA, CS and vCFO firms in India
        </div>
        <div style={{ display: 'flex', fontSize: 30, color: MUTED, maxWidth: 980, lineHeight: 1.35 }}>
          Incorporation, registrations and the statutory filing calendar, on one record shared with your clients.
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 26, color: MUTED }}>
        <div style={{ display: 'flex', gap: 28 }}>
          <span>MCA</span>
          <span>GST</span>
          <span>Income tax</span>
          <span>Payroll</span>
          <span>FEMA</span>
          <span>Labour</span>
        </div>
        <div style={{ display: 'flex', color: BRAND, fontWeight: 700 }}>vcfosuite.com</div>
      </div>
    </div>
  );
}

// The script runs outside Next.js, so JSX needs React in scope (classic runtime under tsx).
void React;

async function main() {
  const res = new ImageResponse(<Card />, { width: 1200, height: 630 });
  const out = path.join(process.cwd(), 'public', 'og', 'vcfo-suite.png');
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, Buffer.from(await res.arrayBuffer()));
  console.log(`wrote ${out}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
