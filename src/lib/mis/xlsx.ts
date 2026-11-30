import { tablesWorkbook, type ExportTable, type TableCell } from '@/lib/exports/table-xlsx';
import { monthLabel } from './format';
import type { MisSnapshot, SalarySplit } from './model';
import { salaryColumns } from './salary-columns';

/**
 * MIS — the Excel downloads (docs/specs/mis/PLAN.md, section 2). The MIS pack is built from a
 * published version's snapshot: summary, P&L by report head, service lines, customers, checks and
 * the accepted CFO notes. The salaries sheet is the grid in today's layout (one row per person, an
 * hours block then a cost block per timesheet column) and holds per-person pay, so the export
 * route gives it to the book's manager and the firm-wide admins only.
 */

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const pctCell = (n: number | null) => (n === null || !Number.isFinite(n) ? null : round(n * 100, 1));

export function misPackTables(s: MisSnapshot): ExportTable[] {
  const st = s.statement;
  const lineName = (id: string | null) => s.serviceLines.find((l) => l.id === id)?.name ?? '';
  const summary: ExportTable = {
    sheet: 'Summary',
    columns: ['Figure', `${monthLabel(s.month)} (₹)`],
    rows: [
      ['Revenue', round(st.revenue)],
      ['Direct cost', round(st.direct)],
      ['Gross contribution', round(st.grossContribution)],
      ['Direct overheads', round(st.directOverheads)],
      ['Corporate overheads', round(st.corporateOverheads)],
      ['EBITDA', round(st.ebitda)],
      ['EBITDA %', pctCell(st.ebitdaPct)],
      ['Other income', round(st.otherIncome)],
      ['Depreciation', round(st.depreciation)],
      ['Interest', round(st.interest)],
      ['PBT', round(st.pbt)],
      ['Tax', round(st.tax)],
      ['PAT', round(st.pat)],
      ['Cash and bank (closing)', round(st.cashClosing)],
    ],
  };
  const pnl: ExportTable = {
    sheet: 'P&L by head',
    columns: ['Report head', 'Type', 'Service line', 'Amount (₹)'],
    rows: st.heads.map((h) => [h.name, h.type, lineName(h.serviceLineId), round(h.amount)]),
  };
  const lineRows: TableCell[][] = st.lines.map((l) => [l.name, round(l.revenue), round(l.direct), round(l.directOverheads), round(l.allocatedOverheads), round(l.ebitda), pctCell(l.ebitdaPct)]);
  if (Math.abs(st.unallocatedOverheads) >= 0.5) lineRows.push(['Corporate OH (not allocated)', null, null, null, round(st.unallocatedOverheads), round(-st.unallocatedOverheads), null]);
  lineRows.push(['Total', round(st.revenue), round(st.direct), round(st.directOverheads), round(st.corporateOverheads), round(st.ebitda), pctCell(st.ebitdaPct)]);
  const lines: ExportTable = { sheet: 'Service lines', columns: ['Service line', 'Revenue', 'Direct cost', 'Direct OH', 'Corporate OH', 'EBITDA', 'EBITDA %'], rows: lineRows };
  const tables = [summary, pnl, lines];
  if (s.salary) {
    tables.push({
      sheet: 'Customers',
      columns: ['Customer', 'Kind', 'Hours', 'Staff cost (₹)'],
      rows: s.salary.customers.map((c) => [c.customer, c.kind, round(c.hours), round(c.cost)]),
    });
  }
  tables.push({ sheet: 'Checks', columns: ['Check', 'Status', 'Detail', 'Note'], rows: s.checks.map((c) => [c.label, c.status, c.detail ?? '', c.note ?? '']) });
  if (s.notes.length) tables.push({ sheet: 'CFO notes', columns: ['Category', 'Flag', 'Note'], rows: s.notes.map((n) => [n.category, n.flag === 'needs_decision' ? 'needs decision' : 'info', n.text]) });
  return tables;
}

export function misPackWorkbook(s: MisSnapshot): Promise<Uint8Array> {
  return tablesWorkbook(misPackTables(s));
}

export function salariesTable(splits: SalarySplit[], lineName: (id: string | null) => string, month: string): ExportTable {
  const columns = salaryColumns(splits);
  return {
    sheet: `Salaries ${monthLabel(month)}`,
    columns: ['Employee', 'Service line', 'Gross (₹)', 'Timesheet hours', '₹ per hour', ...columns.map((c) => `${c} (h)`), ...columns.map((c) => `${c} (₹)`), 'Not on a client (₹)', 'Flags'],
    rows: splits.map((s) => [
      s.name,
      lineName(s.serviceLineId),
      round(s.gross),
      round(s.timesheetHours),
      s.costPerHour === null ? null : round(s.costPerHour),
      ...columns.map((c) => (s.cost[c] && s.costPerHour ? round(s.cost[c] / s.costPerHour) : null)),
      ...columns.map((c) => (s.cost[c] ? round(s.cost[c]) : null)),
      s.unallocated ? round(s.unallocated) : null,
      s.flags.join(', '),
    ]),
  };
}

export function salariesWorkbook(splits: SalarySplit[], lineName: (id: string | null) => string, month: string): Promise<Uint8Array> {
  return tablesWorkbook([salariesTable(splits, lineName, month)]);
}
