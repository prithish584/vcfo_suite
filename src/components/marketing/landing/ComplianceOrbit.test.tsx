import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ComplianceOrbit } from './ComplianceOrbit';
import { ROWS } from './orbit-data';
import { GROUPS, countsByLaw, totals } from './orbit-model';

// jsdom has no element scrolling; opening a filing brings the dial to the middle of the screen.
Element.prototype.scrollIntoView = vi.fn() as unknown as typeof Element.prototype.scrollIntoView;

describe('orbit model', () => {
  it('puts every filing on exactly one point, and every point on one of the five rings', () => {
    expect(GROUPS.reduce((n, g) => n + g.items.length, 0)).toBe(ROWS.length);
    expect(GROUPS.length).toBeLessThan(ROWS.length);
    expect(Object.values(countsByLaw()).reduce((a, b) => a + b, 0)).toBe(ROWS.length);
  });

  it('counts the year as at the sample date', () => {
    const sum = totals();
    expect(sum.filings).toBe(ROWS.length);
    expect(sum.laws).toBe(5);
    // The sample year is drawn mid-year, with one filing already overdue.
    expect(sum.filed).toBeGreaterThan(0);
    expect(sum.filed).toBeLessThan(sum.filings);
    expect(sum.overdue).toBeGreaterThan(0);
  });
});

describe('ComplianceOrbit', () => {
  it('draws a point for every group and names each one with its filing and date', () => {
    const { container } = render(<ComplianceOrbit onDemo={vi.fn()} />);
    expect(container.querySelectorAll('.orb-hit')).toHaveLength(GROUPS.length);
    expect(screen.getByLabelText(/FC-GPR.*1 Oct 2026.*Overdue/)).toBeInTheDocument();
  });

  it('opens the clicked filing in the middle of the dial, and closes it again', () => {
    render(<ComplianceOrbit onDemo={vi.fn()} />);
    fireEvent.click(screen.getByLabelText(/INC-20A.*9 Dec 2026/));
    const card = screen.getByRole('dialog', { name: /INC-20A/ });
    // The card says what the filing is, who it is filed with and what a slip costs.
    expect(within(card).getByText('Form INC-20A')).toBeInTheDocument();
    expect(within(card).getByText('Ministry of Corporate Affairs')).toBeInTheDocument();
    // The row states its own penalty, so that is the one shown rather than the flow's general one.
    expect(within(card).getByText(/1,000\/day on directors/)).toBeInTheDocument();
    expect(within(card).getByText('Your turn')).toBeInTheDocument();

    fireEvent.click(within(card).getByRole('button', { name: 'Close this filing' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('walks the year with the arrow keys and opens a filing with Enter', () => {
    const { container } = render(<ComplianceOrbit onDemo={vi.fn()} />);
    const selected = () => container.querySelector('.orb-hit[tabindex="0"]')!;
    const first = selected().getAttribute('aria-label');
    fireEvent.keyDown(selected(), { key: 'ArrowRight' });
    expect(selected().getAttribute('aria-label')).not.toBe(first);
    fireEvent.keyDown(selected(), { key: 'Enter' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('steps to the next filing from inside the card', () => {
    render(<ComplianceOrbit onDemo={vi.fn()} />);
    fireEvent.click(screen.getByLabelText(/SH-1 share certificates/));
    const title = screen.getByRole('dialog').getAttribute('aria-label');
    fireEvent.click(screen.getByRole('button', { name: 'The filing after this one' }));
    expect(screen.getByRole('dialog').getAttribute('aria-label')).not.toBe(title);
  });

  it('mutes a body of law, and never lets the last ring be muted away', () => {
    const { container } = render(<ComplianceOrbit onDemo={vi.fn()} />);
    const all = container.querySelectorAll('.orb-hit').length;
    const chips = screen.getAllByRole('button', { pressed: true }).filter((b) => b.classList.contains('orb-chip'));
    expect(chips).toHaveLength(5);
    fireEvent.click(chips[0]);
    expect(container.querySelectorAll('.orb-hit').length).toBeLessThan(all);
    chips.forEach((c) => fireEvent.click(c));
    expect(container.querySelectorAll('.orb-hit').length).toBeGreaterThan(0);
  });

  it('sends the portal button to Book a demo', () => {
    const onDemo = vi.fn();
    render(<ComplianceOrbit onDemo={onDemo} />);
    fireEvent.click(screen.getByLabelText(/FC-GPR/));
    fireEvent.click(screen.getByRole('button', { name: 'See it in the portal' }));
    expect(onDemo).toHaveBeenCalled();
  });
});
