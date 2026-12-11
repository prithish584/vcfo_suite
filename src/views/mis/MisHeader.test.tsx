import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MisHeader, periodRange, shortRange, ytdStrip } from './MisHeader';

/** The top of the MIS page: logos, title, client, period and YTD, with the page's controls inside. */

describe('MisHeader', () => {
  it('shows both logos, the title, the client, the period and YTD, and holds the controls', () => {
    render(
      <MisHeader orgName="Demo Northwind Advisory" month="2026-11" ytd={{ from: '2026-04', to: '2026-11', months: ['2026-11'], missing: ['2026-04'] } as never}>
        <button type="button">Export</button>
      </MisHeader>,
    );
    // The top bar names the page: the title stays for screen readers only.
    expect(screen.getByRole('heading', { level: 1, name: 'Monthly MIS Dashboard' })).toHaveClass('sr-only');
    expect(screen.getByText('Demo Northwind Advisory')).toBeTruthy();
    expect(screen.getAllByAltText('VCFO Suite').length).toBeGreaterThan(0);
    expect(screen.getByText('November 2026')).toBeTruthy();
    expect(screen.getByText('1–30 Nov 2026 · ₹ exact')).toBeTruthy();
    // The old three long lines are gone, the "YTD excludes …" sentence with them.
    expect(screen.queryByText(/YTD excludes/)).toBeNull();
    expect(screen.queryByText(/Period 1-Nov-2026/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Export' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: /USD/ })).toBeNull();
  });

  it('shows the year so far as month pills, green where the figures are in and grey where not', () => {
    render(<MisHeader orgName="Demo" month="2026-10" ytd={{ from: '2026-04', to: '2026-10', months: ['2026-10'], missing: ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'] } as never} />);
    expect(screen.getByText('YTD FY 2026-27 · 1 of 7 months in')).toBeTruthy();
    const pills = within(screen.getByRole('list', { name: 'YTD FY 2026-27' })).getAllByRole('listitem');
    expect(pills.map((p) => p.textContent)).toEqual(['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct']);
    expect(pills[5].getAttribute('title')).toBe('Sep-26: no figures uploaded');
    expect(pills[5].className).toContain('bg-surface-sunken');
    expect(pills[6].getAttribute('title')).toBe('Oct-26: figures in');
    expect(pills[6].className).toContain('bg-positive');
  });

  it('works out the strip across the year end, and leaves it out without a YTD', () => {
    expect(ytdStrip('2027-02', { from: '2026-04', missing: ['2026-12'] } as never).months.map((m) => `${m.short}${m.in ? '+' : '-'}`)).toEqual(['Apr+', 'May+', 'Jun+', 'Jul+', 'Aug+', 'Sep+', 'Oct+', 'Nov+', 'Dec-', 'Jan+', 'Feb+']);
    expect(shortRange('2027-02')).toBe('1–28 Feb 2027');
    render(<MisHeader orgName="Demo" month="2026-10" />);
    expect(screen.queryByText(/months in/)).toBeNull();
  });

  it('writes a period from the first day of the first month to the last day of the last', () => {
    expect(periodRange('2027-02')).toBe('1-Feb-2027 to 28-Feb-2027');
    expect(periodRange('2026-04', '2027-03')).toBe('1-Apr-2026 to 31-Mar-2027');
  });
});
