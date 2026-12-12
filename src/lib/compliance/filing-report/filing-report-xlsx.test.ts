// @vitest-environment node
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { buildCadenceReport } from './cadence';
import { buildFilingReport, type ReportRow } from './filing-report';
import { filingStatusWorkbook } from './filing-report-xlsx';

const TODAY = '2026-12-11';
const row = (o: Partial<ReportRow>): ReportRow => ({
  dueDate: '2026-11-20', client: 'Aravalli Foods Pvt Ltd', area: 'GST', filing: 'GSTR-3B', period: 'Oct 2026', frequency: 'monthly',
  filedOn: null, reference: null, status: 'Not started', proofFiles: 0, ...o,
});

const rows = [
  row({ period: 'Sep 2026', dueDate: '2026-10-20', filedOn: '2026-10-19' }),
  row({}),
  row({ client: 'Bluepeak Logistics LLP', period: 'Oct 2026', dueDate: '2026-11-20', filedOn: '2026-11-23' }),
  row({ filing: 'TDS return 24Q', area: 'Income tax', frequency: 'quarterly', period: 'Jul–Sep 2026', dueDate: '2026-10-31', filedOn: '2026-10-30' }),
  row({ filing: 'AOC-4', area: 'MCA', frequency: 'annual', period: 'FY 2025-26', dueDate: '2026-10-29', filedOn: '2026-10-27', reference: 'AB12' }),
];

async function load() {
  const report = buildFilingReport(rows, { fyLabel: 'FY 2026-27' }, TODAY);
  const model = buildCadenceReport(rows, 'FY 2026-27', TODAY);
  const bytes = await filingStatusWorkbook({ rows, report, model, today: TODAY, preparedOn: '11-Dec-2026' });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes as unknown as ExcelJS.Buffer);
  return wb;
}

describe('filingStatusWorkbook', () => {
  it('has the sheets in the PDF order, frequency first, with every row last', async () => {
    const wb = await load();
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Summary', 'Needs attention', 'Monthly', 'Quarterly', 'Yearly', 'Filings']);
  });

  it('counts each frequency with formulas over the Filings sheet, cached for viewers that do not recalculate', async () => {
    const ws = (await load()).getWorksheet('Summary')!;
    expect(ws.getCell('A6').value).toBe('Monthly');
    const total = ws.getCell('B6').value as ExcelJS.CellFormulaValue;
    expect(total.formula).toContain('COUNTIFS(Filings!$B$6:$B$10,"Monthly")');
    expect(total.result).toBe(3);
    const overdue = ws.getCell('E6').value as ExcelJS.CellFormulaValue;
    expect(overdue.formula).toContain('"Overdue"');
    expect(overdue.result).toBe(1);
    expect((ws.getCell('A9').value as string)).toBe('Total');
    expect((ws.getCell('B9').value as ExcelJS.CellFormulaValue).result).toBe(5);
  });

  it('draws the monthly grid with a cell per month and a word per outcome', async () => {
    const ws = (await load()).getWorksheet('Monthly')!;
    expect(ws.getRow(5).values).toEqual(expect.arrayContaining(['Client', 'Filing', 'Apr 26', 'Mar 27', 'On time %']));
    // Aravalli: Sep on time, Oct overdue 21 days. Months start in column C, so September is H and October is I.
    expect(ws.getCell('A6').value).toBe('Aravalli Foods Pvt Ltd');
    expect(ws.getCell('H6').value).toBe('On time');
    expect(ws.getCell('I6').value).toBe('Overdue 21d');
    expect(ws.getCell('I7').value).toBe('Late 3d');
  });

  it('words the quarterly cells and lists the yearly filings with their status', async () => {
    const wb = await load();
    expect(wb.getWorksheet('Quarterly')!.getCell('D6').value).toBe('Filed 30 Oct');
    const yearly = wb.getWorksheet('Yearly')!;
    const values = yearly.getRow(6).values as unknown[];
    expect(values).toEqual(expect.arrayContaining(['Aravalli Foods Pvt Ltd', 'AOC-4', 'AB12', 'Filed']));
  });
});
