// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildFilingReport, classifyFiling, filingReportCsv, filingReportFileName, reportRequestSchema, type ReportRow } from './filing-report';

const TODAY = '2026-12-10';
const row = (o: Partial<ReportRow>): ReportRow => ({
  dueDate: '2026-11-20', client: 'Sharma Textiles Pvt Ltd', area: 'GST', filing: 'GSTR-3B', period: 'Oct 2026', frequency: 'monthly',
  filedOn: null, reference: null, status: 'Overdue', proofFiles: 0, ...o,
});

describe('classifyFiling', () => {
  it('reads a filing made on or before the due date as on time', () => {
    expect(classifyFiling('2026-11-20', '2026-11-20', TODAY)).toBe('on-time');
    expect(classifyFiling('2026-11-20', '2026-11-18', TODAY)).toBe('on-time');
  });
  it('reads a filing made after the due date as late', () => {
    expect(classifyFiling('2026-11-20', '2026-11-22', TODAY)).toBe('late');
  });
  it('reads an unfiled row as overdue only after its due date', () => {
    expect(classifyFiling('2026-12-09', null, TODAY)).toBe('overdue');
    expect(classifyFiling('2026-12-10', null, TODAY)).toBe('pending');
    expect(classifyFiling('2027-01-11', null, TODAY)).toBe('pending');
  });
});

describe('buildFilingReport', () => {
  const rows = [
    row({ filedOn: '2026-11-19', status: 'Done', reference: 'AA270911234567Z' }),
    row({ filing: 'GSTR-1', filedOn: '2026-11-25', status: 'Done' }),
    row({ area: 'TDS', filing: '26Q', dueDate: '2027-01-31', status: 'Not started' }),
    row({ area: 'TDS', filing: '24Q', client: 'Kapoor & Sons' }),
  ];
  const report = buildFilingReport(rows, { filters: ['Status: Not done'], fyLabel: 'FY 2026-27' }, TODAY);

  it('counts the five KPI tiles from the rows', () => {
    expect(report.kpis.map((k) => [k.label, k.value])).toEqual([
      ['Total filings', '4'], ['Filed on time', '1'], ['Filed late', '1'], ['Pending', '1'], ['Overdue', '1'],
    ]);
  });
  it('groups the sections by area in alphabetical order, each sorted by due date', () => {
    expect(report.sections.map((s) => s.title)).toEqual(['GST', 'TDS']);
    expect(report.sections[1]!.rows!.map((r) => r.filing)).toEqual(['24Q', '26Q']);
  });
  it('names the single client, or counts the clients', () => {
    expect(report.meta.client).toBe('2 clients');
    expect(buildFilingReport([rows[0]!], {}, TODAY).meta.client).toBe('Sharma Textiles Pvt Ltd');
    expect(buildFilingReport([], {}, TODAY).meta.client).toBe('All clients');
  });
  it('puts the FY, the filters and the prepared date in the period block and notes', () => {
    expect(report.meta.period?.label).toBe('FY 2026-27');
    expect(report.meta.period?.lines).toContain('Prepared on 10-Dec-2026');
    expect(report.notes.join(' ')).toContain('Status: Not done');
  });
  it('says no filters when none were applied', () => {
    expect(buildFilingReport(rows, {}, TODAY).notes.join(' ')).toContain('No filters');
  });
});

describe('filingReportCsv', () => {
  it('writes the same ten columns as before, with a BOM, due date order and the on-screen status', () => {
    const csv = filingReportCsv([row({ dueDate: '2026-12-01', filing: 'B' }), row({ dueDate: '2026-11-01', filing: 'A', reference: '=cmd', proofFiles: 2 })]);
    expect(csv.startsWith('﻿Due,Client,Area,Filing,Period,Frequency,Filed on,Reference,Status,Proof files')).toBe(true);
    expect(csv.split('\r\n')[1]).toContain("2026-11-01,Sharma Textiles Pvt Ltd,GST,A,Oct 2026,monthly,,'=cmd,Overdue,2");
  });
});

describe('filingReportFileName', () => {
  it('keeps the filings-<keys> name with the right extension', () => {
    expect(filingReportFileName('2026-10_2026-11', 'xlsx')).toBe('filings-2026-10_2026-11.xlsx');
  });
});

describe('reportRequestSchema', () => {
  it('accepts a request and rejects a bad date, a long list and an unknown field type', () => {
    const ok = { rows: [row({})], filters: [], fileKey: 'selected-1' };
    expect(reportRequestSchema.safeParse(ok).success).toBe(true);
    expect(reportRequestSchema.safeParse({ ...ok, rows: [row({ dueDate: 'tomorrow' })] }).success).toBe(false);
    expect(reportRequestSchema.safeParse({ ...ok, rows: Array.from({ length: 5001 }, () => row({})) }).success).toBe(false);
    expect(reportRequestSchema.safeParse({ ...ok, fileKey: '../etc' }).success).toBe(false);
  });
});
