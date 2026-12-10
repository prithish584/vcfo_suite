// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The firm-branded PDFs (class (b) in docs/context/notes/incorporation-docs.md) now sit on the
 * SBC document kit (navy and orange, Roboto). They take every colour and face from `@/lib/doc-kit`:
 * a literal hex in their source, or the old purple Spectrum palette, means they left the kit.
 */
const BRANDED_PDFS = [
  'src/lib/reports/partner-report-document.tsx',
  'src/lib/ask/pdf-brief-document.tsx',
  'src/lib/ask/pdf-status-brief-document.tsx',
  'src/lib/budget/pdf.tsx',
];

describe('firm-branded PDFs use the SBC document kit', () => {
  it.each(BRANDED_PDFS)('%s', (file) => {
    const src = fs.readFileSync(path.join(process.cwd(), file), 'utf8');
    expect(src).toMatch(/from '@\/lib\/doc-kit(\/pdf)?'/);
    expect(src).not.toContain('spectrum-pdf');
    expect(src).not.toMatch(/['"`]#[0-9a-fA-F]{3,8}\b/);
    expect(src).not.toMatch(/fontFamily: '/);
  });
});
