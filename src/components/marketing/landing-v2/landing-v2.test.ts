import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LANDING_FAQ } from './faq';
import { LANDING_CSS, LANDING_HTML, LANDING_SCRIPT_SRC } from './markup';

const PUBLIC = path.resolve(__dirname, '../../../../public');

describe('landing page (Ishwar design)', () => {
  it('has one h1 and the section ids the nav and the guide point to', () => {
    expect(LANDING_HTML.match(/<h1[\s>]/g)).toHaveLength(1);
    for (const id of ['top', 'journey', 'incorporate', 'comply', 'ask', 'faq', 'demo']) {
      expect(LANDING_HTML, `#${id}`).toContain(`id="${id}"`);
    }
  });

  it('loads no inline image data, no Google Fonts and no absolute links to the live site', () => {
    expect(LANDING_HTML).not.toContain('base64');
    expect(LANDING_CSS).not.toContain('base64');
    expect(LANDING_CSS).not.toContain('fonts.googleapis');
    expect(LANDING_HTML).not.toContain('vcfosuite.com');
  });

  it('gives every image alt text and a file that exists', () => {
    const imgs = LANDING_HTML.match(/<img[^>]*>/g) ?? [];
    expect(imgs.length).toBeGreaterThan(0);
    for (const tag of imgs) {
      expect(tag, tag.slice(0, 80)).toMatch(/alt="[^"]+"/);
      const src = tag.match(/src="([^"]+)"/)?.[1] ?? '';
      expect(existsSync(path.join(PUBLIC, src)), src).toBe(true);
    }
  });

  it('keeps the internal links to the feature pages and the glossary', () => {
    for (const href of ['/features/company-incorporation', '/features/compliance-calendar', '/features/ask-vcfo', '/features', '/glossary', '/login', '/contact']) {
      expect(LANDING_HTML).toContain(`href="${href}"`);
    }
  });

  it('renders the FAQ from the list its structured data reads', () => {
    expect(LANDING_HTML).toContain('__LP_FAQ__');
    expect(LANDING_FAQ).toHaveLength(6);
  });

  it('ships its script', () => {
    const js = readFileSync(path.join(PUBLIC, LANDING_SCRIPT_SRC), 'utf8');
    expect(js.length).toBeGreaterThan(1000);
  });
});
