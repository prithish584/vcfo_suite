import { tablesWorkbook, type ExportTable } from '@/lib/exports/table-xlsx';
import { monthLabel } from './format';
import { STAFF_KIND_LABELS, type SalarySplit } from './model';
import { salaryColumns } from './salary-columns';

/**
 * MIS — the salaries sheet in today's layout (one row per person, FTE or Consultant beside the name, an hours block
 * then a cost block per timesheet column). It holds per-person pay, so the export route gives it to the book's manager
 * and the firm-wide admins only, and the Excel report adds it as "Salary detail" only for them. The
 * report itself is `src/lib/mis/report/workbook.ts`.
 */

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

export function salariesTable(splits: SalarySplit[], lineName: (id: string | null) => string, month: string): ExportTable {
  const columns = salaryColumns(splits);
  return {
    sheet: `Salaries ${monthLabel(month)}`,
    columns: ['Employee', 'Type', 'Service line', 'Gross (₹)', 'Timesheet hours', '₹ per hour', ...columns.map((c) => `${c} (h)`), ...columns.map((c) => `${c} (₹)`), 'Not on a client (₹)', 'Flags'],
    rows: splits.map((s) => [
      s.name,
      STAFF_KIND_LABELS[s.kind] ?? STAFF_KIND_LABELS.fte,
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
  // The salaries sheet is read back by row, so its head stays at row 1 (no title block).
  return tablesWorkbook([salariesTable(splits, lineName, month)], { titleBlock: false });
}
