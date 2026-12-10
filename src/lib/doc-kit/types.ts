import type { Tone } from './status';

/** A value a table cell can hold. Dates may be a `Date` or an ISO `YYYY-MM-DD` string. */
export type CellValue = string | number | Date | null | undefined;

/** How a column's values are shown, in the PDF, the Excel and the CSV alike. */
export type ColumnKind = 'money' | 'number' | 'pct' | 'date' | 'text' | 'status';

/** One table column, shared by the PDF table and the Excel sheet. */
export type DocColumn = {
  /** The key of the value in each row's cells. */
  key: string;
  /** The column heading. */
  label: string;
  /** The column's relative share of the PDF table's width (default 1). Excel sizes its columns from the content. */
  width?: number;
  /** Default: right for money, number and pct; left otherwise. */
  align?: 'left' | 'right' | 'center';
  /** Default `text`. */
  kind?: ColumnKind;
};

/** A row's values by column key. */
export type DocCells = Record<string, CellValue>;

/** Who and what a document is about, shown in its header. */
export type DocPeriod = {
  /** The big line of the period block, such as "November 2026". */
  label: string;
  /** Smaller lines under it, such as "Period: 1-Nov-26 to 30-Nov-26". */
  lines?: string[];
  /** The published version number, shown as "Version v3". */
  version?: number | string | null;
};

export type DocMeta = {
  title: string;
  client?: string;
  subtitle?: string;
  period?: DocPeriod;
};

/** A KPI tile. `trend` draws the arrow; `tone` colours the change line (default: up green, down red). */
export type KpiData = {
  label: string;
  value: string;
  change?: string;
  trend?: 'up' | 'down' | 'flat';
  tone?: Tone;
  /** One or two letters or digits for the orange circle, such as "₹" or "%" (Roboto has no check marks or symbols). Default: a white dot. */
  icon?: string;
  /** Print the value in red (a loss). */
  negative?: boolean;
};

export type KeyValueItem = { label: string; value: string };
