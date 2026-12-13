import type { ImportIssue } from '@/lib/statutory-calendar/parse';

/**
 * Shapes of the onboarding tracker import (plan M3). The firm's monthly compliance tracker is an
 * Excel workbook with one sheet per month and the columns S.No, Act/Compliance, Forms, Due Date,
 * Filed Date and Remarks. `parse.ts` reads it into rows, `aliases.ts` says which obligation each row
 * is, and `resolve.ts` turns the rows into one outcome each, ready for the preview and the publish.
 *
 * Everything here is pure: no database, no network. The strings match migration
 * 0081_client_onboarding (`compliance_import_rows` and `compliance_import_aliases`).
 */

/** A problem with the workbook, a sheet or a row. `row` is the 1-based Excel row, 0 for a whole sheet. */
export interface TrackerIssue extends ImportIssue {
  /** The sheet name, or null when the problem is with the file itself. */
  sheet: string | null;
}

/** The order the numbers of a typed date such as "05-07-2026" are read in, decided once per sheet. */
export type DateOrder = 'dmy' | 'mdy';

export type TrackerSheetStatus = 'read' | 'hidden' | 'no_period' | 'no_header' | 'empty';

export interface TrackerSheet {
  name: string;
  /** 0-based position in the workbook. Sheets are often out of order, so this is not the period. */
  index: number;
  status: TrackerSheetStatus;
  /** The month the sheet's work is for, "2026-04", from the sheet name (or its title when the name has none). */
  period: string | null;
  /** The month the title row names ("Compliances for the month of April 2026"), when there is one. */
  titlePeriod: string | null;
  headerRow: number | null;
  dateOrder: DateOrder;
  rowCount: number;
}

/** One data row of one sheet, as the sheet gives it. */
export interface TrackerRow {
  sheet: string;
  sheetIndex: number;
  /** The sheet's month, "2026-04". Sheet M holds the work for period M, which is mostly due in M+1. */
  period: string;
  rowNumber: number;
  /** The Act/Compliance text, carried down from a merged cell above when the row's own cell is part of it. */
  act: string;
  form: string;
  /** The heading row the row sits under, such as "Labour Registers", or null. */
  section: string | null;
  dueRaw: string;
  dueOn: string | null;
  /** Why the due date could not be read, when `dueRaw` is not empty and `dueOn` is null. */
  dueError: string | null;
  filedRaw: string;
  filedOn: string | null;
  filedError: string | null;
  remarks: string;
  /** The row is hidden in Excel. It is still read: hidden rows are usually carried-over filings. */
  hidden: boolean;
}

export interface ParsedTracker {
  sheets: TrackerSheet[];
  rows: TrackerRow[];
  /** Problems that stop the import: the file is not a workbook, or no sheet could be read. */
  errors: TrackerIssue[];
  /** Problems a person should look at; the import still goes ahead. */
  warnings: TrackerIssue[];
}

/** Where an alias sends a row. Stored firm-wide in `compliance_import_aliases.target`. */
export type AliasTargetKind = 'obligation' | 'activity' | 'ignore';

/**
 * A firm alias as stored in `compliance_import_aliases`: (act key, form key) to a target. The keys
 * are normalised with `normaliseAliasKey`; `*` in either key matches any text.
 */
export interface AliasRecord {
  actKey: string;
  formKey: string;
  target: AliasTargetKind;
  obligationId?: string | null;
  activityKey?: string | null;
}

/** The answer an alias lookup gives for one row. */
export type AliasMatch =
  | {
      kind: 'obligation';
      /** A catalogue id, or a family id (`it-advance-tax`, `mca-msme-1`) that resolve.ts narrows by period. */
      obligationId: string;
      source: 'firm' | 'default';
      rule: string;
      /** Rows of one sheet that land on the same key merge into one (the labour registers block). */
      collapse: boolean;
      note: string | null;
    }
  | { kind: 'activity'; activityKey: string; source: 'firm' | 'default'; rule: string; collapse: boolean; note: string | null }
  | { kind: 'ignore'; source: 'firm' | 'default'; rule: string; note: string | null }
  | { kind: 'none'; source: 'default'; rule: string; note: string };

/** The outcome of one import row. Matches `compliance_import_rows.outcome`. */
export type ImportRowOutcome =
  | 'matched'
  | 'filed'
  | 'already_filed'
  | 'conflict'
  | 'unmapped'
  | 'ignored'
  | 'before_start'
  | 'history'
  | 'invalid_date'
  | 'duplicate'
  | 'error';

/** How a filing's period key is formed: see `src/lib/compliance/period-key.ts`. */
export type PeriodShape = 'month' | 'quarter' | 'half' | 'fy-end' | 'due-fy';

/** A calendar row the resolver may check the tracker against (the preview has them; the dry run does not). */
export interface InstanceForMatch {
  id: string;
  key: string;
  status: string;
  filedOn: string | null;
}

/** One resolved row: the columns of `compliance_import_rows`, plus what the preview shows. */
export interface ResolvedTrackerRow {
  sheet: string;
  rowNumber: number;
  period: string;
  act: string;
  form: string;
  section: string | null;
  dueRaw: string;
  dueOn: string | null;
  filedRaw: string;
  filedOn: string | null;
  remarks: string;
  hidden: boolean;
  obligationId: string | null;
  activityKey: string | null;
  periodKey: string | null;
  instanceId: string | null;
  outcome: ImportRowOutcome;
  message: string | null;
  /** The alias rule that mapped the row, for the preview ("default: gst-gstr-3b"). */
  aliasRule: string | null;
  aliasSource: 'firm' | 'default' | null;
  /** For a duplicate or a collapsed row, the row that carries the result. */
  keptRow: { sheet: string; rowNumber: number } | null;
}

export interface TrackerSummarySheet {
  sheet: string;
  period: string | null;
  status: TrackerSheetStatus;
  rows: number;
  counts: Partial<Record<ImportRowOutcome, number>>;
  /** Kept obligation rows with a filed date: the filings a publish would mark filed. Activity rows are not counted. */
  withFiledDate: number;
}

export interface TrackerSummary {
  trackFrom: string;
  sheets: TrackerSummarySheet[];
  totals: Partial<Record<ImportRowOutcome, number>> & { rows: number; withFiledDate: number };
  /** Distinct (act, form) pairs that no alias covers, for the mapping screen. */
  unmapped: { actKey: string; formKey: string; act: string; form: string; rows: number }[];
}

export interface ResolvedTracker {
  rows: ResolvedTrackerRow[];
  summary: TrackerSummary;
}
