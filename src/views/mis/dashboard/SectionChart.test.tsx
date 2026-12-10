import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { TableRow } from '@/lib/mis/section-views';
import { SectionChart } from './SectionChart';

/** The section chart as the dashboard, Expand and the share page draw it. */
describe('SectionChart', () => {
  const margins = {
    kind: 'donut' as const,
    format: 'pct' as const,
    centreLabel: 'Firm margin',
    centre: 0.58123,
    items: [
      { label: 'Talent Acquisition', value: 0.6797 },
      { label: 'Advisory', value: 0.55 },
    ],
  };

  it("draws a margin donut with the firm margin in the centre and each item's own margin in the legend", () => {
    render(<SectionChart chart={margins} large />);
    expect(screen.getByText('Firm margin')).toBeTruthy();
    expect(screen.getByText('58.12%')).toBeTruthy();
    expect(screen.getByText('67.97%')).toBeTruthy();
    expect(screen.getByText('55.00%')).toBeTruthy();
    // The ring carries each slice's own margin, to one decimal.
    expect(screen.getByText('68.0%')).toBeTruthy();
    // Not the share of the slices' total (55%), and no rupee amount.
    expect(screen.queryByText('55%')).toBeNull();
    expect(screen.queryByText(/₹/)).toBeNull();
  });

  it('keeps a money donut on shares and amounts', () => {
    render(
      <SectionChart
        chart={{
          kind: 'donut',
          centreLabel: 'Total revenue',
          centre: 400,
          items: [
            { label: 'BSS', value: 300 },
            { label: 'TA', value: 100 },
          ],
        }}
        money={(v) => `₹${v}`}
        large
      />,
    );
    expect(screen.getByText('₹400')).toBeTruthy();
    // The share, to one decimal, in the legend and on the ring.
    expect(screen.getAllByText('75.0%').length).toBe(2);
    expect(screen.getByText('₹300')).toBeTruthy();
  });

  it('labels a slice on the ring only where its figure fits; the legend keeps every item with its share', () => {
    const { container } = render(
      <SectionChart
        chart={{
          kind: 'donut',
          centreLabel: 'Total',
          centre: 1000,
          items: [
            { label: 'Large', value: 900 },
            { label: 'Edge', value: 50 },
            { label: 'Small one', value: 30 },
            { label: 'Small two', value: 20 },
          ],
        }}
        compact
      />,
    );
    const ring = [...container.querySelectorAll('span[aria-hidden].pointer-events-none')].map((s) => s.textContent);
    // On the dashboard's 152px ring a 5% slice is too thin for "5.0%", so it stays empty (owner, 10 Dec 2026).
    expect(ring).toEqual(['90.0%']);
    for (const label of ['Large', 'Edge', 'Small one', 'Small two']) expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByText('3.0%')).toBeTruthy();
    expect(screen.getByText('2.0%')).toBeTruthy();
  });

  describe('details pop-up (owner, 10 Dec 2026)', () => {
    const money = (v: number) => `₹${v}`;
    const row = (name: string, revenue: number, ebitda: number, margin: number): TableRow => ({
      cells: [
        { value: name, format: 'text' },
        { value: revenue, format: 'money' },
        { value: ebitda, format: 'money' },
        { value: margin, format: 'pct' },
      ],
    });
    const details = {
      eyebrow: 'Profitability – Client Level · EBITDA by Client',
      noun: ['client', 'clients'] as [string, string],
      table: {
        head: ['Client', 'Revenue', 'EBITDA', 'Margin'],
        rows: [
          row('Acme Labs', 1000, 400, 0.4),
          row('Gamma Works', 300, 60, 0.2),
          row('Harbor Legal', 200, 40, 0.2),
          row('Lumen Travel', 100, -50, -0.5),
          row('Maple Studio', 100, -30, -0.3),
          { kind: 'total', cells: [{ value: 'Total', format: 'text' }, { value: 1700, format: 'money' }, { value: 420, format: 'money' }, { value: 0.25, format: 'pct' }] },
        ] as TableRow[],
      },
    };
    const chart = {
      kind: 'donut' as const,
      centreLabel: 'Clients in profit',
      centre: 500,
      items: [
        { label: 'Acme Labs', value: 400 },
        { label: 'Others (2)', value: 100, band: 'none' as const, note: 'Gamma Works, Harbor Legal', members: ['Gamma Works', 'Harbor Legal'] },
        { label: 'Lumen Travel', value: -50 },
        { label: 'Maple Studio', value: -30 },
      ],
    };

    it('keeps the legend short: a group says how many it holds, and the losses are one red row', () => {
      render(<SectionChart chart={chart} money={money} compact details={details} />);
      expect(within(screen.getByRole('button', { name: /Others \(2\)/ })).getByText('See 2 clients')).toBeTruthy();
      expect(screen.queryByText('Gamma Works, Harbor Legal')).toBeNull();
      expect(screen.getByText('Loss-making (2)')).toBeTruthy();
      expect(screen.getByText('₹-80')).toBeTruthy();
      expect(screen.queryByText('Lumen Travel')).toBeNull();
    });

    it("opens a group's rows with their total from its legend row", () => {
      render(<SectionChart chart={chart} money={money} compact details={details} />);
      fireEvent.click(screen.getByRole('button', { name: /Others \(2\)/ }));
      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByText('Others (2)')).toBeTruthy();
      expect(within(dialog).getByText('20.0% of the ring')).toBeTruthy();
      expect(within(dialog).getByText('Gamma Works')).toBeTruthy();
      expect(within(dialog).getByText('Harbor Legal')).toBeTruthy();
      expect(within(dialog).getByText('Total (2)')).toBeTruthy();
      // Money columns add up; a margin column does not.
      expect(within(dialog).getByText('₹500')).toBeTruthy();
      // The EBITDA total, and the same figure in the chip under the title.
      expect(within(dialog).getAllByText('₹100')).toHaveLength(2);
      expect(within(dialog).queryByText('Acme Labs')).toBeNull();
    });

    it("opens one client's full table row, and the loss-makers as a group", () => {
      render(<SectionChart chart={chart} money={money} compact details={details} />);
      fireEvent.click(screen.getByRole('button', { name: /Acme Labs/ }));
      let dialog = screen.getByRole('dialog');
      expect(within(dialog).getByText('80.0% of the ring')).toBeTruthy();
      expect(within(dialog).getByText('Revenue')).toBeTruthy();
      expect(within(dialog).getByText('₹1,000')).toBeTruthy();
      expect(within(dialog).getByText('40.00%')).toBeTruthy();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
      expect(screen.queryByRole('dialog')).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: /Loss-making \(2\)/ }));
      dialog = screen.getByRole('dialog');
      expect(within(dialog).getByText('Loss-making clients (2)')).toBeTruthy();
      expect(within(dialog).getByText('Not on the ring')).toBeTruthy();
      expect(within(dialog).getByText('Lumen Travel')).toBeTruthy();
      expect(within(dialog).getByText('Maple Studio')).toBeTruthy();
      expect(within(dialog).getByText('−₹80')).toBeTruthy();
    });

    it('opens a margin range as a table, so a range of one still names its client', () => {
      const ranges = {
        kind: 'donut' as const,
        format: 'count' as const,
        centreFormat: 'pct' as const,
        centreLabel: 'Firm margin',
        centre: 0.25,
        items: [
          { label: '40% – 50% · 1 client', value: 1, band: 'm40' as const, note: 'Acme Labs', members: ['Acme Labs'] },
          { label: 'Loss · 2 clients', value: 2, band: 'loss' as const, note: 'Maple Studio, Lumen Travel', members: ['Maple Studio', 'Lumen Travel'] },
        ],
      };
      render(<SectionChart chart={ranges} money={money} compact details={details} />);
      // The label already holds the count, so the row has no second line.
      expect(screen.queryByText('See the list')).toBeNull();
      expect(screen.queryByText('Acme Labs')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: /40% – 50%/ }));
      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByRole('table')).toBeTruthy();
      expect(within(dialog).getByText('Acme Labs')).toBeTruthy();
      expect(within(dialog).getByText('33.3% of the ring')).toBeTruthy();
      // One row needs no total.
      expect(within(dialog).queryByText('Total (1)')).toBeNull();
    });

    it('without details the legend is plain text, as in the report previews', () => {
      render(<SectionChart chart={chart} money={money} compact />);
      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.getByText('Gamma Works, Harbor Legal')).toBeTruthy();
      expect(screen.getByText('Lumen Travel')).toBeTruthy();
    });
  });
});
