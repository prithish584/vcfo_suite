import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { answerBlockSchema, STAFF_BLOCK_TYPES, type AnswerBlockType } from '@/data/ask/blocks';
import { BLOCK_COMPONENTS, BlockRenderer } from './BlockRenderer';
import { BLOCK_SAMPLE_LIST, BLOCK_SAMPLES } from './samples';

/** Every type of the contract, read from the schema itself and not from a list kept by hand. */
const CONTRACT_TYPES = answerBlockSchema.options.map((option) => option.shape.type.value) as AnswerBlockType[];

/** Text each block must show for its sample. */
const KEY_TEXT: Record<AnswerBlockType, string[]> = {
  text: ['Three filings are due this week. Two of them wait for bank statements from the client.'],
  kpis: ['Open projects', '14', 'Overdue filings', 'Two are GST returns', '₹ 4,20,000'],
  records: ['Projects waiting on the client', 'Summit Foods Private Limited', 'Step 4: Name approval', 'Waiting', 'Due 2 Dec 2026', 'Showing 2 of 7'],
  table: ['Invoice', 'INV-1042', 'Northwind Traders', '₹ 82,600'],
  decision: ['Decision needed', 'Choose the registered office before the name is reserved', 'An owned office needs the latest utility bill.'],
  checklist: ['Documents for the DIN application', '1 of 4 done', 'PAN card of each director', 'pan-directors.pdf', 'Asked on 26 Nov', 'Missing'],
  deadlines: ['Due in the next 14 days', 'GSTR-3B for November', '20 Dec 2026', 'Due soon', 'Overdue', 'Board meeting notice'],
  clientBrief: ['Summit Foods Private Limited', 'In progress', 'Collect the signed DIR-2 from the second director.', 'Asha Rao', 'Bank statement for October', 'Open client'],
  ledger: ['Receivables by client', 'Summit Foods', '₹ 1,18,000', 'Total outstanding', '₹ 1,41,600', '31-60 days', '₹ 59,000'],
  agentRun: ['GST returns agent', 'Waiting', '50%', 'The one-time password from the client', 'Fill GSTR-1', 'Open run'],
  approvals: ['Approvals', '2 waiting', 'Filled form', 'SPICe+ Part B for Summit Foods', 'Reminder to Northwind Traders', 'Open'],
  draft: ['Email draft', 'accounts@summitfoods.example', 'Documents still needed for the DIN application', 'Open draft', 'Not sent. Check it before you send it.'],
  sources: ['Sources', 'Board resolution 12 Nov.pdf', 'Resolution · Page 2', 'Client questionnaire'],
};

describe('answer blocks', () => {
  it('has one component and one valid sample for every type of the contract', () => {
    expect(CONTRACT_TYPES.length).toBeGreaterThan(0);
    expect([...CONTRACT_TYPES].sort()).toEqual([...STAFF_BLOCK_TYPES].sort());
    for (const type of CONTRACT_TYPES) {
      expect(BLOCK_COMPONENTS[type], `component for ${type}`).toBeTypeOf('function');
      expect(BLOCK_SAMPLES[type]?.type, `sample for ${type}`).toBe(type);
      const parsed = answerBlockSchema.safeParse(BLOCK_SAMPLES[type]);
      expect(parsed.success, `sample for ${type} passes the schema`).toBe(true);
    }
    expect(Object.keys(BLOCK_COMPONENTS).sort()).toEqual([...CONTRACT_TYPES].sort());
    expect(Object.keys(BLOCK_SAMPLES).sort()).toEqual([...CONTRACT_TYPES].sort());
  });

  it.each(CONTRACT_TYPES)('renders the %s block with its key text', (type) => {
    const { container } = render(<BlockRenderer blocks={[BLOCK_SAMPLES[type]]} />);
    const block = container.querySelector<HTMLElement>(`[data-block="${type}"]`);
    expect(block).not.toBeNull();
    for (const text of KEY_TEXT[type]) {
      expect(within(block as HTMLElement).getAllByText(text, { exact: false }).length, `"${text}" in ${type}`).toBeGreaterThan(0);
    }
  });

  it('renders every sample in one answer, in order', () => {
    const { container } = render(<BlockRenderer blocks={BLOCK_SAMPLE_LIST} />);
    const drawn = [...container.querySelectorAll('[data-block]')].map((el) => el.getAttribute('data-block'));
    expect(drawn).toEqual(BLOCK_SAMPLE_LIST.map((block) => block.type));
  });

  it('renders nothing for a malformed block and does not throw', () => {
    const bad: unknown[] = [
      null,
      'text',
      42,
      {},
      { type: 'unknown', text: 'x' },
      { type: 'text' },
      { type: 'kpis', items: [] },
      { type: 'table', columns: ['One'], rows: [] },
      { type: 'records', items: [{ id: 'a', title: 'A', href: 'https://example.com' }] },
      { type: 'draft', channel: 'sms', body: 'x' },
    ];
    for (const item of bad) {
      const { container, unmount } = render(<BlockRenderer blocks={[item]} />);
      expect(container.innerHTML, JSON.stringify(item)).toBe('');
      unmount();
    }
    for (const blocks of [undefined, null, 'text', 7, {}, []]) {
      const { container, unmount } = render(<BlockRenderer blocks={blocks} />);
      expect(container.innerHTML).toBe('');
      unmount();
    }
  });

  it('skips a bad block and keeps the good ones beside it', () => {
    const { container } = render(<BlockRenderer blocks={[{ type: 'kpis', items: [] }, BLOCK_SAMPLES.text, { nope: true }, BLOCK_SAMPLES.decision]} />);
    expect([...container.querySelectorAll('[data-block]')].map((el) => el.getAttribute('data-block'))).toEqual(['text', 'decision']);
  });

  it('draws real lists and a real table with header cells', () => {
    render(<BlockRenderer blocks={[BLOCK_SAMPLES.table, BLOCK_SAMPLES.records]} />);
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('columnheader').map((th) => th.getAttribute('scope'))).toEqual(['col', 'col', 'col']);
    expect(within(table).getAllByRole('rowheader').map((th) => th.textContent)).toEqual(['INV-1042', 'INV-1043', 'Total']);
    expect(table.querySelectorAll('tbody td.text-right').length).toBe(2);
    expect(screen.getAllByRole('listitem').length).toBe(2);
  });

  it('links only to in-app paths and never offers to send or approve', () => {
    render(<BlockRenderer blocks={[BLOCK_SAMPLES.draft, BLOCK_SAMPLES.approvals, BLOCK_SAMPLES.records, BLOCK_SAMPLES.sources]} />);
    const links = screen.getAllByRole('link');
    expect(links.length).toBe(4);
    for (const link of links) expect(link.getAttribute('href')).toMatch(/^\/app\//);
    expect(screen.getByRole('link', { name: 'Open draft' }).getAttribute('href')).toBe('/app/lead/drafts/dr-1');
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.queryByText(/^(send|approve)$/i)).toBeNull();
  });

  it('gives every tone a word, so colour is never the only signal', () => {
    render(<BlockRenderer blocks={[BLOCK_SAMPLES.checklist, BLOCK_SAMPLES.agentRun]} />);
    expect(screen.getAllByRole('img', { name: 'Done' }).length).toBe(2);
    expect(screen.getAllByRole('img', { name: 'In progress' }).length).toBe(2);
    expect(screen.getAllByRole('img', { name: 'Not started' }).length).toBe(2);
    expect(screen.getAllByRole('img', { name: 'Missing' }).length).toBe(1);
  });
});
