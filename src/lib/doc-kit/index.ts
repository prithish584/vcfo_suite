/**
 * SBC Document Kit — the shared design system for every generated document.
 *
 * - `@/lib/doc-kit`          tokens, formatting, status tones, CSV, row helpers, shared types
 * - `@/lib/doc-kit/pdf`      react-pdf parts and the four templates (dashboard, list, statement, brief)
 * - `@/lib/doc-kit/xlsx`     exceljs helpers and `buildListWorkbook`
 */
export { CSV_BOM, CSV_MIME, toCsv, unguardCsvCell, type CsvCell, type CsvOptions } from './csv';
export { date, DASH, formatCell, isNegative, money, number, pct, preparedOnIST } from './format';
export { alignOf, labelled, toTableRows, type RowGroup, type TableRow } from './rows';
export { statusTone, toneColor, toneSoft, type Tone } from './status';
export { A4, bare, COLOR, FONT_FAMILY, PREPARED_WITH, REPORT_SERIES_HEX, SBC_SERIES_HEX, TYPE, type ColorName } from './tokens';
export type { CellValue, ColumnKind, DocCells, DocColumn, DocMeta, DocPeriod, KeyValueItem, KpiData } from './types';
