/**
 * Renders the Filing Status Report PDF and Excel from made-up filings, through the same builder as the
 * Export button, so the layout can be checked without a database. Run: `npm run filings:demo-pdf`
 * (writes `filings-demo.pdf` and `filings-demo.xlsx` in the working folder, or next to the path given
 * as the first argument). Every client name and reference here is invented.
 */
import { writeFileSync } from 'node:fs';
import { buildReportFile } from '../src/lib/compliance/filing-report/filing-report-files';
import type { ReportRow } from '../src/lib/compliance/filing-report/filing-report';

const TODAY = '2026-12-11';
const out = process.argv[2] ?? 'filings-demo.pdf';

// A small seeded random source, so the demo is the same on every run.
let seed = 20261211;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

const CLIENTS = [
  'Aravalli Foods Pvt Ltd',
  'Bluepeak Logistics LLP',
  'Coromandel Textiles Pvt Ltd',
  'Deccan Health Labs Pvt Ltd',
  'Everfresh Agro Pvt Ltd',
  'Finch Analytics Pvt Ltd',
  'Gulmohar Interiors LLP',
  'Harbour Edge Ventures Pvt Ltd',
];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const iso = (y: number, m0: number, d: number) => {
  const dt = new Date(Date.UTC(y, m0, d));
  return dt.toISOString().slice(0, 10);
};
const addDays = (date: string, n: number) => iso(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10) + n);

/** Filed a few days early, now and then a few days late, and sometimes not yet (overdue) when the due date is recent. */
function filedFor(due: string, client: number): string | null {
  if (due >= TODAY) return rand() < 0.15 && addDays(due, -4) < TODAY ? addDays(due, -3) : null;
  const daysAgo = Math.round((Date.parse(TODAY) - Date.parse(due)) / 86_400_000);
  const shaky = client === 2 || client === 6; // two clients who are often late
  const r = rand();
  if (daysAgo < 75 && r < (shaky ? 0.35 : 0.06)) return null;
  if (r < (shaky ? 0.55 : 0.16)) return addDays(due, 1 + Math.floor(rand() * 9));
  return addDays(due, -Math.floor(rand() * 6));
}

const rows: ReportRow[] = [];
let ref = 0;
const add = (client: number, area: string, filing: string, frequency: string, period: string, dueDate: string) => {
  const filedOn = filedFor(dueDate, client);
  rows.push({
    dueDate,
    client: CLIENTS[client]!,
    area,
    filing,
    period,
    frequency,
    filedOn,
    reference: filedOn ? `AA${String(270000 + ++ref * 37).padStart(6, '0')}${'KQRTZ'[ref % 5]}` : null,
    status: filedOn ? 'Done' : 'Not started',
    proofFiles: filedOn ? 1 : 0,
  });
};

CLIENTS.forEach((_, c) => {
  // Monthly: the month each return reports on, April 2026 to March 2027.
  for (let i = 0; i < 12; i++) {
    const m0 = (3 + i) % 12;
    const y = i < 9 ? 2026 : 2027;
    const period = `${MONTHS[m0]} ${y}`;
    const nextY = m0 === 11 ? y + 1 : y;
    const nextM = (m0 + 1) % 12;
    if (c !== 5) add(c, 'GST', 'GSTR-1', 'monthly', period, iso(nextY, nextM, 11));
    add(c, 'GST', 'GSTR-3B', 'monthly', period, iso(nextY, nextM, 20));
    add(c, 'Income tax', 'TDS payment', 'monthly', period, m0 === 2 ? iso(nextY, 3, 30) : iso(nextY, nextM, 7));
    if (c % 3 !== 1) add(c, 'Labour', 'PF and ESI', 'monthly', period, iso(nextY, nextM, 15));
  }
  // Quarterly and half-yearly.
  const quarters = [
    ['Apr–Jun 2026', iso(2026, 6, 31), iso(2026, 5, 15)],
    ['Jul–Sep 2026', iso(2026, 9, 31), iso(2026, 8, 15)],
    ['Oct–Dec 2026', iso(2027, 0, 31), iso(2026, 11, 15)],
    ['Jan–Mar 2027', iso(2027, 4, 31), iso(2027, 2, 15)],
  ] as const;
  for (const [period, tdsDue, advDue] of quarters) {
    add(c, 'Income tax', 'TDS return 24Q', 'quarterly', period, tdsDue);
    add(c, 'Income tax', 'TDS return 26Q', 'quarterly', period, tdsDue);
    if (c % 2 === 0) add(c, 'Income tax', 'Advance tax', 'quarterly', period, advDue);
  }
  if (c === 5) for (const [period, , ] of quarters) add(c, 'GST', 'GSTR-1 (QRMP)', 'quarterly', period, addDays(quarters.find((q) => q[0] === period)![1], -18));
  add(c, 'MCA', 'MSME-1', 'half-yearly', 'Apr–Sep 2026', iso(2026, 9, 31));
  add(c, 'MCA', 'MSME-1', 'half-yearly', 'Oct 2026–Mar 2027', iso(2027, 3, 30));
  // Yearly.
  add(c, 'MCA', 'DPT-3', 'annual', 'FY 2025-26', iso(2026, 5, 30));
  add(c, 'MCA', 'DIR-3 KYC', 'annual', 'FY 2026-27', iso(2026, 8, 30));
  add(c, 'Income tax', 'Tax audit (3CD)', 'annual', 'FY 2025-26', iso(2026, 8, 30));
  add(c, 'Income tax', 'ITR-6', 'annual', 'AY 2026-27', iso(2026, 9, 31));
  add(c, 'MCA', 'AOC-4', 'annual', 'FY 2025-26', iso(2026, 9, 29));
  add(c, 'MCA', 'MGT-7', 'annual', 'FY 2025-26', iso(2026, 10, 28));
  add(c, 'GST', 'GSTR-9', 'annual', 'FY 2025-26', iso(2026, 11, 31));
  if (c === 3) add(c, 'MCA', 'ADT-1', 'one-time', 'FY 2026-27', iso(2026, 9, 14));
});

// Noon in India on the demo day, so todayIST gives TODAY.
const now = new Date(`${TODAY}T06:30:00Z`);
for (const format of ['pdf', 'xlsx'] as const) {
  const file = await buildReportFile(format, rows, { fyLabel: 'FY 2026-27' }, 'demo', now);
  const path = out.replace(/\.pdf$/, '') + `.${format}`;
  writeFileSync(path, file.body);
  console.log(`Wrote ${path} (${rows.length} filings, ${CLIENTS.length} clients, ${Math.round(file.body.length / 1024)} KB)`);
}
