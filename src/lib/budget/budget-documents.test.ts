// @vitest-environment node
import ExcelJS from 'exceljs';
import { describe, expect, it, vi } from 'vitest';
import { blankRow, defaultSettings, type BudgetRow, type BudgetState, type RecurringData, type RoleData } from './model';

vi.mock('server-only', () => ({}));

const settings = { ...defaultSettings(2026), company: 'Acme Advisory Private Limited', title: 'Annual budget', departments: [{ id: 'd1', name: 'Finance' }], locations: [{ id: 'l1', name: 'Mumbai' }] };
const role: RoleData = { ...(blankRow('role') as RoleData), role: 'Accountant', departmentId: 'd1', locationId: 'l1', ctc: 600000, opening: 2 };
const rent: RecurringData = { ...(blankRow('admin_rec') as RecurringData), name: 'Office rent', lineId: settings.lines[0].id, amount: 50000, startMonth: 1, endMonth: 12 };
const rows: BudgetRow[] = [
  { id: 'r1', kind: 'role', position: 0, version: 1, data: role },
  { id: 'r2', kind: 'admin_rec', position: 1, version: 1, data: rent },
];
const state: BudgetState = { settings, rows };
const SECTIONS = ['hiring', 'admin'] as const;

const load = async (bytes: Uint8Array) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes.buffer as ArrayBuffer);
  return wb;
};

describe('budget Excel on the kit', () => {
  it('keeps the fill-in sheets importable: names, header on row 1, data from row 2', async () => {
    const { budgetWorkbook, parseBudgetWorkbook } = await import('./xlsx');
    const wb = await load(await budgetWorkbook(state, { sections: [...SECTIONS], master: true }));
    expect(wb.getWorksheet('CTC & hiring')?.getRow(1).getCell(1).value).toBe('Role');
    expect(wb.getWorksheet('CTC & hiring')?.getRow(2).getCell(1).value).toBe('Accountant');
    const back = await parseBudgetWorkbook(await budgetWorkbook(state, { sections: [...SECTIONS], master: true }), settings);
    expect(back.sheets).toEqual(expect.arrayContaining(['CTC & hiring', 'Admin recurring']));
    expect(back.rows.find((r) => r.kind === 'role')?.data).toMatchObject({ role: 'Accountant', ctc: 600000, opening: 2, departmentId: 'd1' });
    expect(back.rows.find((r) => r.kind === 'admin_rec')?.data).toMatchObject({ name: 'Office rent', amount: 50000 });
  }, 30_000);

  it('styles the head row orange with white Roboto and the report sheets with a title block', async () => {
    const { budgetWorkbook } = await import('./xlsx');
    const wb = await load(await budgetWorkbook(state, { sections: [...SECTIONS], master: true }));
    const head = wb.getWorksheet('CTC & hiring')!.getRow(1).getCell(1);
    expect(head.fill).toMatchObject({ fgColor: { argb: 'FFEC6A1F' } });
    expect(head.font).toMatchObject({ name: 'Roboto', bold: true });
    const master = wb.getWorksheet('Master Budget')!;
    expect(master.getCell(2, 1).value).toBe('Annual budget: Master Budget');
    expect(master.getRow(5).getCell(1).value).toBe('Line item');
    expect(master.getRow(5).getCell(1).fill).toMatchObject({ fgColor: { argb: 'FFEC6A1F' } });
  }, 30_000);

  it('keeps the template layout: fill-in sheets plus the accepted names, header on row 1', async () => {
    const { budgetTemplateWorkbook } = await import('./xlsx');
    const wb = await load(await budgetTemplateWorkbook(settings, [...SECTIONS]));
    expect(wb.worksheets.map((w) => w.name)).toEqual(['CTC & hiring', 'Admin recurring', 'Admin one-off', 'Accepted names']);
    expect(wb.getWorksheet('Accepted names')?.getRow(1).getCell(1).value).toBe('Master Budget line');
    expect(wb.getWorksheet('Accepted names')?.getRow(2).getCell(2).value).toBe('Finance');
  }, 30_000);
});

describe('budget PDF on the kit', () => {
  it('renders the board pack', async () => {
    const { renderBudgetPdf } = await import('./pdf');
    const pdf = await renderBudgetPdf({ state, status: 'approved', version: 2, approvedByName: 'R. Gupta', approvedAt: '2026-11-02T10:00:00Z', companyName: 'Acme Advisory Private Limited' });
    expect(Buffer.from(pdf.subarray(0, 5)).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(5000);
  }, 40_000);
});
