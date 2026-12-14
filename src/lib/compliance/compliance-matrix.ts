import {
  filingStatus,
  financialYearForDate,
  financialYearLabel,
  financialYearMonths,
  monthKeyOf,
  parseIsoDate,
  quarterForMonthKey,
  todayIST,
  type FilingRow,
} from '@/lib/compliance/filings';

/**
 * CLIENTS × COMPLIANCES — pure logic for the staff matrix on the Filings page.
 *
 * One row per client and one column per compliance area. A cell is the worst state of that
 * area for that client in the period: every filing filed, something overdue, or the next due
 * day (amber when it is within seven days). The rows come from the scoped register
 * (`/api/filings`, `getFilings` with the caller's `AuthContext`); nothing here widens a row.
 */

/** The eight columns, in their fixed order. */
export const MATRIX_AREAS = ['GST', 'TDS', 'PF', 'ESI', 'PT', 'ROC', 'Income tax', 'Labour'] as const;
export type MatrixArea = (typeof MATRIX_AREAS)[number];

export type MatrixPeriod = 'month' | 'quarter' | 'year';

/** Days ahead that an unfiled filing turns the cell amber (the same window as `FilingsMatrix`). */
export const MATRIX_SOON_DAYS = 7;

type AreaInput = Pick<FilingRow, 'authority' | 'compliance' | 'particular'>;

const TDS_FORM = /\b(TDS|TCS)\b|\bForm 16A?\b|\b(24Q|26Q|27Q|27EQ)\b/i;

/**
 * The matrix column of a filing, from the obligation's authority, compliance area and name.
 * Income tax splits into TDS (TDS and TCS payments, returns and certificates) and the rest.
 * Areas outside the eight (FEMA, RBI, STPI, DGFT, internal tasks) return null.
 */
export function matrixAreaOf(row: AreaInput): MatrixArea | null {
  const auth = row.authority.trim().toUpperCase();
  const area = row.compliance.trim().toLowerCase();
  const name = row.particular;
  if (auth === 'GST' || auth === 'GSTN' || /^gst/.test(area)) return 'GST';
  if (auth === 'EPFO' || /\bE?PF\b|provident fund/i.test(name)) return 'PF';
  if (auth === 'ESIC' || /\bESIC?\b/i.test(name)) return 'ESI';
  if (auth === 'PT' || /professional tax/i.test(name)) return 'PT';
  if (auth === 'MCA' || auth === 'ROC' || /^(companies act|llp act|mca|roc)/.test(area)) return 'ROC';
  if (auth === 'IT' || auth === 'CBDT' || /^(income tax|tds|tcs)/.test(area)) return TDS_FORM.test(name) ? 'TDS' : 'Income tax';
  if (auth === 'LABOUR' || /^labou?r/.test(area)) return 'Labour';
  return null;
}

/** The month keys (`YYYY-MM`) of the period that holds today (IST): the month, its FY quarter, or its FY. */
export function periodMonthKeys(period: MatrixPeriod, now: Date): string[] {
  const today = todayIST(now);
  const month = today.slice(0, 7);
  if (period === 'month') return [month];
  const fy = financialYearForDate(new Date(`${today}T00:00:00Z`)).startYear;
  if (period === 'quarter') return quarterForMonthKey(month, fy)?.monthKeys ?? [month];
  return financialYearMonths(fy).map((m) => m.key);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The words after "Clients × compliances ·": "December", "Q3 Oct–Dec" or "FY 2026-27". */
export function periodTitle(period: MatrixPeriod, now: Date): string {
  const today = todayIST(now);
  const month = today.slice(0, 7);
  const fy = financialYearForDate(new Date(`${today}T00:00:00Z`)).startYear;
  if (period === 'month') return MONTHS[Number(month.slice(5, 7)) - 1]!;
  if (period === 'quarter') {
    const q = quarterForMonthKey(month, fy);
    return q ? `${q.label} ${q.rangeLabel.replace(/\s+\d{4}$/, '')}` : MONTHS[Number(month.slice(5, 7)) - 1]!;
  }
  return financialYearLabel(fy);
}

export type MatrixCellState = 'filed' | 'late' | 'soon' | 'upcoming';

export interface MatrixCell {
  state: MatrixCellState;
  /** Day of the month of the next unfiled due date; null when filed or overdue. */
  day: number | null;
  /** The next unfiled due date (ISO), or null when every filing is filed. */
  nextDue: string | null;
  /** The filings behind the cell, by due date. */
  rows: FilingRow[];
}

/**
 * The worst state of one client's filings in one area: overdue beats everything, then the next
 * unfiled due date (amber within seven days, grey later); a cell is filed only when every filing is.
 * Returns null for no filings, which the matrix draws as "not applicable".
 */
export function cellState(rows: FilingRow[], now: Date): MatrixCell | null {
  if (rows.length === 0) return null;
  const sorted = [...rows].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.particular.localeCompare(b.particular));
  const open = sorted.filter((r) => filingStatus(r, now) !== 'filed');
  if (open.length === 0) return { state: 'filed', day: null, nextDue: null, rows: sorted };
  if (open.some((r) => filingStatus(r, now) === 'overdue')) return { state: 'late', day: null, nextDue: open[0]!.dueDate.slice(0, 10), rows: sorted };
  const next = open[0]!.dueDate.slice(0, 10);
  const due = parseIsoDate(next);
  const today = parseIsoDate(todayIST(now));
  const days = due && today ? Math.round((due.getTime() - today.getTime()) / 86_400_000) : Number.POSITIVE_INFINITY;
  return { state: days <= MATRIX_SOON_DAYS ? 'soon' : 'upcoming', day: due ? due.getUTCDate() : null, nextDue: next, rows: sorted };
}

export interface MatrixRow {
  engagementId: string;
  companyName: string;
  cells: Map<MatrixArea, MatrixCell>;
}

export interface ComplianceMatrixData {
  /** The areas with at least one filing in the period, in the fixed order. */
  areas: MatrixArea[];
  /** One row per client with a filing in the period, by name. */
  rows: MatrixRow[];
}

/** Build the matrix for the period that holds today from the scoped register rows. */
export function buildComplianceMatrix(rows: FilingRow[], period: MatrixPeriod, now: Date): ComplianceMatrixData {
  const keys = new Set(periodMonthKeys(period, now));
  const byClient = new Map<string, { name: string; areas: Map<MatrixArea, FilingRow[]> }>();
  const used = new Set<MatrixArea>();
  for (const row of rows) {
    if (!keys.has(monthKeyOf(row.dueDate) ?? '')) continue;
    const area = matrixAreaOf(row);
    if (!area) continue;
    used.add(area);
    const client = byClient.get(row.engagementId) ?? { name: row.companyName, areas: new Map<MatrixArea, FilingRow[]>() };
    const list = client.areas.get(area) ?? [];
    list.push(row);
    client.areas.set(area, list);
    byClient.set(row.engagementId, client);
  }
  const out: MatrixRow[] = [];
  for (const [engagementId, client] of byClient) {
    const cells = new Map<MatrixArea, MatrixCell>();
    for (const [area, list] of client.areas) {
      const cell = cellState(list, now);
      if (cell) cells.set(area, cell);
    }
    out.push({ engagementId, companyName: client.name, cells });
  }
  out.sort((a, b) => a.companyName.localeCompare(b.companyName));
  return { areas: MATRIX_AREAS.filter((a) => used.has(a)), rows: out };
}
