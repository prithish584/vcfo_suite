/**
 * Writes sample receivables documents (PDF, Excel, statement PDF and Excel) to look at.
 * Run: npx tsx scripts/receivables-samples.ts <out-dir>
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { SnapshotRow } from '../src/lib/receivables/model';
import { receivablesPdf } from '../src/lib/receivables/pdf';
import { buildStatement } from '../src/lib/receivables/statement';
import { statementPdf } from '../src/lib/receivables/statement-pdf';
import { statementWorkbook } from '../src/lib/receivables/statement-xlsx';
import { receivablesWorkbook } from '../src/lib/receivables/xlsx';

const TODAY = '2026-11-12';
const base = { partnerId: null, partnerSlug: 'yash', partnerName: 'Yash Babbar', paidOn: null, paidAmount: null, paidVia: null, partPaid: 0, remindersPausedUntil: null, pauseReason: null, status: 'open' as const };
const clients = ['Sharma Textiles Pvt Ltd', 'Nair Marine Exports', 'Iyer Logistics LLP', 'Kapoor & Sons', 'Bright Future Education Trust'];
const rows = (foreign: boolean): SnapshotRow[] =>
  Array.from({ length: 14 }, (_, i) => {
    const fx = foreign && i % 5 === 4;
    return {
      ...base,
      id: `r${i}`,
      invoiceMonth: i < 8 ? '2026-09-01' : '2026-10-01',
      clientName: clients[i % clients.length],
      invoiceNo: `SC/26/${100 + i}`,
      dueDate: `2026-11-${String(2 + i * 2).padStart(2, '0')}`,
      amountInr: fx ? 996000 : 125000 + i * 213456.5,
      ...(fx ? { currency: 'USD', fcAmount: 12000, fxRate: 83 } : {}),
      ...(i % 6 === 5 ? { status: 'received' as const, paidOn: '2026-11-09', paidAmount: 125000 + i * 213456.5 } : {}),
    };
  });

async function main(): Promise<void> {
  const out = process.argv[2];
  if (!out) throw new Error('Usage: npx tsx scripts/receivables-samples.ts <out-dir>');
  mkdirSync(out, { recursive: true });
  const w = (name: string, bytes: Uint8Array) => writeFileSync(path.join(out, name), bytes);
  w('receivables.pdf', await receivablesPdf(rows(false), TODAY, { client: 'Demo Summit Advisory' }));
  w('receivables-fx.pdf', await receivablesPdf(rows(true), TODAY, { client: 'Demo Summit Advisory' }));
  w('receivables.xlsx', await receivablesWorkbook(rows(false), TODAY, { client: 'Demo Summit Advisory' }));
  w('receivables-fx.xlsx', await receivablesWorkbook(rows(true), TODAY, { client: 'Demo Summit Advisory' }));
  const st = buildStatement(
    rows(false).map((r) => ({ ...r, invoiceDate: r.invoiceMonth })),
    { client: null, from: '2026-09-01', to: '2026-11-12' },
  );
  w('statement.pdf', await statementPdf(st, 'Demo Summit Advisory', { address: 'Baner Road, Pune 411045' }));
  w('statement.xlsx', await statementWorkbook(st, 'Demo Summit Advisory'));
  console.log(`Wrote samples to ${out}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
