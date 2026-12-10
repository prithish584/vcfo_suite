import type { BriefDocProps, DashboardDocProps, ListDocProps, StatementDocProps } from './pdf/templates';
import type { DocCells, DocColumn, DocMeta } from './types';

/**
 * Sample data for the kit's tests and for `scripts/doc-kit-samples.ts`. Plain objects, no database.
 */

export const SAMPLE_META: DocMeta = {
  title: 'Receivables Summary',
  client: 'Acme Advisory Private Limited',
  period: { label: 'November 2026', lines: ['Period: 1-Nov-26 to 30-Nov-26', 'Currency: INR (₹)'], version: 3 },
};

export const INVOICE_COLUMNS: DocColumn[] = [
  { key: 'client', label: 'Client', width: 2.2 },
  { key: 'invoice', label: 'Invoice', width: 1.2 },
  { key: 'due', label: 'Due date', width: 1.2, kind: 'date' },
  { key: 'amount', label: 'Amount', width: 1.4, kind: 'money' },
  { key: 'status', label: 'Status', width: 1.2, kind: 'status' },
];

const STATUSES = ['Overdue', 'Due today', 'Due later', 'Received', 'Pending', 'Late', 'Filed'];
const NAMES = ['Sharma Textiles Pvt Ltd', 'Kapoor & Sons', 'Nair Marine Exports', 'Bright Future Education Trust', 'Iyer Logistics LLP'];

/** `n` invoice rows, deterministic: every seventh amount is a credit note (negative), some carry paise. */
export function invoiceRows(n: number): DocCells[] {
  return Array.from({ length: n }, (_, i) => ({
    client: `${NAMES[i % NAMES.length]}${i % 11 === 0 ? ' (a long client name that must wrap onto a second line)' : ''}`,
    invoice: `INV/26-27/${String(1000 + i)}`,
    due: `2026-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`,
    amount: (i % 7 === 6 ? -1 : 1) * (12500 + i * 3170 + (i % 5 === 0 ? 0.5 : 0)),
    status: STATUSES[i % STATUSES.length],
  }));
}

const sum = (rows: DocCells[]) => rows.reduce((a, r) => a + Number(r.amount ?? 0), 0);

export const sampleList = (n = 14): ListDocProps => {
  const rows = invoiceRows(n);
  return {
    meta: SAMPLE_META,
    kpis: [
      { label: 'Total receivables', value: '₹45,26,384', change: '+₹2,23,340 vs last month', trend: 'up', tone: 'danger', icon: '₹' },
      { label: 'Overdue', value: '₹12,40,000', change: '−₹37,280 vs last month', trend: 'down', tone: 'positive', icon: '!' },
      { label: 'Collected', value: '₹8,05,500', change: 'Same as last month', trend: 'flat', icon: 'C' },
      { label: 'Net loss', value: '−₹1,25,000', negative: true, icon: '%' },
    ],
    sections: [
      { title: 'Open invoices', note: `${n} invoices`, columns: INVOICE_COLUMNS, rows, totals: { amount: sum(rows) } },
      {
        title: 'By partner',
        columns: INVOICE_COLUMNS,
        groups: [
          { label: 'Partner: A. Menon', rows: invoiceRows(3), subtotal: { amount: sum(invoiceRows(3)) } },
          { label: 'Partner: R. Gupta', rows: invoiceRows(2).slice(1) },
        ],
        totals: { amount: 123456.5 },
      },
    ],
    notes: ['Amounts are exact and include GST.', 'Credit notes are shown in red.'],
  };
};

export const sampleDashboard = (): DashboardDocProps => {
  const columns: DocColumn[] = [
    { key: 'name', label: 'Line', width: 2 },
    { key: 'amount', label: 'Amount', kind: 'money', width: 1.4 },
    { key: 'share', label: 'Share', kind: 'pct', width: 0.8 },
  ];
  const rows = (k: number): DocCells[] => Array.from({ length: 6 }, (_, i) => ({ name: `Item ${k}.${i + 1}`, amount: (i % 4 === 3 ? -1 : 1) * (240000 + i * 91234.5), share: 0.3 - i * 0.04 }));
  return {
    meta: { title: 'Monthly MIS Dashboard', client: 'Acme Advisory', period: { label: 'November 2026', lines: ['Period: 1-Nov-26 to 30-Nov-26'], version: 2 } },
    kpis: sampleList().kpis!.concat([{ label: 'EBITDA', value: '₹26,26,384', change: '+4.2 pts', trend: 'up', icon: '₹' }]),
    sections: [1, 2, 3].map((k) => ({ title: ['Organisation', 'Client level', 'Service line level'][k - 1], columns, rows: rows(k), totals: { amount: 2000000, share: 1 } })),
    notes: ['Revenue is up on October; two clients paid late.', 'Overheads stayed within budget.'],
  };
};

export const sampleStatement = (n = 12): StatementDocProps => {
  const rows: DocCells[] = Array.from({ length: n }, (_, i) => ({ date: `2026-10-${String((i % 28) + 1).padStart(2, '0')}`, ref: `INV-${200 + i}`, narration: i % 4 === 0 ? 'Professional fees for statutory audit and related advisory work for the year' : 'Monthly retainer', debit: i % 3 === 2 ? null : 25000 + i * 1000, credit: i % 3 === 2 ? 20000 : null }));
  return {
    meta: { title: 'Statement of Account', client: 'Sharma Textiles Pvt Ltd', period: { label: 'FY 2026-27', lines: ['1-Apr-2026 to 30-Nov-2026'] } },
    party: { items: [{ label: 'Party', value: 'Sharma Textiles Pvt Ltd' }, { label: 'GSTIN', value: '27AAAPS1234C1Z5' }, { label: 'Address', value: '14, Mill Road, Bhiwandi, Maharashtra 421302' }, { label: 'Statement date', value: '10-Dec-2026' }] },
    columns: [
      { key: 'date', label: 'Date', kind: 'date', width: 1.1 },
      { key: 'ref', label: 'Reference', width: 1.2 },
      { key: 'narration', label: 'Narration', width: 3 },
      { key: 'debit', label: 'Debit', kind: 'money', width: 1.3 },
      { key: 'credit', label: 'Credit', kind: 'money', width: 1.3 },
    ],
    rows,
    totals: { debit: 412000, credit: 80000 },
    balance: { label: 'Total outstanding', value: '₹ 3,32,000' },
    notes: ['Please quote the invoice number with every payment.'],
  };
};

export const sampleBrief = (): BriefDocProps => ({
  meta: { title: 'Compliance Brief', client: 'Acme Advisory', subtitle: 'Prepared on 10-Dec-2026' },
  blocks: [
    { type: 'heading', text: 'Where things stand' },
    { type: 'paragraph', text: 'Three filings are due this month. GSTR-3B for November is ready for review, and the TDS return for the quarter is waiting on two challans from the client.' },
    { type: 'bullets', items: ['GSTR-3B (Nov): ready for review', 'TDS 26Q (Q2): two challans pending', 'Advance tax: instalment of 15-Dec-2026 not yet paid'] },
    { type: 'table', title: 'Upcoming dates', columns: [{ key: 'form', label: 'Filing', width: 2 }, { key: 'due', label: 'Due', kind: 'date' }, { key: 'status', label: 'Status', kind: 'status' }], rows: [{ form: 'GSTR-3B', due: '2026-12-20', status: 'Due soon' }, { form: 'TDS 26Q', due: '2026-10-31', status: 'Overdue' }, { form: 'ITR', due: '2027-07-31', status: 'Upcoming' }] },
    { type: 'callout', label: 'Penalty exposure', value: '₹ 4,200' },
  ],
});
