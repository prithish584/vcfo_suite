// @vitest-environment node
import { Text } from '@react-pdf/renderer';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { INVOICE_COLUMNS, invoiceRows, sampleBrief, sampleDashboard, sampleList, sampleStatement } from '../samples';
import { toTableRows } from '../rows';
import { Callout, DataTable, DocFrame, DocHeader, KeyValue, KpiRow, KpiTile, NotesBox, renderDocPdf, SectionBand, StatusPill } from './index';
import { BriefDoc, DashboardDoc, ListDoc, StatementDoc } from './templates';

/** The number of pages in a PDF buffer. */
const pages = (buf: Buffer) => (buf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;

async function render(doc: ReactElement): Promise<Buffer> {
  const buf = await renderDocPdf(doc);
  expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
  expect(buf.length).toBeGreaterThan(1500);
  return buf;
}

const inFrame = (...children: ReactElement[]) => (
  <DocFrame title="Test" header={<DocHeader title="Test" client="Acme" period={{ label: 'Nov 2026', lines: ['Period'], version: 2 }} />}>
    {children}
  </DocFrame>
);

describe('doc-kit pdf parts', () => {
  it('draws the frame with and without a header, in both orientations', async () => {
    await render(<DocFrame title="Plain"><Text>Hello</Text></DocFrame>);
    await render(<DocFrame title="Wide" orientation="landscape" header={<DocHeader title="Wide" subtitle="Sub" />}><Text>Hello</Text></DocFrame>);
  });

  it('draws KPI tiles with every tone, and an empty row', async () => {
    await render(inFrame(
      <KpiRow key="a" tiles={[{ label: 'A', value: '₹1', change: '+1', trend: 'up' }, { label: 'B', value: '−₹2', negative: true, change: '-2', trend: 'down' }, { label: 'C', value: '3', tone: 'warning', icon: '%' }]} />,
      <KpiRow key="b" tiles={[]} />,
      <KpiTile key="c" label="Solo" value="1" />,
    ));
  });

  it('draws bands, pills, notes, key-value and call-outs', async () => {
    await render(inFrame(
      <SectionBand key="a" title="Band" right="right" />,
      <StatusPill key="b" status="Overdue" />,
      <NotesBox key="c" notes={['One', 'Two']} />,
      <KeyValue key="d" title="Party" items={[{ label: 'A', value: 'B' }, { label: 'C', value: 'D' }]} columns={3} />,
      <Callout key="e" label="Total" value="₹ 1,000" />,
    ));
  });

  it('draws a table with every kind, group, subtotal and total, on a navy head', async () => {
    const columns = [
      ...INVOICE_COLUMNS,
      { key: 'rate', label: 'Rate', kind: 'pct' as const },
      { key: 'qty', label: 'Qty', kind: 'number' as const, align: 'center' as const },
    ];
    const rows = toTableRows(columns, { groups: [{ label: 'G', rows: invoiceRows(3).map((r) => ({ ...r, rate: -0.1, qty: 1234.5 })), subtotal: { amount: 5 } }], totals: { amount: 10 } });
    await render(inFrame(<DataTable key="t" columns={columns} rows={rows} head="navy" density="dense" zebra={false} />));
  });

  it('draws an empty table with its message', async () => {
    await render(inFrame(<DataTable key="t" columns={INVOICE_COLUMNS} rows={[]} emptyText="Nothing here." />));
  });
});

describe('doc-kit pdf templates', () => {
  it('renders the dashboard on one landscape page', async () => {
    expect(pages(await render(<DashboardDoc {...sampleDashboard()} />))).toBe(1);
  });

  it('renders a list, a statement and a brief', async () => {
    await render(<ListDoc {...sampleList()} />);
    await render(<StatementDoc {...sampleStatement()} />);
    await render(<BriefDoc {...sampleBrief()} />);
  });

  it('flows a 200-row list over several pages in both orientations', async () => {
    const portrait = await render(<ListDoc {...sampleList(200)} />);
    const landscape = await render(<ListDoc {...sampleList(200)} orientation="landscape" />);
    expect(pages(portrait)).toBeGreaterThan(3);
    expect(pages(landscape)).toBeGreaterThan(pages(portrait));
  }, 30_000);

  it('flows a long statement over several pages', async () => {
    expect(pages(await render(<StatementDoc {...sampleStatement(150)} />))).toBeGreaterThan(2);
  }, 30_000);

  it('renders with empty rows, no KPIs, no notes and no period', async () => {
    await render(<ListDoc meta={{ title: 'Empty' }} sections={[{ title: 'None', columns: INVOICE_COLUMNS, rows: [] }]} />);
    await render(<StatementDoc meta={{ title: 'S' }} party={{ items: [] }} columns={INVOICE_COLUMNS} rows={[]} />);
    await render(<BriefDoc meta={{ title: 'B' }} blocks={[]} />);
    await render(<DashboardDoc meta={{ title: 'D' }} kpis={[]} sections={[]} />);
  });

  it('wraps a very long name instead of clipping, in a narrow column', async () => {
    const rows = [{ client: 'A'.repeat(20) + ' ' + 'word '.repeat(60), invoice: 'X', due: '2026-01-01', amount: 1, status: 'Paid' }];
    await render(<ListDoc meta={{ title: 'Wrap' }} sections={[{ title: 'T', columns: INVOICE_COLUMNS, rows }]} />);
  });
});
