// @vitest-environment node
import type { ReactElement } from 'react';
import { extractText, getDocumentProxy } from 'unpdf';
import { describe, expect, it } from 'vitest';
import { INVOICE_COLUMNS, invoiceRows } from '../samples';
import { renderDocPdf } from './index';
import { ListDoc } from './templates';

async function pageTexts(doc: ReactElement): Promise<string[]> {
  const buf = await renderDocPdf(doc);
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const { text } = await extractText(pdf, { mergePages: false });
  return text;
}

const meta = { title: 'Keep together', client: 'Acme' };
const pageOf = (texts: string[], needle: string) => texts.findIndex((t) => t.includes(needle));

/**
 * Sweep the first section's length so the second band lands at every height near the page
 * bottom; the band must always share a page with its first data row.
 */
describe('section bands stay with their tables', () => {
  it('never leaves a band alone at the foot of a page', async () => {
    for (let n = 24; n <= 44; n += 1) {
      const rows = invoiceRows(n).map((r, i) => ({ ...r, client: `First ${i}`, invoice: `A-${i}` }));
      const second = invoiceRows(4).map((r, i) => ({ ...r, client: `Second ${i}`, invoice: `B-${i}` }));
      const texts = await pageTexts(
        <ListDoc
          meta={meta}
          sections={[
            { title: 'FIRSTBAND', columns: INVOICE_COLUMNS, rows },
            { title: 'SECONDBAND', columns: INVOICE_COLUMNS, rows: second },
          ]}
        />,
      );
      expect(pageOf(texts, 'SECONDBAND'), `n=${n}`).toBe(pageOf(texts, 'B-0'));
    }
  }, 120_000);

  it('keeps a group heading with its first row', async () => {
    for (let n = 24; n <= 44; n += 1) {
      const rows = invoiceRows(n).map((r, i) => ({ ...r, invoice: `A-${i}` }));
      const grp = invoiceRows(3).map((r, i) => ({ ...r, invoice: `G-${i}` }));
      const texts = await pageTexts(
        <ListDoc
          meta={meta}
          sections={[
            { title: 'FIRSTBAND', columns: INVOICE_COLUMNS, rows },
            { title: 'SECONDBAND', columns: INVOICE_COLUMNS, groups: [{ label: 'GROUPHEAD', rows: grp }] },
          ]}
        />,
      );
      expect(pageOf(texts, 'GROUPHEAD'), `n=${n}`).toBe(pageOf(texts, 'G-0'));
    }
  }, 120_000);
});
