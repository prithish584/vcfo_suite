import type ExcelJS from 'exceljs';
import { COLOR } from '@/lib/doc-kit';
import { addDataRow, addHeaderRow, addTitleBlock, addTotalRow, applyPrintSetup, FIRST_TABLE_ROW, XLSX_FONT } from '@/lib/doc-kit/xlsx';
import type { DocCells, DocColumn } from '@/lib/doc-kit';
import { computeScenario, sumSeries, toReportCurrency, type BudgetResult } from './engine';
import { fyName, type BudgetState } from './model';
import { advanceTaxSchedule, computeTax, type TaxActuals } from './tax';
import { VARIANCE_STATUS_LABEL, entriesOfMonth, monthBudget, type VarianceData } from './variance';

/**
 * The report sheets of the budget export (Master Budget, Cash flow, By department, Scenarios,
 * Advance tax, Variance), on the SBC document kit. Nothing here is read back by the importer:
 * the importer reads only the fill-in sheets in `xlsx.ts`.
 */

const ARGB = (hex: string) => `FF${hex.replace('#', '')}`;
const textFont = (size: number, hex: string, bold = false): Partial<ExcelJS.Font> => ({ name: XLSX_FONT, size, bold, color: { argb: ARGB(hex) } });

type Look = 'plain' | 'bold' | 'total';
type Table = { columns: DocColumn[]; row: (cells: DocCells, look?: Look) => void };

const label = (key: string, text: string, kind: DocColumn['kind'] = 'text', align?: DocColumn['align']): DocColumn => ({ key, label: text, kind, align });

/** `first` column, then one number column for each label, then the annual column. */
export function seriesColumns(first: string, labels: readonly string[], last: string): DocColumn[] {
  return [label('label', first), ...labels.map((l, i) => label(`m${i}`, l, 'number')), label('total', last, 'number')];
}

export function seriesCells(name: string, series: readonly number[]): DocCells {
  return { label: name, ...Object.fromEntries(series.map((v, i) => [`m${i}`, Math.round(v)])), total: Math.round(sumSeries([...series])) };
}

const nextRow = (ws: ExcelJS.Worksheet) => Math.max(ws.rowCount + 1, FIRST_TABLE_ROW);

/** A sheet with the kit title block (logo, title, client and year) and print setup. */
export function reportSheet(wb: ExcelJS.Workbook, state: BudgetState, name: string, title: string, widths: number[]): ExcelJS.Worksheet {
  const ws = wb.addWorksheet(name, { views: [{ showGridLines: false }] });
  addTitleBlock(ws, { title, client: state.settings.company, period: fyName(state.settings), preparedOn: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).replace(/ /g, '-') });
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  applyPrintSetup(ws, { headerRow: FIRST_TABLE_ROW });
  return ws;
}

/** Start a table at the next free row: the orange head, then rows through `row()`. */
export function startTable(ws: ExcelJS.Worksheet, columns: DocColumn[], opts: { freeze?: boolean } = {}): Table {
  const head = nextRow(ws);
  addHeaderRow(ws, head, columns);
  ws.autoFilter = undefined as unknown as ExcelJS.AutoFilter;
  ws.views = [{ showGridLines: false, ...(opts.freeze ? { state: 'frozen' as const, ySplit: head } : {}) }];
  let n = 0;
  return {
    columns,
    row: (cells, look = 'plain') => {
      const at = ws.rowCount + 1;
      if (look === 'total') addTotalRow(ws, at, columns, cells);
      else addDataRow(ws, at, columns, cells, { bold: look === 'bold', zebra: n++ % 2 === 1 });
    },
  };
}

export function noteLine(ws: ExcelJS.Worksheet, text: string, o: { bold?: boolean; size?: number; colour?: string } = {}): void {
  const cell = ws.getCell(ws.rowCount + 1, 1);
  cell.value = text;
  cell.font = textFont(o.size ?? 9, o.colour ?? COLOR.muted, o.bold);
}

export const blank = (ws: ExcelJS.Worksheet) => void ws.addRow([]);

export function writeMaster(wb: ExcelJS.Workbook, state: BudgetState, r: BudgetResult): void {
  const s = state.settings;
  const ws = reportSheet(wb, state, 'Master Budget', `${s.title}: Master Budget`, [38, ...Array(13).fill(13)]);
  const t = startTable(ws, seriesColumns('Line item', r.labels, 'Annual (INR)'), { freeze: true });
  t.row(seriesCells('Closing headcount', r.headcount.closing));
  for (const g of r.groups) {
    t.row({ label: g.group }, 'bold');
    for (const id of g.lineIds) t.row(seriesCells(s.lines.find((l) => l.id === id)?.name ?? id, r.lines[id]));
    t.row(seriesCells(`Total ${g.group}`, g.total), 'bold');
  }
  t.row(seriesCells('Total operating cost', r.operating), 'bold');
  if (s.tax.mode === 'cost_plus') {
    t.row(seriesCells('Cost base for income tax (see the Advance tax sheet)', r.taxBase));
    t.row(seriesCells('Income tax (estimated)', r.tax));
  }
  t.row(seriesCells('Total cost', r.grandTotal), 'total');
  const report = toReportCurrency(s, r.grandTotal);
  if (report) t.row(seriesCells(`Total cost (${s.reportCurrency})`, report), 'bold');
  if (s.tax.mode === 'cost_plus') {
    blank(ws);
    noteLine(ws, 'Income tax is an estimate from the assumptions in Settings. It is not tax advice.');
  }
}

export function writeViews(wb: ExcelJS.Workbook, state: BudgetState, r: BudgetResult): void {
  const cash = reportSheet(wb, state, 'Cash flow', 'Cash flow', [38, ...Array(13).fill(13)]);
  const c = startTable(cash, seriesColumns('Cash flow (INR)', r.labels, 'Annual'), { freeze: true });
  c.row(seriesCells('Payments for cost', r.cash.outflow));
  c.row(seriesCells('of which capital items', r.cash.capex));
  c.row(seriesCells('of which GST to recover', r.cash.recoverableGst));
  c.row(seriesCells('Funds to request', r.cash.fundsRequest), 'total');
  c.row(seriesCells('Closing cash', r.cash.closingBeforeFunding));

  const by = reportSheet(wb, state, 'By department', 'Cost by department', [38, ...Array(13).fill(13)]);
  const d = startTable(by, seriesColumns('Department', r.labels, 'Annual'), { freeze: true });
  for (const dep of r.byDepartment) d.row(seriesCells(dep.name, dep.total));
  if (r.byLocation.length > 1) {
    d.row({ label: 'Location' }, 'bold');
    for (const loc of r.byLocation) d.row(seriesCells(loc.name, loc.total));
  }

  const sc = reportSheet(wb, state, 'Scenarios', 'Scenarios', [26, ...Array(13).fill(13)]);
  const x = startTable(sc, seriesColumns('Scenario', r.labels, 'Annual'), { freeze: true });
  x.row(seriesCells('Base', r.grandTotal), 'bold');
  for (const key of ['high', 'low'] as const) x.row(seriesCells(key === 'high' ? 'High' : 'Low', computeScenario(state, key).grandTotal));
}

const num = (key: string, text: string) => label(key, text, 'number');
const right = (key: string, text: string) => label(key, text, 'text', 'right');

/** Income tax and advance tax: the computation (budget and latest estimate), blocks and instalments. */
export function writeAdvanceTax(wb: ExcelJS.Workbook, state: BudgetState, r: BudgetResult, actuals: TaxActuals | null): void {
  const budget = r.taxDetail;
  if (!budget.on) return;
  const latest = actuals ? computeTax(state.settings, state.rows, r, actuals) : budget;
  const ws = reportSheet(wb, state, 'Advance tax', `Income tax computation, ${fyName(state.settings)}`, [48, 16, 18, 16, 16, 16, 16, 16, 16, 16]);
  noteLine(ws, `Effective rate ${(latest.effectiveRate * 100).toFixed(3)}% (${latest.ratePct}% x ${(1 + latest.surchargePct / 100).toFixed(2)} surcharge x ${(1 + latest.cessPct / 100).toFixed(2)} cess). An estimate under the Income-tax Act 2025, not tax advice.`);
  blank(ws);
  const t = startTable(ws, [label('line', 'Line'), num('b', 'Budget'), num('l', actuals ? 'Latest estimate' : 'Latest estimate (no approved actuals)'), num('c', 'Change')]);
  const b = budget.totals;
  const l = latest.totals;
  const line = (name: string, bv: number, lv: number, bold = false) => t.row({ line: name, b: bv, l: lv, c: lv - bv }, bold ? 'bold' : 'plain');
  line('Total operating cost (Master Budget lines)', b.opex, l.opex);
  if (b.gst || l.gst) line('Less: GST inside the cost', -b.gst, -l.gst);
  if (b.capitalised || l.capitalised) line('Less: lines capitalised into an asset block', -b.capitalised, -l.capitalised);
  line('Less: depreciation line in the Master Budget', -b.masterDepreciation, -l.masterDepreciation);
  if (latest.insuranceOn) {
    line('Less: insurance as booked or paid', -b.insuranceBooked, -l.insuranceBooked);
    line('Add: insurance on a prepaid basis', b.insurancePrepaid, l.insurancePrepaid);
  }
  line('Add: depreciation as per Companies Act 2013', b.cosDepreciation, l.cosDepreciation);
  line('Cost base for the mark-up', b.base, l.base, true);
  line('Revenue (cost base + mark-up)', b.revenue, l.revenue);
  line('Profit before tax', b.profitBeforeTax, l.profitBeforeTax, true);
  line('Add: gratuity', b.gratuity, l.gratuity);
  line('Add: leave encashment', b.leave, l.leave);
  line('Add: depreciation as per Companies Act 2013', b.cosDepreciation, l.cosDepreciation);
  line('Less: depreciation as per Income-tax Act', -b.itDepreciation, -l.itDepreciation);
  line('Taxable income', b.taxable, l.taxable, true);
  t.row({ line: 'Income tax for the year', b: b.tax, l: l.tax, c: l.tax - b.tax }, 'total');

  blank(ws);
  const blocks = startTable(ws, [label('n', 'Block of assets'), num('r', 'IT Act rate %'), num('o', 'Opening WDV, IT Act'), num('a', 'Additions'), num('d', 'Depreciation, IT Act'), num('c', 'Closing WDV, IT Act'), num('life', 'Useful life'), num('oc', 'Opening WDV, Cos. Act'), num('dc', 'Depreciation, Cos. Act'), num('cc', 'Closing WDV, Cos. Act')]);
  for (const k of latest.blocks) blocks.row({ n: k.name, r: k.itRatePct, o: k.openingIt, a: k.additionsTotal, d: k.itDepreciation, c: k.closingIt, life: k.lifeYears, oc: k.openingCos, dc: k.cosDepreciationTotal, cc: k.closingCos });

  blank(ws);
  const inst = startTable(ws, [label('due', 'Due date'), label('q', 'Quarter'), label('basis', 'Basis'), num('m', 'Months on actuals'), num('tax', 'Tax for the year'), right('pct', 'Cumulative %'), num('cum', 'Cumulative due'), num('paid', 'Paid earlier'), num('pay', 'Instalment payable'), num('act', 'Actual paid')]);
  for (const i of advanceTaxSchedule(state.settings, state.rows, r, actuals)) inst.row({ due: i.dueLabel, q: i.quarter, basis: i.basis, m: i.monthsOnActuals, tax: i.taxForYear, pct: `${i.cumulativePct}%`, cum: i.cumulativeDue, paid: i.paidBefore, pay: i.payable, act: i.actualPaid });
}

const VARIANCE_COLUMNS: DocColumn[] = [label('line', 'Line'), num('b', 'Budget'), num('a', 'Actual'), num('v', 'Variance'), right('p', '%'), label('reason', 'Reason')];

/** One block per month that has a status: budget, actual, variance and reason by line. */
export function writeVariance(wb: ExcelJS.Workbook, state: BudgetState, r: BudgetResult, data: VarianceData): void {
  const s = state.settings;
  const used = data.months.filter((m) => m.status !== 'open');
  if (!used.length) return;
  const ws = reportSheet(wb, state, 'Variance', 'Budget against actual', [40, 15, 15, 15, 10, 50]);
  noteLine(ws, 'Variance = Budget - Actual. A negative figure means more was spent than budgeted.');
  for (const m of used) {
    blank(ws);
    noteLine(ws, `${r.labels[m.monthIndex]}: ${VARIANCE_STATUS_LABEL[m.status]}`, { bold: true, size: 12, colour: COLOR.navy });
    const t = startTable(ws, VARIANCE_COLUMNS);
    const budget = monthBudget(state, r, m.monthIndex, m.status === 'approved' ? m.budgetSnapshot : null);
    const entries = new Map(entriesOfMonth(s, data.actuals, m.monthIndex).map((e) => [e.lineId, e]));
    for (const g of r.groups) {
      for (const id of g.lineIds) {
        const bv = budget.lines[id] ?? 0;
        const e = entries.get(id);
        const a = e?.amount ?? null;
        t.row({ line: s.lines.find((x) => x.id === id)?.name ?? id, b: bv, a, v: a == null ? null : bv - a, p: a == null || !bv ? '' : `${(((bv - a) / bv) * 100).toFixed(1)}%`, reason: e?.reason ?? '' });
      }
    }
    const paid = m.advanceTaxPaid;
    t.row({ line: 'Advance tax', b: budget.advanceTax, a: paid, v: paid == null ? null : budget.advanceTax - paid, p: '', reason: m.advanceTaxReason ?? '' });
    t.row({ line: 'Closing headcount', b: budget.headcount, a: m.headcount }, 'bold');
  }
}
