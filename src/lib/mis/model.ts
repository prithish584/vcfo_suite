/**
 * MIS — the shared types (docs/specs/mis/PLAN.md).
 *
 * One MIS "book" holds one client organisation's monthly management report: a Tally trial balance
 * mapped to report heads and service lines, the salary split from the entomo (HRAPP) timesheet
 * export, the CFO notes, and the versions that were published and emailed.
 *
 * Everything in this file is plain data. The calculations live beside it in `statement/`,
 * `timesheet/` and `notes/`; the database tables are in `src/db/schema-mis.ts`.
 */

import type { MisYtd } from './ytd';

/** The kind of a report head. The names follow the pilot client's MIS workbook's "Type" column. */
export const HEAD_TYPES = [
  'revenue',
  'direct',
  'overhead',
  'other_income',
  'depreciation',
  'interest',
  'tax',
  'cash',
  'not_in_mis',
] as const;
export type HeadType = (typeof HEAD_TYPES)[number];

/** The workbook's wording for each type, used when reading a legacy mapping sheet and in exports. */
export const HEAD_TYPE_LABEL: Record<HeadType, string> = {
  revenue: 'Revenue',
  direct: 'Direct Cost',
  overhead: 'Overhead',
  other_income: 'Other Income',
  depreciation: 'Depreciation',
  interest: 'Interest',
  tax: 'Tax',
  cash: 'Cash & Bank',
  not_in_mis: 'Not in MIS',
};

/**
 * A service line is either a line that earns revenue (TA, BSS, Workspace …) or an overhead pool
 * ("Corporate"). Overheads mapped to a pool are spread over the lines by the month's allocation
 * percentages, or shown as "Unallocated Corporate OH" when no percentages are set.
 */
export type ServiceLineKind = 'line' | 'overhead_pool';

export type ServiceLine = { id: string; code: string; name: string; kind: ServiceLineKind; sort: number };

export type ReportHead = { id: string; name: string; type: HeadType; serviceLineId: string | null; sort: number };

/** One ledger of a trial balance, as Tally exported it, with the two signed amounts the MIS uses. */
export type TbLine = {
  ledger: string;
  opening: number;
  debit: number;
  credit: number;
  closing: number;
  /** Debit − credit for the period: positive for a debit (an expense), negative for a credit. */
  monthAmount: number;
  /** The closing balance signed Dr+ / Cr−, worked out the way the pilot workbook does. */
  closingSigned: number;
};

/** Ledger name (lower case, trimmed, spaces collapsed) → report head id. */
export type LedgerMap = Record<string, string>;

/** Service line id → share of the corporate overhead pool, 0..1. Empty means "Not allocated". */
export type OhAllocation = Record<string, number>;

export type HeadTotal = {
  headId: string;
  name: string;
  type: HeadType;
  serviceLineId: string | null;
  /** In the natural sign of the head: revenue and income positive, costs positive. */
  amount: number;
};

export type LineRow = {
  serviceLineId: string;
  code: string;
  name: string;
  revenue: number;
  direct: number;
  directOverheads: number;
  allocatedOverheads: number;
  ebitda: number;
  /** EBITDA ÷ revenue, or null when the line had no revenue. */
  ebitdaPct: number | null;
};

export type Statement = {
  revenue: number;
  direct: number;
  grossContribution: number;
  /** Overheads charged to a revenue line. */
  directOverheads: number;
  /** Overheads charged to an overhead pool (Corporate). */
  corporateOverheads: number;
  /** The part of the pool no line took: the pool when nothing is allocated. */
  unallocatedOverheads: number;
  ebitda: number;
  ebitdaPct: number | null;
  otherIncome: number;
  depreciation: number;
  interest: number;
  pbt: number;
  tax: number;
  pat: number;
  cashClosing: number;
  heads: HeadTotal[];
  lines: LineRow[];
  /** Ledgers that carry an amount and have no report head yet. */
  unmapped: Array<{ ledger: string; monthAmount: number; closingSigned: number }>;
};

export type CheckStatus = 'ok' | 'fail' | 'warn' | 'noted';

export type Check = {
  code: string;
  label: string;
  status: CheckStatus;
  detail?: string;
  note?: string;
};

/* ------------------------------------------------------------------------------------------ */
/* Salaries (entomo / HRAPP timesheet export)                                                  */
/* ------------------------------------------------------------------------------------------ */

export type TimesheetColumnKind = 'customer' | 'internal' | 'presales';

/** How a person is paid: a salaried employee (shown as "FTE") or a consultant paid a fee. */
export type StaffKind = 'fte' | 'consultant';
export const STAFF_KIND_LABELS: Record<StaffKind, string> = { fte: 'FTE', consultant: 'Consultant' };

/** One row of the entomo sheet, before it is matched to the employee master. */
export type TimesheetRow = {
  /** The stored row's id, once it is saved, so the row can be edited in the app. */
  rowId?: string;
  /** Left out by files that do not say; read as `fte`. */
  kind?: StaffKind;
  /** True once a person changed the row in the app after the upload. */
  edited?: boolean;
  sourceRow: number;
  rawCode: string | null;
  rawName: string;
  gross: number | null;
  timesheetHours: number | null;
  /** Column name exactly as in the sheet → hours. Only non-zero cells are kept. */
  hours: Record<string, number>;
};

export type SalaryFlag =
  | 'hours_mismatch'
  | 'no_gross'
  | 'unpaid_hours'
  | 'copied_hours'
  | 'cost_spike'
  | 'unmatched';

/** One employee's split for the month. Amounts are rupees, rounded to the paisa. */
export type SalarySplit = {
  /** The stored timesheet row this split came from, for editing it; null when it is not stored. */
  rowId: string | null;
  kind: StaffKind;
  /** True once a person changed the row in the app after the upload. */
  edited: boolean;
  employeeId: string | null;
  name: string;
  serviceLineId: string | null;
  gross: number;
  timesheetHours: number;
  bookedHours: number;
  costPerHour: number | null;
  /** Column name → cost. */
  cost: Record<string, number>;
  /** Gross that no column took (no hours, or hours that do not add up). */
  unallocated: number;
  flags: SalaryFlag[];
};

export type CustomerCost = {
  customer: string;
  kind: TimesheetColumnKind;
  hours: number;
  cost: number;
  /** Service line id → cost. */
  byLine: Record<string, number>;
};

export type SalarySummary = {
  employees: number;
  gross: number;
  hours: number;
  billableHours: number;
  unallocated: number;
  customers: CustomerCost[];
  /** Service line id → gross. */
  byLine: Record<string, number>;
  /**
   * The pay register's EOR staff (owner, 3 Dec 2026): people and gross pay, already added to their
   * clients in `customers`. Not in `gross`, `employees` or the per-person split. Absent without an EOR tab.
   */
  eor?: { people: number; gross: number };
};

/* ------------------------------------------------------------------------------------------ */
/* Published month                                                                             */
/* ------------------------------------------------------------------------------------------ */

export type NoteCategory = 'margin' | 'lines' | 'customers' | 'salaries' | 'cash' | 'checks' | 'tax' | 'other';
export type NoteFlag = 'info' | 'needs_decision';

export type Kpis = {
  revenue: number;
  ebitda: number;
  ebitdaPct: number | null;
  pat: number;
  cashClosing: number;
  /** Same figures for the month before, when it was published or can be computed. */
  previous: { revenue: number; ebitda: number; ebitdaPct: number | null; pat: number; cashClosing: number } | null;
};

/** What a version freezes. The page, the email and the Excel pack all read this one shape. */
export type MisSnapshot = {
  orgName: string;
  /** YYYY-MM. */
  month: string;
  periodText: string | null;
  currency: string;
  serviceLines: ServiceLine[];
  statement: Statement;
  kpis: Kpis;
  salary: SalarySummary | null;
  checks: Check[];
  notes: Array<{ category: NoteCategory; flag: NoteFlag; text: string }>;
  /**
   * Client level revenue (owner, 1 Dec 2026): each client's revenue from the month's sales file
   * (a Tally sales register or a Zoho Books "Sales by Customer" export), set beside the hours and
   * staff cost the entomo split gives it. Absent on versions published before it existed, and null
   * when the month has neither a sales file nor a timesheet.
   */
  clients?: ClientRevenue | null;
  /** Last month's P&L headlines, for the "vs last month" column; absent on older versions and in a book's first month. */
  previousPnl?: OrgPnl | null;
  /**
   * The financial year so far, April to this month (owner, 2 Dec 2026). Absent on versions
   * published before it existed; the YTD columns then show a dash.
   */
  ytd?: MisYtd | null;
  /** The book's hidden views when this month was put together (MisSettings.hiddenViews); absent = none. */
  hiddenViews?: MisSettings['hiddenViews'];
  /** The book's dashboard look when this month was put together (MisSettings.dashboardStyle). */
  dashboardStyle?: MisSettings['dashboardStyle'];
  /**
   * Where the month stands under the month close (owner, 7 Dec 2026, `src/lib/mis/close.ts`): a
   * draft while the month runs, open until the 5th of the next month, then closed. Set only on the
   * report the exports draw; absent on versions and on months before the rule.
   */
  report?: MisReportStatus;
  /** Last month's changes made after its close, shown as "Late entries for <month>" in the exports. */
  lateEntries?: MisLateEntries | null;
};

/** Pure-data twins of `src/lib/mis/close.ts`, kept here so the snapshot type has no imports. */
export type MisReportState = 'draft' | 'open' | 'closed';
export type MisReportStatus = {
  state: MisReportState;
  /** ISO time of the close: 11:59 pm IST on the 5th of the next month. */
  closesAt: string;
  /** Late entries of this month that an admin approved into its report. */
  approved: number;
};
export type LateItemKind = 'head' | 'client_revenue' | 'client_cost';
export type LateItem = {
  /** `head:<headId>`, `client_revenue:<party key>` or `client_cost:<party key>`. */
  key: string;
  kind: LateItemKind;
  label: string;
  /** "Overhead", "Client revenue" …, for grouping. */
  group: string;
  /** The amount in the closed report, and now. */
  before: number;
  after: number;
  change: number;
  /** For a head: what `statementFromHeads` needs to place it. */
  head?: { type: HeadType; serviceLineId: string | null };
};
export type MisLateEntries = {
  /** YYYY-MM of the month the entries belong to. */
  month: string;
  closedAt: string;
  items: LateItem[];
  /** Net effect on that month's EBITDA and PAT, had they been in. */
  ebitda: number;
  pat: number;
};

/** True for the branded SBC look, which every book uses unless it chose the standard one (owner, 7 Dec 2026). */
export function sbcLook(s: { dashboardStyle?: MisSettings['dashboardStyle'] } | null | undefined): boolean {
  return s?.dashboardStyle !== 'standard';
}

/** The organisation's P&L headlines (src/lib/mis/sections.ts, `orgPnl`). */
export type OrgPnl = { revenue: number; direct: number; overheads: number; ebitda: number; otherIncome: number; depInt: number; tax: number; pat: number };

/** Where a month's client revenue came from. */
export type RevenueSource = 'tally' | 'zoho';

/** One client in the client level section. A side the month has no file for is null. */
export type ClientRow = {
  customer: string;
  /** Revenue without GST from the sales file, or null when there is no sales file or the client is not in it. */
  revenue: number | null;
  /** Hours and staff cost from the entomo split, or null when the client has no timesheet time. */
  hours: number | null;
  cost: number | null;
  /** revenue − cost, when both are known. */
  margin: number | null;
};

export type ClientRevenue = {
  /** null when the month has no sales file, so only hours and staff cost are known. */
  source: RevenueSource | null;
  /** Total revenue in the sales file, or null without one. */
  revenue: number | null;
  /** Clients, highest revenue first (highest staff cost first without a sales file). */
  rows: ClientRow[];
};

export type MisSettings = {
  /** Days-to-collect target, shown on the dashboard when receivables are linked. */
  dsoTargetDays?: number;
  /** The working day of the month by which books should close. */
  closeDayTarget?: number;
  /** Net profit typed in from Tally, per month (YYYY-MM → amount), for the cross-check. */
  tallyNetProfit?: Record<string, number>;
  /** Service line code → share of the corporate pool, used for a month with no % of its own. */
  defaultOhAllocation?: Record<string, number>;
  /** Show amounts in rupees, lakhs or crores. */
  amountsIn?: 'rupees' | 'lakhs' | 'crores';
  /**
   * The client's Zoho Books organisation on the firm's Zoho connection, for "Sync from Zoho" of the
   * month's client revenue. The name is kept as it was when chosen, in case the organisation later
   * drops out of the firm's discovered list.
   */
  zohoBooks?: { orgId: string; name: string };
  /**
   * Views this book leaves out of every section menu, the PDF and the Excel (owner, 3 Dec 2026: the
   * trial changes are tried on the demo books first), e.g. `{ org: ['contribution'] }`.
   */
  hiddenViews?: Partial<Record<'org' | 'clients' | 'lines', string[]>>;
  /**
   * The dashboard's look. The branded SBC style was tried on the demo books (3 Dec 2026) and is every
   * book's look from 7 Dec 2026 (owner), so absent = 'sbc'; 'standard' keeps the older look.
   */
  dashboardStyle?: 'sbc' | 'standard';
  /** The MIS email as this client's senders last saved it (owner, 10 Dec 2026); absent = the default email. */
  emailTemplate?: MisEmailTemplate;
};

/** A figure the MIS email can show in its tiles. The amounts always come from the month's snapshot. */
export type MisEmailFigure = 'revenue' | 'ebitda' | 'ebitdaPct' | 'pat' | 'cash';

/**
 * What a sender may change in the MIS email and save for the client's next months (owner, 10 Dec 2026).
 * Text is the sender's own; figures can be shown or hidden but never typed over.
 */
export type MisEmailTemplate = {
  /** A line above the title, e.g. "Dear Acme team,". Empty = none. */
  greeting?: string;
  /** The closing lines under the buttons, e.g. "Regards,\nPriya Raman". Empty = none. */
  signOff?: string;
  /** One to four tiles, in this order. Absent = Revenue, EBITDA and PAT. */
  figures?: MisEmailFigure[];
  /** The change on last month under each tile. Absent = shown. */
  showChange?: boolean;
  /** The headline sentence under the client's name. Absent = shown. */
  showHeadline?: boolean;
  /** The Good, Average and Bad count of clients. Absent = hidden. */
  showHealth?: boolean;
};

export type EmailRecipient = { email: string; name?: string };

/** Ledger names are matched without case and with spaces collapsed, as the workbook's TRIM did. */
export function ledgerKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** "2026-04-01" or a Date → "2026-04". */
export function monthKey(d: string | Date): string {
  const s = typeof d === 'string' ? d : d.toISOString();
  return s.slice(0, 7);
}

/** Rounds to the paisa, so sums of many cells stay comparable with the workbook's. */
export function paise(n: number): number {
  return Math.round(n * 100) / 100;
}
