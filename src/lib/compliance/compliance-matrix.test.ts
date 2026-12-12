import { describe, expect, it } from 'vitest';
import {
  MATRIX_AREAS,
  buildComplianceMatrix,
  cellState,
  matrixAreaOf,
  periodMonthKeys,
  periodTitle,
} from '@/lib/compliance/compliance-matrix';
import type { FilingRow } from '@/lib/compliance/filings';

// 12 Dec 2026, 11:30 IST.
const NOW = new Date('2026-12-12T06:00:00Z');

let seq = 0;
function row(over: Partial<FilingRow>): FilingRow {
  seq += 1;
  return {
    id: `r${seq}`,
    engagementId: 'e1',
    companyName: 'Ember Foods Private Limited',
    compliance: 'GST',
    particular: 'GSTR-1 Filing',
    authority: 'GST',
    frequency: 'monthly',
    dueDate: '2026-12-11',
    filedOn: null,
    periodLabel: null,
    fyLabel: null,
    rawStatus: 'upcoming',
    obligationId: 'gst-gstr1',
    windowFrom: null,
    windowTo: null,
    ...over,
  };
}

describe('matrixAreaOf', () => {
  it('maps the seeded obligations to the eight areas', () => {
    const cases: Array<[Partial<FilingRow>, string | null]> = [
      [{ authority: 'GST', compliance: 'GST', particular: 'GSTR-3B Filing' }, 'GST'],
      [{ authority: 'GSTN', compliance: 'GST', particular: 'GSTR-9' }, 'GST'],
      [{ authority: 'IT', compliance: 'Income Tax', particular: 'TDS Payment' }, 'TDS'],
      [{ authority: 'IT', compliance: 'Income Tax', particular: 'TDS Return Form 24Q (Salaries)' }, 'TDS'],
      [{ authority: 'IT', compliance: 'Income Tax', particular: 'TCS Return Form 27EQ' }, 'TDS'],
      [{ authority: 'IT', compliance: 'Income Tax', particular: 'Form 16 Issue' }, 'TDS'],
      [{ authority: 'IT', compliance: 'Income Tax', particular: 'Advance Tax Payment Q3' }, 'Income tax'],
      [{ authority: 'IT', compliance: 'Income Tax', particular: 'Tax Audit Report' }, 'Income tax'],
      [{ authority: 'EPFO', compliance: 'Labour Laws', particular: 'EPF Return & Payment' }, 'PF'],
      [{ authority: 'ESIC', compliance: 'Labour Laws', particular: 'ESI Contribution Payment' }, 'ESI'],
      [{ authority: 'PT', compliance: 'Labour Laws', particular: 'Professional Tax Payment & Return' }, 'PT'],
      [{ authority: 'MCA', compliance: 'Companies Act, 2013', particular: 'Form MGT-7' }, 'ROC'],
      [{ authority: 'MCA', compliance: 'LLP Act', particular: 'Form 11 (Annual Return)' }, 'ROC'],
      [{ authority: 'Labour', compliance: 'Labour Laws', particular: 'Labour Welfare Fund Contribution' }, 'Labour'],
      [{ authority: 'RBI', compliance: 'FEMA / RBI', particular: 'FLA Return' }, null],
      [{ authority: 'STPI', compliance: 'STPI', particular: 'Softex Form' }, null],
      [{ authority: 'Internal', compliance: 'Internal', particular: 'Board meeting minutes' }, null],
    ];
    for (const [over, area] of cases) expect([over.particular, matrixAreaOf(row(over))]).toEqual([over.particular, area]);
  });
});

describe('cellState', () => {
  it('is null with no filings (not applicable)', () => {
    expect(cellState([], NOW)).toBeNull();
  });

  it('is filed only when every filing is filed', () => {
    expect(cellState([row({ filedOn: '2026-12-10' }), row({ dueDate: '2026-12-20', filedOn: '2026-12-11' })], NOW)?.state).toBe('filed');
    expect(cellState([row({ filedOn: '2026-12-10' }), row({ dueDate: '2026-12-20' })], NOW)?.state).toBe('upcoming');
  });

  it('is overdue when any filing is past due and unfiled, whatever else is due', () => {
    const cell = cellState([row({ dueDate: '2026-12-14' }), row({ dueDate: '2026-12-11' }), row({ filedOn: '2026-12-01' })], NOW);
    expect(cell).toMatchObject({ state: 'late', day: null });
  });

  it('shows the next due day, amber within seven days', () => {
    expect(cellState([row({ dueDate: '2026-12-25' }), row({ dueDate: '2026-12-19' })], NOW)).toMatchObject({ state: 'soon', day: 19, nextDue: '2026-12-19' });
    expect(cellState([row({ dueDate: '2026-12-12' })], NOW)).toMatchObject({ state: 'soon', day: 12 });
    expect(cellState([row({ dueDate: '2026-12-20' })], NOW)).toMatchObject({ state: 'upcoming', day: 20 });
  });

  it('keeps the rows by due date for the pop-up', () => {
    const cell = cellState([row({ particular: 'GSTR-3B Filing', dueDate: '2026-12-20' }), row({ particular: 'GSTR-1 Filing', dueDate: '2026-12-11', filedOn: '2026-12-11' })], NOW);
    expect(cell?.rows.map((r) => r.particular)).toEqual(['GSTR-1 Filing', 'GSTR-3B Filing']);
  });
});

describe('periods', () => {
  it('uses the IST month, the FY quarter and the FY', () => {
    expect(periodMonthKeys('month', NOW)).toEqual(['2026-12']);
    expect(periodMonthKeys('quarter', NOW)).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(periodMonthKeys('year', NOW)).toHaveLength(12);
    expect(periodMonthKeys('year', NOW)[0]).toBe('2026-04');
    expect(periodMonthKeys('year', NOW)[11]).toBe('2027-03');
    // 31 Dec 20:00 UTC is already 1 Jan in India.
    expect(periodMonthKeys('month', new Date('2026-12-31T20:00:00Z'))).toEqual(['2027-01']);
  });

  it('names the period', () => {
    expect(periodTitle('month', NOW)).toBe('December');
    expect(periodTitle('quarter', NOW)).toBe('Q3 Oct–Dec');
    expect(periodTitle('year', NOW)).toBe('FY 2026-27');
  });
});

describe('buildComplianceMatrix', () => {
  const rows = [
    row({ engagementId: 'e2', companyName: 'Kaveri Foods', authority: 'MCA', compliance: 'Companies Act, 2013', particular: 'Form MGT-7', dueDate: '2026-12-30' }),
    row({ engagementId: 'e1', companyName: 'Ember Foods', authority: 'GST', particular: 'GSTR-1 Filing', dueDate: '2026-12-11', filedOn: '2026-12-10' }),
    row({ engagementId: 'e1', companyName: 'Ember Foods', authority: 'IT', compliance: 'Income Tax', particular: 'TDS Payment', dueDate: '2026-12-07' }),
    // January: outside this month and this quarter (Q4 starts in January), inside the year.
    row({ engagementId: 'e1', companyName: 'Ember Foods', authority: 'EPFO', compliance: 'Labour Laws', particular: 'EPF Return & Payment', dueDate: '2027-01-15' }),
    row({ engagementId: 'e3', companyName: 'Nilgiri', authority: 'RBI', compliance: 'FEMA / RBI', particular: 'FLA Return', dueDate: '2026-12-15' }),
  ];

  it('shows only areas with a filing in the period, in the fixed order, and one row per client by name', () => {
    const m = buildComplianceMatrix(rows, 'month', NOW);
    expect(m.areas).toEqual(['GST', 'TDS', 'ROC']);
    expect(m.rows.map((r) => r.companyName)).toEqual(['Ember Foods', 'Kaveri Foods']);
    expect(m.rows[0]!.cells.get('GST')?.state).toBe('filed');
    expect(m.rows[0]!.cells.get('TDS')?.state).toBe('late');
    expect(m.rows[0]!.cells.has('ROC')).toBe(false);
    expect(m.rows[1]!.cells.get('ROC')).toMatchObject({ state: 'upcoming', day: 30 });
  });

  it('widens to the year', () => {
    const m = buildComplianceMatrix(rows, 'year', NOW);
    expect(m.areas).toEqual(['GST', 'TDS', 'PF', 'ROC']);
    expect(MATRIX_AREAS.indexOf('PF')).toBeLessThan(MATRIX_AREAS.indexOf('ROC'));
  });
});
