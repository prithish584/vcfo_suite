import type ExcelJS from 'exceljs';
import type { CellRange, SwitchType } from './charts';

/**
 * MIS report — the cells behind a switchable chart (owner, 3 Dec 2026: every chart has a "Chart type"
 * dropdown that redraws it as a Donut, Pie, Bar, Column, Line or Area, without macros).
 *
 * For one chart this writes, at `at` (hidden columns), one block of helper cells per type: the
 * category labels, blank unless that type is picked, and per series the values, `#N/A` unless that
 * type is picked, so only the picked layer of the stacked charts draws anything. The rules:
 * - Donut and Pie take only the positive values (`IF(v>0, v, NA())`), never absolute values, since a
 *   slice cannot be negative; Bar, Column, Line and Area take the signed figures.
 * - Pie takes the first series only; Donut draws every series as its own ring.
 * - Each formula caches the figure it gives for `chosen`, so a program that does not recalculate
 *   (and the tests) sees the picked type.
 */

export type SwitchHelperInput = {
  /** The sheet's name, for the ranges returned. */
  sheet: string;
  /** The dropdown cell, as an absolute reference on the same sheet, e.g. `$R$12`. */
  typeCell: string;
  /** The type picked when the file is written. */
  chosen: SwitchType;
  /** Per point, the absolute reference of its label cell. */
  labelCells: string[];
  /** Per series, per point, the absolute reference of its value cell. */
  valueCells: string[][];
  /** The labels and values those cells hold now (null where a value is #N/A or missing). */
  cached: { labels: string[]; values: Array<Array<number | null>> };
  /** The top-left cell of the helper block (1-based), in columns that are hidden. */
  at: { col: number; row: number };
};

export type SwitchHelpers = {
  categoriesRef: Record<SwitchType, CellRange>;
  /** Per series, per type, the helper range of its values. */
  valuesRef: Array<Record<SwitchType, CellRange>>;
  /** How many columns the block takes, so the next block can start after it. */
  width: number;
};

/** Writes the helper cells of one switchable chart. Not written yet: see the brief in the commit that fills it in. */
export function writeSwitchHelpers(ws: ExcelJS.Worksheet, input: SwitchHelperInput): SwitchHelpers {
  void ws;
  void input;
  throw new Error('writeSwitchHelpers is not written yet.');
}

/**
 * Makes `cell` the chart's "Chart type" dropdown: a list of the six types, `chosen` shown, styled
 * like the "Chart view" box (white, grey outline, a ▾ after the name, an input prompt).
 * Not written yet: see the brief in the commit that fills it in.
 */
export function typeDropdown(cell: ExcelJS.Cell, chosen: SwitchType): void {
  void cell;
  void chosen;
  throw new Error('typeDropdown is not written yet.');
}
