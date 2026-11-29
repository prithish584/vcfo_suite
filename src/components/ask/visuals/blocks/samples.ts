import type { AnswerBlock, AnswerBlockType, BlockOf } from '@/data/ask/blocks';

/**
 * One fixed sample per block type. The tests render them, and other code (a preview page, an
 * eval) can reuse them. Every sample passes `answerBlockSchema`.
 */
export const BLOCK_SAMPLES: { [T in AnswerBlockType]: BlockOf<T> } = {
  text: { type: 'text', text: 'Three filings are due this week. Two of them wait for bank statements from the client.' },
  kpis: {
    type: 'kpis',
    items: [
      { label: 'Open projects', value: '14' },
      { label: 'Overdue filings', value: '3', tone: 'bad', sub: 'Two are GST returns' },
      { label: 'Received this month', value: '₹ 4,20,000', tone: 'ok' },
    ],
  },
  records: {
    type: 'records',
    title: 'Projects waiting on the client',
    items: [
      { id: 'eng-1', title: 'Summit Foods Private Limited', sub: 'Step 12: DIN application', status: 'Waiting', tone: 'warn', due: '2 Dec 2026', href: '/app/lead/projects/eng-1' },
      { id: 'eng-2', title: 'Northwind Traders LLP', sub: 'Step 4: Name approval', status: 'In progress', tone: 'prog' },
    ],
    total: 7,
  },
  table: {
    type: 'table',
    title: 'Invoices for November',
    columns: ['Invoice', 'Client', 'Amount'],
    rows: [
      ['INV-1042', 'Summit Foods', '₹ 59,000'],
      ['INV-1043', 'Northwind Traders', '₹ 23,600'],
    ],
    totalRow: ['Total', '', '₹ 82,600'],
    numeric: [2],
  },
  decision: {
    type: 'decision',
    title: 'Choose the registered office before the name is reserved',
    points: ['A rented office needs a no-objection letter from the owner.', 'An owned office needs the latest utility bill.'],
  },
  checklist: {
    type: 'checklist',
    title: 'Documents for the DIN application',
    items: [
      { label: 'PAN card of each director', state: 'done', file: 'pan-directors.pdf' },
      { label: 'Address proof', state: 'now', note: 'Asked on 26 Nov' },
      { label: 'Passport photograph', state: 'next' },
      { label: 'Signed consent in form DIR-2', state: 'missing' },
    ],
  },
  deadlines: {
    type: 'deadlines',
    title: 'Due in the next 14 days',
    items: [
      { label: 'GSTR-3B for November', date: '20 Dec 2026', tone: 'warn', sub: 'Summit Foods', href: '/app/lead/compliances' },
      { label: 'TDS payment', date: '7 Dec 2026', tone: 'bad' },
      { label: 'Board meeting notice', date: '12 Dec 2026' },
    ],
  },
  clientBrief: {
    type: 'clientBrief',
    company: 'Summit Foods Private Limited',
    status: 'In progress',
    tone: 'prog',
    next: 'Collect the signed DIR-2 from the second director.',
    facts: [
      { label: 'Project lead', value: 'Asha Rao' },
      { label: 'Step', value: '12 of 34' },
    ],
    open: ['Address proof of the second director', 'Bank statement for October'],
    href: '/app/lead/projects/eng-1',
  },
  ledger: {
    type: 'ledger',
    title: 'Receivables by client',
    rows: [
      { label: 'Summit Foods', amount: '₹ 1,18,000', sub: '2 invoices', tone: 'bad' },
      { label: 'Northwind Traders', amount: '₹ 23,600' },
    ],
    total: { label: 'Total outstanding', amount: '₹ 1,41,600' },
    buckets: [
      { label: '0-30 days', amount: '₹ 23,600', value: 23600 },
      { label: '31-60 days', amount: '₹ 59,000', value: 59000 },
      { label: 'Over 60 days', amount: '₹ 59,001', value: 59001 },
    ],
  },
  agentRun: {
    type: 'agentRun',
    agent: 'GST returns agent',
    company: 'Summit Foods Private Limited',
    status: 'Waiting',
    tone: 'warn',
    progress: 0.5,
    waitingFor: 'The one-time password from the client',
    steps: [
      { label: 'Read the sales register', state: 'done' },
      { label: 'Fill GSTR-1', state: 'now' },
      { label: 'File the return', state: 'next' },
    ],
    href: '/app/admin/agents/run-1',
  },
  approvals: {
    type: 'approvals',
    items: [
      { id: 'ap-1', kind: 'Filled form', title: 'SPICe+ Part B for Summit Foods', sub: 'Filled by Ask VCFO on 28 Nov', href: '/app/lead/approvals/ap-1' },
      { id: 'ap-2', kind: 'Email', title: 'Reminder to Northwind Traders' },
    ],
  },
  draft: {
    type: 'draft',
    channel: 'email',
    to: 'accounts@summitfoods.example',
    subject: 'Documents still needed for the DIN application',
    body: 'Dear Mr Rao,\n\nWe still need the address proof of the second director.\n\nRegards,\nSBC',
    href: '/app/lead/drafts/dr-1',
  },
  sources: {
    type: 'sources',
    items: [
      { name: 'Board resolution 12 Nov.pdf', kind: 'Resolution', page: '2', href: '/app/lead/documents/doc-1' },
      { name: 'Client questionnaire', kind: 'Form' },
    ],
  },
};

/** The samples as a list, in contract order, for a preview or a renderer test. */
export const BLOCK_SAMPLE_LIST: AnswerBlock[] = Object.values(BLOCK_SAMPLES);
