// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/**
 * Memory (Dec 2026): every pdf.js document the reader opens is destroyed when it is done, and the
 * page inspection reads its own copy of the file, so its decoded images are let go page by page.
 */

vi.mock('server-only', () => ({}));

const destroyed: number[] = [];
const inspectedWith: unknown[] = [];
let opened = 0;
vi.mock('unpdf', async (load) => {
  const real = await load<typeof import('unpdf')>();
  return {
    ...real,
    getDocumentProxy: async (...args: Parameters<typeof real.getDocumentProxy>) => {
      const pdf = await real.getDocumentProxy(...args);
      const id = (opened += 1);
      const destroy = pdf.loadingTask.destroy.bind(pdf.loadingTask);
      pdf.loadingTask.destroy = async () => {
        destroyed.push(id);
        return destroy();
      };
      return pdf;
    },
    inspectPages: async (data: Parameters<typeof real.inspectPages>[0]) => {
      inspectedWith.push(data);
      return real.inspectPages(data);
    },
  };
});

const { pdfLayout, renderPdfPages } = await import('./pdf-pages');
const fixture = readFileSync(join(process.cwd(), 'tests/ask/evals/fill/fixtures/drop-lease.pdf'));

describe('PDF pages and memory', () => {
  it('reads the layout, inspects a copy of the bytes and destroys the document', async () => {
    const layout = await pdfLayout(fixture);
    expect(layout.pages.length).toBeGreaterThan(0);
    expect(layout.pages.join(' ')).toMatch(/\w/);
    expect(inspectedWith).toHaveLength(1);
    expect(inspectedWith[0]).toBeInstanceOf(Uint8Array);
    expect(destroyed).toEqual([opened]);
  });

  it('destroys the document after rendering pages', async () => {
    const before = opened;
    const rendered = await renderPdfPages(fixture, [1]);
    expect(rendered?.[0]?.page).toBe(1);
    expect(rendered?.[0]?.jpeg.length).toBeGreaterThan(0);
    expect(destroyed).toContain(before + 1);
  });

  it('still refuses a file that is not a PDF', async () => {
    await expect(pdfLayout(Buffer.from('not a pdf'))).rejects.toThrow('This file is not a readable PDF.');
  });
});
