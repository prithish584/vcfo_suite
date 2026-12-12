// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { ReportRow } from './filing-report';
import {
  buildCadenceReport,
  cadenceOf,
  daysText,
  fyStartFromLabel,
  monthCellText,
  monthlyGrid,
  needsAttention,
  nextDue,
  onTimeShare,
  countOutcomes,
  periodEndMonth,
  periodMonth,
  quarterCellText,
  quarterlyGrid,
  reportFyStart,
} from './cadence';

const TODAY = '2026-12-11';
const row = (o: Partial<ReportRow>): ReportRow => ({
  dueDate: '2026-11-20', client: 'Aravalli Foods Pvt Ltd', area: 'GST', filing: 'GSTR-3B', period: 'Oct 2026', frequency: 'monthly',
  filedOn: null, reference: null, status: 'Not started', proofFiles: 0, ...o,
});
/** A month count as the module keeps it: year × 12 + month index. */
const mo = (y: number, m1: number) => y * 12 + m1 - 1;

describe('cadenceOf', () => {
  it('follows the Filings page tabs: half-yearly with quarterly, one-time and annual with yearly', () => {
    expect(cadenceOf('Monthly')).toBe('monthly');
    expect(cadenceOf('quarterly')).toBe('quarterly');
    expect(cadenceOf('Half-yearly')).toBe('quarterly');
    expect(cadenceOf('half_yearly')).toBe('quarterly');
    expect(cadenceOf('annual')).toBe('yearly');
    expect(cadenceOf('One-time')).toBe('yearly');
    expect(cadenceOf('')).toBe('yearly');
  });
});

describe('periodMonth and periodEndMonth', () => {
  it('read the month from the period label', () => {
    expect(periodMonth(row({ period: 'Oct 2026' }))).toBe(mo(2026, 10));
    expect(periodMonth(row({ period: 'March 2027' }))).toBe(mo(2027, 3));
    expect(periodEndMonth(row({ period: 'Jul–Sep 2026' }))).toBe(mo(2026, 9));
  });
  it('carry a range across a year end to the right year', () => {
    expect(periodEndMonth(row({ period: 'Oct 2026–Mar 2027' }))).toBe(mo(2027, 3));
    expect(periodMonth(row({ period: 'Nov–Jan 2027' }))).toBe(mo(2026, 11));
  });
  it('fall back to the due date when the label names no month', () => {
    expect(periodMonth(row({ period: null, dueDate: '2026-11-20' }))).toBe(mo(2026, 10));
    expect(periodMonth(row({ period: 'FY 2026-27', dueDate: '2027-04-30' }))).toBe(mo(2027, 3));
    // TDS for Jan–Mar is due on 31 May: the quarter that ended before it is March.
    expect(periodEndMonth(row({ period: null, dueDate: '2027-05-31' }))).toBe(mo(2027, 3));
    expect(periodEndMonth(row({ period: null, dueDate: '2026-07-31' }))).toBe(mo(2026, 6));
    expect(periodEndMonth(row({ period: null, dueDate: '2027-01-31' }))).toBe(mo(2026, 12));
  });
});

describe('the financial year', () => {
  it('reads FY labels in their usual forms', () => {
    expect(fyStartFromLabel('FY 2026-27')).toBe(2026);
    expect(fyStartFromLabel('FY 26-27')).toBe(2026);
    expect(fyStartFromLabel('2025–26')).toBe(2025);
    expect(fyStartFromLabel('All periods')).toBeNull();
  });
  it('takes the FY most rows are due in when no label is given', () => {
    const rows = [row({ dueDate: '2026-05-20' }), row({ dueDate: '2026-11-20' }), row({ dueDate: '2026-03-20' })];
    expect(reportFyStart(rows, undefined, TODAY)).toBe(2026);
    expect(reportFyStart([], undefined, '2027-02-01')).toBe(2026);
  });
});

describe('monthlyGrid', () => {
  const rows = [
    row({ period: 'Apr 2026', dueDate: '2026-05-20', filedOn: '2026-05-19' }),
    row({ period: 'May 2026', dueDate: '2026-06-20', filedOn: '2026-06-23' }),
    row({ period: 'Oct 2026', dueDate: '2026-11-20' }),
    row({ period: 'Dec 2026', dueDate: '2027-01-20' }),
    row({ period: 'Mar 2026', dueDate: '2026-04-20', filedOn: '2026-04-18' }),
    row({ client: 'Bluepeak Logistics LLP', period: 'Apr 2026', dueDate: '2026-05-20', filedOn: '2026-05-20' }),
  ];
  const grid = monthlyGrid(rows, 2026, TODAY);

  it('puts one row per client and filing, sorted by client', () => {
    expect(grid.rows.map((r) => r.client)).toEqual(['Aravalli Foods Pvt Ltd', 'Bluepeak Logistics LLP']);
  });
  it('places each filing in the month it reports on, April first', () => {
    const cells = grid.rows[0]!.cells;
    expect(cells).toHaveLength(12);
    expect(cells.map((c) => c.outcome)).toEqual(['on-time', 'late', 'none', 'none', 'none', 'none', 'overdue', 'none', 'pending', 'none', 'none', 'none']);
    expect(cells[1]!.daysLate).toBe(3);
    expect(cells[6]!.daysLate).toBe(21);
  });
  it('leaves a filing for a period outside the FY out of the grid and returns it', () => {
    expect(grid.outside.map((r) => r.period)).toEqual(['Mar 2026']);
  });
  it('counts each row', () => {
    expect(grid.rows[0]!.counts).toMatchObject({ total: 4, 'on-time': 1, late: 1, overdue: 1, pending: 1 });
  });
});

describe('quarterlyGrid', () => {
  it('puts a quarter in its column and a half year in the quarter it ends', () => {
    const grid = quarterlyGrid(
      [
        row({ filing: '24Q', frequency: 'quarterly', period: 'Jul–Sep 2026', dueDate: '2026-10-31', filedOn: '2026-10-30' }),
        row({ filing: '24Q', frequency: 'quarterly', period: null, dueDate: '2027-05-31' }),
        row({ filing: 'MSME-1', frequency: 'half-yearly', period: 'Apr–Sep 2026', dueDate: '2026-10-31', filedOn: '2026-11-07' }),
        row({ filing: 'MSME-1', frequency: 'half-yearly', period: 'Oct 2026–Mar 2027', dueDate: '2027-04-30' }),
      ],
      2026,
      TODAY,
    );
    const [tds, msme] = grid.rows.slice().sort((a, b) => a.filing.localeCompare(b.filing));
    expect(tds!.cells.map((c) => c.outcome)).toEqual(['none', 'on-time', 'none', 'pending']);
    expect(msme!.cells.map((c) => c.half ?? null)).toEqual([null, 'H1', null, 'H2']);
    expect(quarterCellText(msme!.cells[1]!)).toBe('H1 · Filed 07 Nov · 7d late');
    expect(quarterCellText(tds!.cells[3]!)).toBe('Due 31 May');
    expect(quarterCellText(tds!.cells[0]!)).toBe('');
  });
});

describe('needsAttention', () => {
  it('lists overdue filings most late first, then filings due within 14 days soonest first', () => {
    const rows = [
      row({ filing: 'A', dueDate: '2026-11-20' }),
      row({ filing: 'B', dueDate: '2026-10-20' }),
      row({ filing: 'C', dueDate: '2026-12-20' }),
      row({ filing: 'D', dueDate: '2026-12-11' }),
      row({ filing: 'E', dueDate: '2026-12-31' }),
      row({ filing: 'F', dueDate: '2026-10-01', filedOn: '2026-10-09' }),
    ];
    expect(needsAttention(rows, TODAY).map((a) => [a.row.filing, a.kind, a.days])).toEqual([
      ['B', 'overdue', 52],
      ['A', 'overdue', 21],
      ['D', 'soon', 0],
      ['C', 'soon', 9],
    ]);
  });
});

describe('counts and words', () => {
  it('works out on time % from filings already due only', () => {
    const c = countOutcomes([row({ filedOn: '2026-11-19' }), row({ filedOn: '2026-11-25' }), row({}), row({ dueDate: '2027-01-20' })], TODAY);
    expect(c).toMatchObject({ total: 4, 'on-time': 1, late: 1, overdue: 1, pending: 1 });
    expect(onTimeShare(c)).toBeCloseTo(1 / 3);
    expect(onTimeShare(countOutcomes([row({ dueDate: '2027-01-20' })], TODAY))).toBeNull();
  });
  it('words days late and days left', () => {
    expect(daysText(row({ dueDate: '2026-11-20' }), TODAY)).toBe('21 days late');
    expect(daysText(row({ dueDate: '2026-11-20', filedOn: '2026-11-21' }), TODAY)).toBe('1 day late');
    expect(daysText(row({ dueDate: '2026-12-31' }), TODAY)).toBe('in 20 days');
    expect(daysText(row({ dueDate: TODAY }), TODAY)).toBe('Today');
    expect(daysText(row({ filedOn: '2026-11-01' }), TODAY)).toBe('');
  });
  it('words a monthly cell for the Excel', () => {
    const grid = monthlyGrid([row({ period: 'Oct 2026' })], 2026, TODAY);
    expect(grid.rows[0]!.cells.map(monthCellText).slice(5, 8)).toEqual(['', 'Overdue 21d', '']);
  });
  it('finds the next due date and the filing most clients owe on it', () => {
    const rows = [
      row({ dueDate: '2026-12-20', filing: 'GSTR-3B' }),
      row({ dueDate: '2026-12-20', filing: 'GSTR-3B', client: 'B' }),
      row({ dueDate: '2026-12-20', filing: 'PF', client: 'C' }),
      row({ dueDate: '2026-12-15', filing: 'PF', filedOn: '2026-12-10' }),
    ];
    expect(nextDue(rows, TODAY)).toEqual({ date: '2026-12-20', filing: 'GSTR-3B', clients: 2 });
    expect(nextDue([], TODAY)).toBeNull();
  });
});

describe('buildCadenceReport', () => {
  it('splits the rows by frequency and marks this month and quarter', () => {
    const m = buildCadenceReport(
      [row({}), row({ frequency: 'quarterly', period: 'Jul–Sep 2026', dueDate: '2026-10-31' }), row({ frequency: 'annual', period: 'FY 2025-26', dueDate: '2026-10-29' })],
      undefined,
      TODAY,
    );
    expect(m.fyLabel).toBe('FY 2026-27');
    expect(m.oneClient).toBe(true);
    expect([m.rows.monthly.length, m.rows.quarterly.length, m.rows.yearly.length]).toEqual([1, 1, 1]);
    expect(m.nowMonth).toBe(8);
    expect(m.nowQuarter).toBe(2);
    expect(m.attention).toHaveLength(3);
  });
});
