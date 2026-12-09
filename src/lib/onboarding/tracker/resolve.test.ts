import { describe, expect, it } from 'vitest';

import { parsePeriodKey } from '@/lib/compliance/period-key';
import { parseTrackerWorkbook } from './parse';
import { fyStartIn, periodShapeFor, quarterIn, resolveTrackerRows, shapeOfObligation, trackFromMonth } from './resolve';
import { buildTrackerWorkbook, d, type SheetSpec } from './test-workbook';
import type { ResolvedTrackerRow, TrackerRow, TrackerSheet } from './types';

const TODAY = '2026-12-09';
let rowNumber = 4;

/** A parsed row, as parse.ts gives it. */
function row(sheet: string, period: string, act: string, form: string, dueOn: string | null, filedOn: string | null, extra: Partial<TrackerRow> = {}): TrackerRow {
  rowNumber += 1;
  return {
    sheet,
    sheetIndex: Number(period.slice(5, 7)),
    period,
    rowNumber,
    act,
    form,
    section: null,
    dueRaw: dueOn ?? '',
    dueOn,
    dueError: null,
    filedRaw: filedOn ?? '',
    filedOn,
    filedError: null,
    remarks: '',
    hidden: false,
    ...extra,
  };
}

const sheetsOf = (rows: TrackerRow[]): TrackerSheet[] =>
  [...new Map(rows.map((r) => [r.sheet, r])).values()].map((r) => ({
    name: r.sheet,
    index: r.sheetIndex,
    status: 'read',
    period: r.period,
    titlePeriod: null,
    headerRow: 4,
    dateOrder: 'dmy',
    rowCount: rows.filter((x) => x.sheet === r.sheet).length,
  }));

function resolve(rows: TrackerRow[], options: Partial<Parameters<typeof resolveTrackerRows>[1]> = {}) {
  return resolveTrackerRows({ rows, sheets: sheetsOf(rows) }, { trackFrom: '2026-04', today: TODAY, ...options });
}

const pick = (r: ResolvedTrackerRow) => [r.outcome, r.periodKey, r.filedOn];

describe('periods', () => {
  it('reads quarters and financial years from the text', () => {
    expect(quarterIn('TDS Filing - Form 24Q_Q4')).toBe(4);
    expect(quarterIn('Direct Tax - TDS Return Filing - Q2 Form 24Q')).toBe(2);
    expect(quarterIn('Form 24Q')).toBeNull();
    expect(quarterIn('Quarter 3 return')).toBe(3);
    expect(fyStartIn('ROC - Filing for FY 2024-25')).toBe(2024);
    expect(fyStartIn('F.Y. 2025-2026')).toBe(2025);
    expect(fyStartIn('FY 2025-27')).toBeNull();
    expect(trackFromMonth('2026-04-01')).toBe('2026-04');
    expect(() => trackFromMonth('April 2026')).toThrow();
  });

  it('takes the period shape from the catalogue, then from the planned list', () => {
    expect(periodShapeFor('gst-gstr-3b')).toBe('month');
    expect(periodShapeFor('it-itr')).toBe('fy-end');
    expect(periodShapeFor('mca-dpt-3')).toBe('due-fy');
    expect(periodShapeFor('it-advance-tax-q2')).toBe('due-fy');
    expect(periodShapeFor('it-tds-24q')).toBe('quarter');
    expect(periodShapeFor('mca-pas-6')).toBe('half');
    expect(periodShapeFor('no-such-obligation')).toBeNull();
    expect(shapeOfObligation({ frequency: 'quarterly', triggerType: 'tds_liability', dueRule: { kind: 'quarterly-calendar', quarters: [] } })).toBe('quarter');
  });
});

describe('resolveTrackerRows', () => {
  it('keys monthly rows by the sheet month and applies the track-from floor', () => {
    const { rows } = resolve([
      row("Mar'26", '2026-03', 'GST', 'GSTR 3B', '2026-04-20', '2026-04-20'),
      row("Mar'26", '2026-03', 'MSME - Half Yearly Filing', 'Form 1', '2026-04-30', '2026-04-30'),
      row("Mar'26", '2026-03', 'Direct Tax', 'TDS Filing - Form 24Q_Q4', '2026-05-31', null),
      row("Apr'26", '2026-04', 'GST', 'GSTR 3B', '2026-05-20', null),
      row("Jun'26", '2026-06', 'GST', 'GSTR 3B', '2026-07-20', '2026-07-19'),
    ]);
    expect(rows.map(pick)).toEqual([
      ['before_start', 'gst-gstr-3b|m|2026-03', '2026-04-20'],
      // MSME-1 for October to March is due 30 April, before 1 May, so it stays out.
      ['before_start', 'mca-msme-1-oct|fy|2026-27', '2026-04-30'],
      // The Q4 return is due 31 May, on or after 1 May, so it is in even from the March sheet.
      ['matched', 'it-tds-24q|p|2026-03-31', null],
      ['matched', 'gst-gstr-3b|m|2026-04', null],
      ['matched', 'gst-gstr-3b|m|2026-06', '2026-07-19'],
    ]);
    expect(rows[0]!.message).toBe('Before tracking starts (April 2026).');
    expect(rows[3]!.message).toMatch(/No filed date in the tracker/);
  });

  it('keeps one row for a filing carried over several sheets, the one with the filed date', () => {
    const { rows, summary } = resolve([
      row("May'26", '2026-05', 'Direct Tax', 'TDS Filing - Form 24Q_Q1', '2026-07-31', null),
      row("Jun'26", '2026-06', 'Direct Tax', 'TDS Filing - Form 24Q_Q1', '2026-07-31', '2026-07-06'),
      row("Jul'26", '2026-07', 'Direct Tax', 'TDS Filing - Form 24Q_Q1', '2026-07-31', null, { hidden: true }),
      row("Aug'26", '2026-08', 'Direct Tax', 'TDS Filing - Form 24Q_Q1', '2026-07-31', '2026-07-06'),
    ]);
    expect(rows.map((r) => r.outcome)).toEqual(['duplicate', 'matched', 'duplicate', 'duplicate']);
    expect(new Set(rows.map((r) => r.periodKey))).toEqual(new Set(['it-tds-24q|p|2026-06-30']));
    expect(rows[0]!.keptRow).toEqual({ sheet: "Jun'26", rowNumber: rows[1]!.rowNumber });
    expect(rows[0]!.message).toMatch(/which carries the filed date/);
    expect(summary.totals.withFiledDate).toBe(1);
  });

  it('keeps the first appearance when no row has a date, and calls two different dates a conflict', () => {
    const open = resolve([
      row("May'26", '2026-05', 'Direct Tax', 'TDS Filing - Form 26Q_Q1', '2026-07-31', null),
      row("Jun'26", '2026-06', 'Direct Tax', 'TDS Filing - Form 26Q_Q1', '2026-07-31', null),
    ]);
    expect(open.rows.map((r) => r.outcome)).toEqual(['matched', 'duplicate']);

    const conflict = resolve([
      row("Jun'26", '2026-06', 'Direct Tax', 'TDS Filing - Form 26Q_Q1', '2026-07-31', '2026-07-06'),
      row("Jul'26", '2026-07', 'Direct Tax', 'TDS Filing - Form 26Q_Q1', '2026-07-31', '2026-07-08'),
      row("Aug'26", '2026-08', 'Direct Tax', 'TDS Filing - Form 26Q_Q1', '2026-07-31', null),
    ]);
    expect(conflict.rows.map((r) => r.outcome)).toEqual(['conflict', 'conflict', 'duplicate']);
    expect(conflict.rows[0]!.message).toMatch(/6 Jul 2026 .*8 Jul 2026/);
  });

  it('collapses the labour registers block of a sheet into one row', () => {
    const block = (sheet: string, period: string, dates: (string | null)[]) =>
      dates.map((filed, i) => row(sheet, period, i % 2 ? 'Shops and Establishments' : 'The Minimum Wages Act', `Register ${i}`, null, filed, { section: 'Labour Registers' }));
    const { rows } = resolve([...block("Jul'26", '2026-07', ['2026-08-25', '2026-08-27', '2026-08-26']), ...block("Aug'26", '2026-08', ['2026-09-24', null])]);
    expect(rows.map(pick)).toEqual([
      ['matched', 'labour-registers|m|2026-07', '2026-08-27'],
      ['duplicate', 'labour-registers|m|2026-07', '2026-08-27'],
      ['duplicate', 'labour-registers|m|2026-07', '2026-08-26'],
      ['matched', 'labour-registers|m|2026-08', null],
      ['duplicate', 'labour-registers|m|2026-08', null],
    ]);
    expect(rows[0]!.message).toMatch(/3 rows of the block .* latest, 27 Aug 2026/);
    expect(rows[3]!.message).toMatch(/1 of them have no filed date, so the block stays open\.$/);
  });

  it('narrows advance tax and MSME-1 to one obligation by the period', () => {
    const { rows } = resolve([
      row("Aug'26", '2026-08', 'Advance tax', 'ITNS 280', '2026-09-15', '2026-09-14'),
      row("Nov'26", '2026-11', 'Advance tax', 'ITNS 280', '2026-12-15', null),
      row("Sep'26", '2026-09', 'MSME-Half Yearly Return', '', '2026-10-31', '2026-10-16'),
    ]);
    expect(rows.map((r) => r.periodKey)).toEqual(['it-advance-tax-q2|fy|2026-27', 'it-advance-tax-q3|fy|2026-27', 'mca-msme-1-apr|fy|2026-27']);
    expect(rows.map((r) => r.obligationId)).toEqual(['it-advance-tax-q2', 'it-advance-tax-q3', 'mca-msme-1-apr']);
  });

  it('works out quarters and years the row does not name', () => {
    const { rows } = resolve([
      row("Jul'26", '2026-07', 'Issuance of TDS certificates', 'Form-131', '2026-08-15', '2026-08-13'),
      row("Sep'26", '2026-09', 'Direct Tax', 'TDS Return-Form 140', '2026-10-31', '2026-10-23'),
      row("Oct'26", '2026-10', 'Income Tax Return', 'ITR -6', '2026-11-30', '2026-10-13'),
      row("Dec'26", '2026-12', 'ROC - Filing for FY 2025-26', 'AOC-4', 'not a date', null, { dueOn: null, dueError: '"not a date" is not a date.' }),
      row("Jun'26", '2026-06', 'IEC', '', '2026-06-30', '2026-06-11'),
      row("Jun'26", '2026-06', 'Payroll', '', '2026-06-30', '2026-06-25'),
    ]);
    expect(rows.map((r) => r.periodKey)).toEqual([
      'it-tds-cert-16a|p|2026-06-30',
      'it-tds-26q|p|2026-09-30',
      'it-itr|p|2026-03-31',
      'mca-aoc-4|p|2026-03-31',
      'dgft-iec-update|fy|2026-27',
      'ACT-006|m|2026-06',
    ]);
    expect(rows[3]!.message).toMatch(/due date "not a date" is not a real date/);
    expect(rows[5]).toMatchObject({ activityKey: 'ACT-006', obligationId: null, outcome: 'matched' });
    for (const r of rows) expect(parsePeriodKey(r.periodKey!)).not.toBeNull();
  });

  it('refuses filed dates that cannot be right', () => {
    const { rows } = resolve([
      row("Jul'26", '2026-07', 'GST', 'GSTR 1', '2026-08-11', null, { filedRaw: '31-06-2026', filedError: '"31-06-2026" is not a real date: June 2026 has 30 days.' }),
      row("Nov'26", '2026-11', 'GST', 'GSTR 1', '2026-12-11', '2026-12-10'),
      row("Aug'26", '2026-08', 'GST', 'GSTR 3B', '2026-09-20', '2025-09-18'),
    ]);
    expect(rows.map((r) => r.outcome)).toEqual(['invalid_date', 'invalid_date', 'invalid_date']);
    expect(rows[0]!.message).toMatch(/June 2026 has 30 days/);
    expect(rows[1]!.message).toMatch(/10 Dec 2026 is in the future/);
    expect(rows[2]!.message).toMatch(/before the period began \(1 Aug 2026\)/);
  });

  it('reports unmapped and ignored rows, and lets firm aliases answer them', () => {
    const rows = [
      row("Oct'26", '2026-10', 'TP Filing - Safe Harbour Application', 'Form 3CEFA', '2026-11-30', '2026-11-24'),
      row("Nov'26", '2026-11', 'TP Filing - Safe Harbour Application', 'Form 3CEFA', '2026-11-30', '2026-11-24'),
      row("Jul'26", '2026-07', 'Employee Termination', '', null, '2026-08-19'),
      row("Mar'26", '2026-03', 'Holiday List', '', null, null),
    ];
    const before = resolve(rows);
    expect(before.rows.map((r) => r.outcome)).toEqual(['unmapped', 'unmapped', 'ignored', 'before_start']);
    expect(before.summary.unmapped).toEqual([
      { actKey: 'tpfilingsafeharbourapplication', formKey: 'form3cefa', act: 'TP Filing - Safe Harbour Application', form: 'Form 3CEFA', rows: 2 },
    ]);
    const after = resolve(rows, { firmAliases: [{ actKey: 'tpfilingsafeharbourapplication', formKey: 'form3cefa', target: 'obligation', obligationId: 'it-tp-3ceb' }] });
    expect(after.rows.slice(0, 2).map(pick)).toEqual([
      ['matched', 'it-tp-3ceb|p|2026-03-31', '2026-11-24'],
      ['duplicate', 'it-tp-3ceb|p|2026-03-31', '2026-11-24'],
    ]);
    expect(after.rows[0]!.aliasSource).toBe('firm');
    expect(after.summary.unmapped).toEqual([]);

    const unknown = resolve(rows.slice(0, 1), { firmAliases: [{ actKey: '*', formKey: 'form3cefa', target: 'obligation', obligationId: 'it-made-up' }] });
    expect(unknown.rows[0]!.outcome).toBe('error');
  });

  it('compares with the calendar when its rows are given, and never overwrites a filed date', () => {
    const rows = [
      row("Jun'26", '2026-06', 'GST', 'GSTR 1', '2026-07-11', '2026-07-09'),
      row("Jun'26", '2026-06', 'GST', 'GSTR 3B', '2026-07-20', '2026-07-19'),
      row("Jun'26", '2026-06', 'PF - Provident Funds', 'PF form', '2026-07-15', '2026-07-06'),
      row("Jun'26", '2026-06', 'NPS', 'Deposit', '2026-07-25', '2026-07-06'),
      // PAS-6 due 30 April by the tracker is kept, because the calendar holds its half-year.
      row("Mar'26", '2026-03', 'Reconciliation of Share Capital Audit Report', 'PAS 6', '2026-04-30', '2026-04-30'),
    ];
    const { rows: out } = resolve(rows, {
      instances: [
        { id: 'i-1', key: 'gst-gstr-1|m|2026-06', status: 'filed', filedOn: '2026-07-09' },
        { id: 'i-2', key: 'gst-gstr-3b|m|2026-06', status: 'filed', filedOn: '2026-07-18' },
        { id: 'i-3', key: 'labour-pf-payment|m|2026-06', status: 'overdue', filedOn: null },
        { id: 'i-5', key: 'mca-pas-6|p|2026-03-31', status: 'upcoming', filedOn: null },
      ],
    });
    expect(out.map((r) => [r.outcome, r.instanceId])).toEqual([
      ['already_filed', 'i-1'],
      ['conflict', 'i-2'],
      ['matched', 'i-3'],
      ['matched', null],
      ['matched', 'i-5'],
    ]);
    expect(out[1]!.message).toMatch(/app has this filed on 18 Jul 2026, but the tracker says 19 Jul 2026/);
    expect(out[3]!.message).toMatch(/calendar has no row for this period yet/);
  });
});

describe('a whole synthetic tracker', () => {
  const month = (name: string, title: string, rows: SheetSpec['rows'], extra: Partial<SheetSpec> = {}): SheetSpec => ({ name, title, rows, signature: true, ...extra });

  it('parses and resolves sheets out of order, with hidden sheets, #REF!, carry-overs and a bad date', async () => {
    const ref = { error: '#REF!' } as const;
    const buffer = await buildTrackerWorkbook([
      month("Jun'26", 'Compliances for the month of June 2026', [
        [1, 'GST', 'GSTR 1', d('2026-07-11'), d('2026-07-09'), ''],
        [2, 'Direct Tax', 'TDS Filing - Form 24Q_Q1', d('2026-07-31'), d('2026-07-06'), ''],
        [3, 'Labour Registers', '', null, null, null],
        [null, 'The Equal Remuneration', 'Form D', d('2026-07-31'), d('2026-07-28'), ''],
        [null, 'Integrated Register', 'Form 2', d('2026-07-31'), d('2026-07-27'), ''],
      ], { merges: [{ fromRow: 3, toRow: 4, column: 0 }] }),
      month("Mar'26", 'Compliance Status for the month of March 2026', [[1, 'GST', 'GSTR 1', d('2026-04-11'), d('2026-04-11'), '']]),
      month('Dmmy', 'Dummy', [[1, 'GST', 'GSTR 1', d('2026-01-11'), d('2026-01-11'), '']], { state: 'hidden' }),
      month("May'26", 'Compliances for the month of May 2026', [
        [1, 'GST', 'GSTR 1', d('2026-06-11'), null, ''],
        [2, 'Direct Tax', 'TDS Filing - Form 24Q_Q1', d('2026-07-31'), null, ''],
        [3, 'Labour Registers', '', null, null, null],
        [null, 'The Equal Remuneration', 'Form D', '31-06-2026', null, ''],
        [null, 'Integrated Register', 'Form 2', '31-06-2026', null, ''],
      ], { merges: [{ fromRow: 3, toRow: 4, column: 0 }] }),
      month("Jul'26", 'Compliances/Activities for the month of July 2026', [
        [1, 'GST', 'GSTR 1', d('2026-08-11'), d('2026-08-10'), ''],
        [ref, 'Direct Tax', 'TDS Filing - Form 24Q_Q1', d('2026-07-31'), null, ''],
      ], { hiddenRows: [1] }),
    ]);
    const parsed = await parseTrackerWorkbook(buffer);
    const { rows, summary } = resolveTrackerRows(parsed, { trackFrom: '2026-04-01', today: TODAY });

    expect(summary.sheets.map((s) => [s.sheet, s.status, s.period, s.rows])).toEqual([
      ["Jun'26", 'read', '2026-06', 4],
      ["Mar'26", 'read', '2026-03', 1],
      ['Dmmy', 'hidden', null, 0],
      ["May'26", 'read', '2026-05', 4],
      ["Jul'26", 'read', '2026-07', 2],
    ]);
    const outcome = (sheet: string, form: string) => rows.filter((r) => r.sheet === sheet && r.form === form).map((r) => [r.outcome, r.filedOn]);
    expect(outcome("Mar'26", 'GSTR 1')).toEqual([['before_start', '2026-04-11']]);
    expect(outcome("May'26", 'GSTR 1')).toEqual([['matched', null]]);
    expect(outcome("Jun'26", 'Form D')).toEqual([['matched', '2026-07-28']]);
    expect(outcome("Jun'26", 'Form 2')).toEqual([['duplicate', '2026-07-27']]);
    expect(outcome("May'26", 'Form D')).toEqual([['matched', null]]);
    expect(rows.filter((r) => r.periodKey === 'it-tds-24q|p|2026-06-30').map((r) => [r.sheet, r.outcome])).toEqual([
      ["Jun'26", 'matched'],
      ["May'26", 'duplicate'],
      ["Jul'26", 'duplicate'],
    ]);
    expect(parsed.warnings.filter((w) => /31-06-2026/.test(w.message))).toHaveLength(2);
    expect(summary.totals).toMatchObject({ rows: 11, withFiledDate: 4, before_start: 1, matched: 6, duplicate: 4 });
  });
});
