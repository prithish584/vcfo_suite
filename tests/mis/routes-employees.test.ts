// @vitest-environment node
import ExcelJS from 'exceljs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const guard = vi.fn();
vi.mock('@/auth/guards', () => ({ requireAnyRole: () => guard() }));
const repo = {
  createEmployee: vi.fn(),
  listEmployees: vi.fn(),
  importAllocSheet: vi.fn(),
  updateEmployee: vi.fn(),
  markLeft: vi.fn(),
  addAlias: vi.fn(),
  removeAlias: vi.fn(),
  mapTimesheetColumn: vi.fn(),
  setOhAlloc: vi.fn(),
  updateMonthChecks: vi.fn(),
  saveLedgerMap: vi.fn(),
};
vi.mock('@/db/repositories/mis', async () => {
  const { MisError } = await vi.importActual<typeof import('@/db/repositories/mis/shared')>('@/db/repositories/mis/shared');
  return { ...repo, MisError };
});
vi.mock('server-only', () => ({}));

const employee = await import('../../app/api/mis/employees/[id]/route');
const importRoute = await import('../../app/api/mis/books/[id]/employees/import/route');
const columns = await import('../../app/api/mis/books/[id]/columns/route');
const alloc = await import('../../app/api/mis/books/[id]/months/[month]/alloc/route');
const monthRoute = await import('../../app/api/mis/books/[id]/months/[month]/route');
const ledgerMap = await import('../../app/api/mis/books/[id]/ledger-map/route');

const ctx = { userId: 'u1', role: 'manager', email: 'x', name: 'X' };
const LINE = '44444444-4444-4444-8444-444444444444';
const HEAD = '33333333-3333-4333-8333-333333333333';
const p = <T extends Record<string, string>>(v: T) => ({ params: Promise.resolve(v) });
const json = (method: string, b: unknown) => new Request('http://x', { method, body: JSON.stringify(b), headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  vi.clearAllMocks();
  guard.mockResolvedValue({ ok: true, ctx });
});

describe('PATCH /api/mis/employees/:id', () => {
  it('sends each action to its repository function', async () => {
    await employee.PATCH(json('PATCH', { action: 'left', month: '2026-08' }), p({ id: 'e1' }));
    expect(repo.markLeft).toHaveBeenCalledWith(ctx, 'e1', '2026-08');
    await employee.PATCH(json('PATCH', { action: 'alias', name: 'A. Rao' }), p({ id: 'e1' }));
    expect(repo.addAlias).toHaveBeenCalledWith(ctx, 'e1', 'A. Rao');
    repo.updateEmployee.mockResolvedValue({ id: 'e1' });
    await employee.PATCH(json('PATCH', { action: 'update', serviceLineId: LINE, fromMonth: '2026-06' }), p({ id: 'e1' }));
    expect(repo.updateEmployee).toHaveBeenCalledWith(ctx, 'e1', { serviceLineId: LINE, fromMonth: '2026-06' });
  });

  it('refuses an unknown action before the repository', async () => {
    const res = await employee.PATCH(json('PATCH', { action: 'fire' }), p({ id: 'e1' }));
    expect(res.status).toBe(400);
    expect(repo.updateEmployee).not.toHaveBeenCalled();
  });
});

describe('POST /api/mis/books/:id/employees/import', () => {
  it('reads the "Sevice Line Alloc" sheet and imports it from the given month', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sevice Line Alloc');
    ws.addRow(['Employee ID', 'Employee Name', 'Department', 'Revised Category']);
    ws.addRow(['001', 'Asha Rao', 'HR', 'TA']);
    const fd = new FormData();
    fd.set('file', new File([new Uint8Array(await wb.xlsx.writeBuffer())], 'alloc.xlsx'));
    fd.set('fromMonth', '2026-04');
    repo.importAllocSheet.mockResolvedValue({ created: 1, updated: 0, unassignedCategories: [] });
    const res = await importRoute.POST(new Request('http://x', { method: 'POST', body: fd }), p({ id: 'b1' }));
    expect(await res.json()).toEqual({ created: 1, updated: 0, unassignedCategories: [] });
    expect(repo.importAllocSheet).toHaveBeenCalledWith(ctx, 'b1', [expect.objectContaining({ code: '001', name: 'Asha Rao', category: 'TA' })], '2026-04');
  });

  it('a workbook without the sheet is 400 no_alloc_sheet', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Other').addRow(['x']);
    const fd = new FormData();
    fd.set('file', new File([new Uint8Array(await wb.xlsx.writeBuffer())], 'x.xlsx'));
    fd.set('fromMonth', '2026-04');
    const res = await importRoute.POST(new Request('http://x', { method: 'POST', body: fd }), p({ id: 'b1' }));
    expect(await res.json()).toEqual({ error: 'no_alloc_sheet' });
  });
});

describe('columns, ledger map, OH % and month checks', () => {
  it('a column kind outside customer / internal / presales is 400 bad_column', async () => {
    const res = await columns.PUT(json('PUT', { name: 'X', kind: 'other' }), p({ id: 'b1' }));
    expect(await res.json()).toEqual({ error: 'bad_column' });
  });

  it('maps ledgers in one call', async () => {
    repo.saveLedgerMap.mockResolvedValue(1);
    const res = await ledgerMap.PUT(json('PUT', { entries: [{ ledger: 'Legal Charges', headId: HEAD }] }), p({ id: 'b1' }));
    expect(await res.json()).toEqual({ saved: 1 });
  });

  it('an OH share above 1 is 400 bad_pct before the repository', async () => {
    const res = await alloc.PUT(json('PUT', { alloc: { [LINE]: 1.5 } }), p({ id: 'b1', month: '2026-04' }));
    expect(await res.json()).toEqual({ error: 'bad_pct' });
    expect(repo.setOhAlloc).not.toHaveBeenCalled();
  });

  it('saves Tally net profit and check notes for the month', async () => {
    await monthRoute.PATCH(json('PATCH', { tallyNetProfit: 1200, checkNotes: { net_profit: 'Provision after export' } }), p({ id: 'b1', month: '2026-04' }));
    expect(repo.updateMonthChecks).toHaveBeenCalledWith(ctx, 'b1', '2026-04', { tallyNetProfit: 1200, checkNotes: { net_profit: 'Provision after export' } });
  });
});
