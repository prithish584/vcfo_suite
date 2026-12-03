import type ExcelJS from 'exceljs';
import { REPORT } from './brand';
import { colLetter, SWITCH_TYPES, type CellRange, type SwitchType } from './charts';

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
  /**
   * Per series, per point, a number format for that point's helper value cell in every type's block,
   * so a chart whose data labels take each cell's own format shows a negative amount with its minus
   * sign (a one-section format) and a positive one in the Indian grouping. Left out, the cells keep
   * the sheet's general format.
   */
  formats?: string[][];
};

export type SwitchHelpers = {
  categoriesRef: Record<SwitchType, CellRange>;
  /** Per series, per type, the helper range of its values. */
  valuesRef: Array<Record<SwitchType, CellRange>>;
  /** How many columns the block takes, so the next block can start after it. */
  width: number;
};

/** The types that draw slices, which cannot be negative. */
const ROUND: SwitchType[] = ['Donut', 'Pie'];
const NA: ExcelJS.CellErrorValue = { error: '#N/A' };

/**
 * The figure a helper cell gives for `type` when that type is picked: the signed figure for Bar,
 * Column, Line and Area; for Donut and Pie only a figure above zero; for Pie only the first series.
 * Null stands for #N/A. Pure, so the workbook can cache the same figures in a chart.
 */
export function switchedValue(type: SwitchType, value: number | null | undefined, series: number): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  if (type === 'Pie' && series > 0) return null;
  if (ROUND.includes(type) && !(value > 0)) return null;
  return value;
}

/** Every series' figures as the picked type draws them (see `switchedValue`). */
export function switchedValues(type: SwitchType, values: Array<Array<number | null>>): Array<Array<number | null>> {
  return values.map((vs, s) => vs.map((v) => switchedValue(type, v, s)));
}

/** A formula cell with its cached result, #N/A where the figure is null. */
const formulaCell = (formula: string, result: string | number | null): ExcelJS.CellFormulaValue => ({ formula, result: result === null ? NA : result });

/**
 * Writes the helper cells of one switchable chart: from `at`, one block per type in `SWITCH_TYPES`'
 * order, each a labels column and then one column per series, one row per point.
 */
export function writeSwitchHelpers(ws: ExcelJS.Worksheet, input: SwitchHelperInput): SwitchHelpers {
  const { sheet, typeCell, chosen, labelCells, valueCells, cached, at, formats } = input;
  const seriesCount = valueCells.length;
  const blockWidth = 1 + seriesCount;
  const points = labelCells.length;
  const range = (col: number): CellRange => ({ sheet, col, firstRow: at.row, lastRow: at.row + Math.max(points, 1) - 1 });
  const categoriesRef = {} as Record<SwitchType, CellRange>;
  const valuesRef = Array.from({ length: seriesCount }, () => ({}) as Record<SwitchType, CellRange>);

  SWITCH_TYPES.forEach((type, t) => {
    const col0 = at.col + t * blockWidth;
    const picked = type === chosen;
    const when = `${typeCell}="${type}"`;
    categoriesRef[type] = range(col0);
    labelCells.forEach((ref, i) => {
      ws.getCell(at.row + i, col0).value = formulaCell(`IF(${when},${ref}&"","")`, picked ? (cached.labels[i] ?? '') : '');
    });
    valueCells.forEach((refs, s) => {
      const col = col0 + 1 + s;
      valuesRef[s][type] = range(col);
      refs.forEach((v, i) => {
        const result = picked ? switchedValue(type, cached.values[s]?.[i], s) : null;
        // Pie draws the first series only, so its other columns hold #N/A whatever is picked.
        const formula = type === 'Pie' && s > 0 ? 'NA()' : ROUND.includes(type) ? `IF(${when},IF(AND(ISNUMBER(${v}),${v}>0),${v},NA()),NA())` : `IF(${when},${v},NA())`;
        const cell = ws.getCell(at.row + i, col);
        cell.value = formulaCell(formula, result);
        const fmt = formats?.[s]?.[i];
        if (fmt) cell.numFmt = fmt;
      });
    });
  });

  return { categoriesRef, valuesRef, width: SWITCH_TYPES.length * blockWidth };
}

/** `$R$12` for row 12 of column 18, the form `SwitchHelperInput.typeCell` and the formulas want. */
export const absRef = (row: number, col: number) => `$${colLetter(col)}$${row}`;

const thin: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: `FF${REPORT.muted}` } };

/**
 * Makes `cell` the chart's "Chart type" dropdown: a list of the six types, `chosen` shown, styled
 * like the "Chart view" box on the MIS sheet (white, grey outline, a ▾ after the name, an input
 * prompt). The ▾ comes from the number format, so the cell's value stays the type the formulas test.
 */
export function typeDropdown(cell: ExcelJS.Cell, chosen: SwitchType): void {
  cell.value = chosen;
  cell.numFmt = '@"   ▾"';
  cell.font = { name: 'Roboto', size: 10, bold: true, color: { argb: `FF${REPORT.navy}` } };
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
  cell.border = { top: thin, bottom: thin, left: thin, right: thin };
  cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  cell.dataValidation = {
    type: 'list',
    allowBlank: false,
    formulae: [`"${SWITCH_TYPES.join(',')}"`],
    showErrorMessage: true,
    errorTitle: 'Chart type',
    error: 'Pick one of the six chart types: Donut, Pie, Bar, Column, Line or Area.',
    showInputMessage: true,
    promptTitle: 'Chart type',
    prompt: 'Pick how this chart is drawn: Donut, Pie, Bar, Column, Line or Area.',
  };
}
