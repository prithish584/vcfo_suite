import { describe, expect, it } from 'vitest';
import type { ReportRow } from './filing-report';
import { attentionLine, buildFilingDashboard, dashStatus, daysWord, filedOnText, kpiTiles } from './filing-dashboard';

const TODAY = '2026-12-12';
const row = (o: Partial<ReportRow>): ReportRow => ({
  dueDate: '2026-12-20',
  client: 'Acme Advisory Pvt Ltd',
  area: 'GST',
  filing: 'GSTR-3B',
  period: 'Nov 2026',
  frequency: 'monthly',
  filedOn: null,
  reference: null,
  status: 'Not started',
  proofFiles: 0,
  ...o,
});

const rows: ReportRow[] = [
  // Monthly: October filed (one late), November open.
  row({ filing: 'GSTR-1', period: 'Oct 2026', dueDate: '2026-11-11', filedOn: '2026-11-10' }),
  row({ filing: 'GSTR-3B', period: 'Oct 2026', dueDate: '2026-11-20', filedOn: '2026-11-23' }),
  row({ filing: 'GSTR-1', period: 'Nov 2026', dueDate: '2026-12-11' }),
  row({ filing: 'PF ECR', area: 'Labour', period: 'Nov 2026', dueDate: '2026-12-15' }),
  row({ filing: 'GSTR-3B', period: 'Nov 2026', dueDate: '2026-12-20' }),
  row({ filing: 'GSTR-1', period: 'Dec 2026', dueDate: '2027-01-11' }),
  // Quarterly.
  row({ filing: 'TDS return 24Q', area: 'Income tax', frequency: 'quarterly', period: 'Jul–Sep 2026', dueDate: '2026-10-31', filedOn: '2026-10-30' }),
  row({ filing: 'Advance tax', area: 'Income tax', frequency: 'quarterly', period: 'Oct–Dec 2026', dueDate: '2026-12-15' }),
  // Annual.
  row({ filing: 'AOC-4', area: 'MCA', frequency: 'annual', period: 'FY 2025-26', dueDate: '2026-10-29', filedOn: '2026-10-27' }),
  row({ filing: 'MGT-7', area: 'MCA', frequency: 'annual', period: 'FY 2025-26', dueDate: '2026-11-28' }),
  row({ filing: 'GSTR-9', frequency: 'annual', period: 'FY 2025-26', dueDate: '2027-03-31' }),
];

describe('dashStatus and daysWord', () => {
  it('follows the app: filed, overdue, due soon within 15 days, upcoming after', () => {
    expect(dashStatus({ dueDate: '2026-12-01', filedOn: '2026-12-02' }, TODAY)).toBe('filed');
    expect(dashStatus({ dueDate: '2026-12-11', filedOn: null }, TODAY)).toBe('overdue');
    expect(dashStatus({ dueDate: '2026-12-27', filedOn: null }, TODAY)).toBe('due-soon');
    expect(dashStatus({ dueDate: '2026-12-28', filedOn: null }, TODAY)).toBe('upcoming');
  });

  it('says days early, on the due date, late, or to go', () => {
    expect(daysWord({ dueDate: '2026-11-11', filedOn: '2026-11-10' }, TODAY)).toEqual({ text: '1 day early', tone: 'positive' });
    expect(daysWord({ dueDate: '2026-11-11', filedOn: '2026-11-11' }, TODAY)).toEqual({ text: 'On due date', tone: 'positive' });
    expect(daysWord({ dueDate: '2026-11-20', filedOn: '2026-11-23' }, TODAY)).toEqual({ text: '3 days late', tone: 'danger' });
    expect(daysWord({ dueDate: '2026-12-11', filedOn: null }, TODAY)).toEqual({ text: '1 day late', tone: 'danger' });
    expect(daysWord({ dueDate: '2026-12-15', filedOn: null }, TODAY)).toEqual({ text: 'in 3 days', tone: 'muted' });
  });
});

describe('buildFilingDashboard', () => {
  const dash = buildFilingDashboard(rows, 'FY 2026-27', TODAY);

  it('counts the five KPI tiles over the whole FY', () => {
    expect(dash.kpis).toMatchObject({ dueThisMonth: 4, filed: 4, total: 11, dueIn7: 2, overdue: 2, dueSoFar: 6, onTime: 3, onTimePct: 50 });
    const tiles = kpiTiles(dash.kpis);
    expect(tiles.map((t) => t.label)).toEqual(['Due this month', 'Filed', 'Due in 7 days', 'Overdue', 'On time']);
    expect(tiles[1]!.sub).toBe('36% of 11 this FY');
    expect(tiles[2]!.sub).toBe('By 19 Dec 2026');
    expect(tiles[3]).toMatchObject({ value: '2', tone: 'danger' });
    expect(tiles[4]).toMatchObject({ value: '50%', sub: '3 of 6 filings due' });
  });

  it('puts each filing in its Monthly, Quarterly or Annual panel', () => {
    expect(dash.sections.monthly.total).toBe(6);
    expect(dash.sections.quarterly.total).toBe(2);
    expect(dash.sections.yearly.total).toBe(3);
    expect(dash.sections.monthly.counts).toEqual({ filed: 2, 'due-soon': 2, overdue: 1, upcoming: 1 });
  });

  it('shows the latest period with a filing due by the end of this month', () => {
    const m = dash.sections.monthly;
    expect(m.latestLabel).toBe('Latest period · Nov 2026');
    expect(m.latest.map((l) => l.filing)).toEqual(['GSTR-1', 'PF ECR', 'GSTR-3B']);
    expect(m.latestFiled).toBe(0);
    expect(m.latestOpen).toBe(3);
    expect(filedOnText(m.latest[0]!)).toEqual({ text: 'Not filed', tone: 'danger' });
    expect(dash.sections.quarterly.latestLabel).toBe('Latest period · Q3 · Oct–Dec 2026');
    expect(dash.sections.yearly.latest.map((l) => l.filing)).toEqual(['AOC-4', 'MGT-7']);
  });

  it('lists the periods up to the latest one, and counts the later ones', () => {
    const m = dash.sections.monthly;
    expect(m.groups.map((g) => g.label)).toEqual(['Oct 2026', 'Nov 2026']);
    expect(m.laterRows).toBe(1);
    expect(m.groups[0]!.rows[1]!.days.text).toBe('3 days late');
  });

  it('fills Needs attention: overdue, due in 7 days, filed late', () => {
    expect(dash.attention.overdue.map((a) => a.filing)).toEqual(['MGT-7', 'GSTR-1']);
    expect(dash.attention.dueIn7.map((a) => a.filing)).toEqual(['PF ECR', 'Advance tax']);
    expect(dash.attention.filedLate.map((a) => a.filing)).toEqual(['GSTR-3B']);
    expect(attentionLine(dash.attention.overdue[1]!, 'overdue', dash.oneClient)).toBe('GSTR-1 · Nov 2026 · due 11 Dec · 1 day late');
  });

  it('makes one line per filing with "n of m filed" when there are many clients', () => {
    const many = buildFilingDashboard(
      [...rows, row({ client: 'Birch LLP', filing: 'GSTR-1', period: 'Nov 2026', dueDate: '2026-12-11', filedOn: '2026-12-10' })],
      'FY 2026-27',
      TODAY,
    );
    const line = many.sections.monthly.latest.find((l) => l.filing === 'GSTR-1')!;
    expect(line).toMatchObject({ count: 2, filedCount: 1, status: 'overdue' });
    expect(filedOnText(line)).toEqual({ text: '1 of 2 filed', tone: 'danger' });
    expect(many.clientLine).toBe('2 clients');
  });

  it('draws empty panels when there are no filings', () => {
    const none = buildFilingDashboard([], 'FY 2026-27', TODAY);
    expect(none.sections.monthly.latest).toEqual([]);
    expect(none.kpis.onTimePct).toBeNull();
    expect(kpiTiles(none.kpis)[4]!.value).toBe('–');
  });
});

describe('From / To ranges', () => {
  /** The option key of a calendar month (month 1 to 12). */
  const mk = (year: number, month: number) => String(year * 12 + month - 1);

  it('shows the year up to the latest period when no range is asked', () => {
    const m = buildFilingDashboard(rows, 'FY 2026-27', TODAY).sections.monthly;
    expect(m.ranged).toBe(false);
    expect(m.range).toEqual({ from: mk(2026, 4), to: mk(2026, 11) });
    expect(m.rangeLabel).toBe('Apr–Nov 2026');
    expect(m.scopeLabel).toBe('FY 2026-27');
    expect(m.options.map((o) => o.cell)).toEqual(['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar']);
    expect(m.options.filter((o) => !o.due).map((o) => o.label)).toEqual(['Dec 2026', 'Jan 2027', 'Feb 2027', 'Mar 2027']);
    expect(m.laterRows).toBe(1);
  });

  it('narrows a panel to the months asked, in order, and leaves the KPI tiles alone', () => {
    const all = buildFilingDashboard(rows, 'FY 2026-27', TODAY);
    const dash = buildFilingDashboard(rows, 'FY 2026-27', TODAY, { ranges: { monthly: { from: mk(2026, 10), to: mk(2026, 10) } } });
    const m = dash.sections.monthly;
    expect(m.ranged).toBe(true);
    expect(m.total).toBe(2);
    expect(m.groups.map((g) => g.label)).toEqual(['Oct 2026']);
    expect(m.rangeLabel).toBe('Oct 2026');
    expect(m.scopeLabel).toBe('Oct 2026');
    expect(dash.kpis).toEqual(all.kpis);
    const swapped = buildFilingDashboard(rows, 'FY 2026-27', TODAY, { ranges: { monthly: { from: mk(2026, 11), to: mk(2026, 10) } } });
    expect(swapped.sections.monthly.range).toEqual({ from: mk(2026, 10), to: mk(2026, 11) });
  });

  it('ignores a range that names a period with nothing due yet', () => {
    const m = buildFilingDashboard(rows, 'FY 2026-27', TODAY, { ranges: { monthly: { from: mk(2026, 10), to: mk(2026, 12) } } }).sections.monthly;
    expect(m.ranged).toBe(false);
    expect(m.total).toBe(6);
  });

  it('offers quarters Q1 to Q4 and names a range of quarters with its months', () => {
    const q = buildFilingDashboard(rows, 'FY 2026-27', TODAY, { ranges: { quarterly: { from: mk(2026, 9), to: mk(2026, 12) } } }).sections.quarterly;
    expect(q.options.map((o) => `${o.cell} ${o.sub}`)).toEqual(['Q1 Apr–Jun', 'Q2 Jul–Sep', 'Q3 Oct–Dec', 'Q4 Not due']);
    expect(q.rangeLabel).toBe('Q2–Q3 · Jul–Dec 2026');
    expect(q.total).toBe(2);
    expect(q.groups.map((g) => g.label)).toEqual(['Q2 · Jul–Sep 2026', 'Q3 · Oct–Dec 2026']);
  });

  it('spans financial years for Annual, with one group per year that has filings', () => {
    const older = [
      { fyStart: 2024, rows: [row({ filing: 'AOC-4', area: 'MCA', frequency: 'annual', period: 'FY 2023-24', dueDate: '2024-10-29', filedOn: '2024-10-25' })] },
      { fyStart: 2025, rows: [row({ filing: 'GSTR-1', period: 'Mar 2026', dueDate: '2026-04-11', filedOn: '2026-04-10' })] },
    ];
    const plain = buildFilingDashboard(rows, 'FY 2026-27', TODAY, { otherYears: older }).sections.yearly;
    expect(plain.options.map((o) => o.label)).toEqual(['FY 2023-24', 'FY 2024-25', 'FY 2025-26', 'FY 2026-27']);
    expect(plain.ranged).toBe(false);
    expect(plain.total).toBe(3);
    expect(plain.rangeLabel).toBe('FY 2026-27');
    const y = buildFilingDashboard(rows, 'FY 2026-27', TODAY, { ranges: { yearly: { from: '2024', to: '2026' } }, otherYears: older }).sections.yearly;
    expect(y.rangeLabel).toBe('FY 2024-25 to FY 2026-27');
    expect(y.total).toBe(4);
    expect(y.groups.map((g) => g.label)).toEqual(['FY 2024-25', 'FY 2026-27']);
    expect(y.options.find((o) => o.key === '2024')?.short).toBe('FY 24-25');
  });
});
