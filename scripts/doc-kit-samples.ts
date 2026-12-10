/**
 * Writes a sample PDF and Excel file for each SBC Document Kit template, to look at.
 * Run: npx tsx scripts/doc-kit-samples.ts <out-dir>
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { BriefDoc, DashboardDoc, ListDoc, renderDocPdf, StatementDoc } from '../src/lib/doc-kit/pdf';
import { INVOICE_COLUMNS, invoiceRows, SAMPLE_META, sampleBrief, sampleDashboard, sampleList, sampleStatement } from '../src/lib/doc-kit/samples';
import { buildListWorkbook } from '../src/lib/doc-kit/xlsx';

async function main(): Promise<void> {
  const out = process.argv[2];
  if (!out) throw new Error('Usage: npx tsx scripts/doc-kit-samples.ts <out-dir>');
  mkdirSync(out, { recursive: true });
  const pdfs = {
    dashboard: createElement(DashboardDoc, sampleDashboard()),
    list: createElement(ListDoc, sampleList()),
    'list-long': createElement(ListDoc, { ...sampleList(120), orientation: 'landscape' as const }),
    statement: createElement(StatementDoc, sampleStatement()),
    brief: createElement(BriefDoc, sampleBrief()),
  };
  for (const [name, doc] of Object.entries(pdfs)) {
    writeFileSync(path.join(out, `${name}.pdf`), await renderDocPdf(doc));
  }
  const rows = invoiceRows(60);
  const xlsx = await buildListWorkbook({
    title: SAMPLE_META.title,
    client: SAMPLE_META.client,
    period: 'November 2026',
    sheets: [{ name: 'Open invoices', columns: INVOICE_COLUMNS, rows, totals: { amount: rows.reduce((a, r) => a + Number(r.amount), 0) } }],
  });
  writeFileSync(path.join(out, 'list.xlsx'), xlsx);
  console.log(`Wrote samples to ${out}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
