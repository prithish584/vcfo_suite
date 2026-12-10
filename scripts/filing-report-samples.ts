/**
 * Writes a sample Filing Status Report (PDF, Excel, CSV) to look at.
 * Run: npx tsx scripts/filing-report-samples.ts <out-dir>
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ReportRow } from '../src/lib/compliance/filing-report/filing-report';
import { buildReportFile } from '../src/lib/compliance/filing-report/filing-report-files';

const AREAS = ['GST', 'TDS', 'ROC/MCA', 'Income tax', 'Payroll'];
const FILINGS = ['GSTR-3B', 'GSTR-1', 'TDS 26Q', 'AOC-4', 'Advance tax instalment', 'PF return', 'ESI return', 'MGT-7'];
const CLIENTS = ['Sharma Textiles Pvt Ltd', 'Nair Marine Exports LLP'];

const rows: ReportRow[] = Array.from({ length: 46 }, (_, i) => {
  const due = `2026-${String(8 + (i % 5)).padStart(2, '0')}-${String(5 + (i % 22)).padStart(2, '0')}`;
  const filed = i % 4 === 3 ? null : `2026-${String(8 + (i % 5)).padStart(2, '0')}-${String(4 + (i % 25)).padStart(2, '0')}`;
  return {
    dueDate: due, client: CLIENTS[i % 2]!, area: AREAS[i % AREAS.length]!, filing: FILINGS[i % FILINGS.length]!, period: 'Oct 2026', frequency: i % 3 ? 'monthly' : 'quarterly',
    filedOn: filed, reference: filed && i % 2 ? `AA27${String(1000000 + i * 7919)}Z${i % 9}` : null, status: filed ? 'Done' : 'Not started', proofFiles: filed ? i % 3 : 0,
  };
});

async function main(): Promise<void> {
  const out = process.argv[2];
  if (!out) throw new Error('Usage: npx tsx scripts/filing-report-samples.ts <out-dir>');
  mkdirSync(out, { recursive: true });
  const opts = { fyLabel: 'FY 2026-27', filters: ['Period: Aug to Dec 2026', 'Status: Not done'] };
  for (const format of ['pdf', 'xlsx', 'csv'] as const) {
    const file = await buildReportFile(format, rows, opts, 'sample', new Date('2026-12-10T10:00:00+05:30'));
    writeFileSync(path.join(out, file.fileName), file.body);
  }
  const one = await buildReportFile('pdf', rows.filter((r) => r.client === CLIENTS[0]), opts, 'one', new Date('2026-12-10T10:00:00+05:30'));
  writeFileSync(path.join(out, 'one-client.pdf'), one.body);
  console.log(`Wrote samples to ${out}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
