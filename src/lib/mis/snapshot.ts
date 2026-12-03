import { mergeClients, type SalesInput } from "./clients";
import { addEorCosts, summariseSalaries, type ColumnSetup } from "./customers";
import { computeKpis } from "./kpis";
import { clientRows, orgPnl } from "./sections";
import { buildYtd, type YtdPart } from "./ytd";
import type {
  Check,
  LedgerMap,
  MisSnapshot,
  NoteCategory,
  NoteFlag,
  OhAllocation,
  ReportHead,
  SalarySplit,
  ServiceLine,
  Statement,
  TbLine,
  TimesheetRow,
} from "./model";
import { buildChecks } from "./statement/checks";
import { computeStatement } from "./statement/compute";
import { matchTimesheet, type MasterEmployee } from "./timesheet/match";
import { splitSalaries, type PreviousMonth } from "./timesheet/split";
import type { EorClient } from "./timesheet/parse-pay-register";

/**
 * MIS — puts one month together from what the book holds: the applied trial balance and timesheet,
 * the set-up and the employee master (docs/specs/mis/PLAN.md, sections 1 and 2). Pure. The draft
 * dashboard calls it on every read; publishing freezes its `snapshot`.
 */

export type DraftInput = {
  orgName: string;
  /** YYYY-MM. */
  month: string;
  currency: string;
  serviceLines: ServiceLine[];
  heads: ReportHead[];
  ledgerMap: LedgerMap;
  ohAllocation: OhAllocation;
  /** The book's hidden views (MisSettings.hiddenViews), copied onto the snapshot. */
  hiddenViews?: MisSnapshot['hiddenViews'];
  dashboardStyle?: MisSnapshot['dashboardStyle'];
  tb: {
    lines: TbLine[];
    periodText: string | null;
    debit: number;
    credit: number;
  } | null;
  /** `eor`: the pay register's EOR staff per client, charged in full to that client. */
  timesheet: { rows: TimesheetRow[]; columns: string[]; eor?: EorClient[] } | null;
  /** The month's applied sales file (Tally sales register or Zoho sales export), for client revenue. */
  sales?: SalesInput | null;
  master: Array<MasterEmployee & { serviceLineId: string | null }>;
  columnSetup: ColumnSetup[];
  /** Employee id → last month's hours and cost per hour, for the copied-timesheet and spike flags. */
  previousSalary?: Map<string, PreviousMonth>;
  /**
   * The earlier months of the financial year that have figures (published version, else draft), for
   * YTD. Without it (a draft built only to feed another month's YTD) the snapshot has no YTD.
   */
  priorMonths?: YtdPart[];
  /** Last month's published statement, for the KPI deltas. */
  previousStatement: Statement | null;
  tallyNetProfit: number | null;
  checkNotes: Record<string, string>;
  acceptedNotes: Array<{
    category: NoteCategory;
    flag: NoteFlag;
    text: string;
  }>;
};

export type Draft = {
  snapshot: MisSnapshot;
  publishable: boolean;
  /** Per-employee split, for the Salaries tab. Empty without a timesheet. */
  splits: SalarySplit[];
  /** Timesheet rows nobody in the master fits, and client columns not set up yet. */
  unmatched: TimesheetRow[];
  newColumns: string[];
};

/** Report heads whose ledgers are salary, for the entomo reconcile: an expense head named for salaries or employee cost. */
export function isSalaryHead(h: ReportHead): boolean {
  return (
    (h.type === "direct" || h.type === "overhead") &&
    /(salar|employee\s*cost|staff\s*cost|wages|payroll)/i.test(h.name)
  );
}

export function assembleDraft(input: DraftInput): Draft {
  const statement = input.tb
    ? computeStatement({
        lines: input.tb.lines,
        heads: input.heads,
        serviceLines: input.serviceLines,
        ledgerMap: input.ledgerMap,
        ohAllocation: input.ohAllocation,
      })
    : null;

  let splits: SalarySplit[] = [];
  let unmatched: TimesheetRow[] = [];
  let newColumns: string[] = [];
  let salary: MisSnapshot["salary"] = null;
  if (input.timesheet) {
    const match = matchTimesheet(
      input.timesheet.rows,
      input.master,
      input.timesheet.columns,
      input.columnSetup.map((c) =>
        c.name.toLowerCase().replace(/\s+/g, " ").trim(),
      ),
    );
    unmatched = [...match.unmatched, ...match.ambiguous];
    newColumns = match.newColumns;
    const byId = new Map(input.master.map((m) => [m.id, m]));
    splits = splitSalaries(
      input.timesheet.rows,
      (r) => {
        const id = match.matched.get(r.sourceRow);
        const m = id ? byId.get(id) : undefined;
        return m
          ? { id: m.id, name: m.name, serviceLineId: m.serviceLineId }
          : null;
      },
      (id) => input.previousSalary?.get(id),
    );
    salary = addEorCosts(summariseSalaries(splits, input.columnSetup), input.timesheet.eor);
  }

  const ledgerSalary =
    statement && input.heads.some(isSalaryHead)
      ? statement.heads
          .filter((h) =>
            input.heads.some((x) => x.id === h.headId && isSalaryHead(x)),
          )
          .reduce((s, h) => s + h.amount, 0)
      : null;
  const { checks, publishable } = buildChecks({
    tb: input.tb
      ? {
          ledgers: input.tb.lines.length,
          debit: input.tb.debit,
          credit: input.tb.credit,
        }
      : null,
    statement,
    serviceLines: input.serviceLines,
    ohAllocation: input.ohAllocation,
    tallyNetProfit: input.tallyNetProfit,
    salary: salary
      ? {
          entomoGross: salary.gross + (salary.eor?.gross ?? 0),
          eorGross: salary.eor?.gross ?? 0,
          consultantGross: splits
            .filter((s) => s.kind === "consultant")
            .reduce((t, s) => t + s.gross, 0),
          ledgerSalary,
          unmatchedEmployees: unmatched.length,
        }
      : null,
    notes: input.checkNotes,
  });

  const empty: Statement = {
    revenue: 0,
    direct: 0,
    grossContribution: 0,
    directOverheads: 0,
    corporateOverheads: 0,
    unallocatedOverheads: 0,
    ebitda: 0,
    ebitdaPct: null,
    otherIncome: 0,
    depreciation: 0,
    interest: 0,
    pbt: 0,
    tax: 0,
    pat: 0,
    cashClosing: 0,
    heads: [],
    lines: [],
    unmapped: [],
  };
  const s = statement ?? empty;
  const snapshot: MisSnapshot = {
    orgName: input.orgName,
    month: input.month,
    periodText: input.tb?.periodText ?? null,
    currency: input.currency,
    serviceLines: input.serviceLines,
    statement: s,
    kpis: computeKpis(s, input.previousStatement),
    salary,
    checks: checks as Check[],
    notes: input.acceptedNotes,
    clients: mergeClients(input.sales ?? null, salary),
    previousPnl: input.previousStatement ? orgPnl(input.previousStatement) : null,
    ...(input.hiddenViews && Object.values(input.hiddenViews).some((v) => v?.length) ? { hiddenViews: input.hiddenViews } : {}),
    ...(input.dashboardStyle ? { dashboardStyle: input.dashboardStyle } : {}),
  };
  if (input.priorMonths) {
    const own: YtdPart[] = statement ? [{ month: input.month, statement: s, clients: clientRows(snapshot) }] : [];
    snapshot.ytd = buildYtd(input.month, [...input.priorMonths, ...own]);
  }
  return { snapshot, publishable, splits, unmatched, newColumns };
}
