import { COLOR } from '../tokens';

/**
 * SBC Document Kit — Excel number formats. Money uses Indian lakh and crore grouping (₹12,34,567)
 * with negatives in red and a true minus; dates are dd-mmm-yyyy.
 */

const RUPEE = '"₹"';
const RED_MINUS = '[Red]"−"';

/** Excel has no lakh grouping built in, so the format is chosen by the size of the value. */
function grouping(abs: number): string {
  if (abs >= 1e7) return '##\\,##\\,##\\,##0';
  if (abs >= 1e5) return '##\\,##\\,##0';
  return '#,##0';
}

/** The format for one money cell. `paise` shows two decimals (use it for a whole column, so figures line up). */
export function moneyFormat(value: number, paise = false): string {
  const g = `${grouping(Math.abs(value))}${paise ? '.00' : ''}`;
  return `${RUPEE}${g};${RED_MINUS}${RUPEE}${g}`;
}

export const NUMBER_FORMAT = '#,##0.##;[Red]"−"#,##0.##';
export const NUMBER_FORMAT_2 = '#,##0.00;[Red]"−"#,##0.00';
export const PCT_FORMAT = '0.0%;[Red]"−"0.0%';
export const DATE_FORMAT = 'dd-mmm-yyyy';

/** An ARGB colour for exceljs from a token hex. */
export const argb = (hex: string): string => `FF${hex.replace(/^#/, '')}`;

export const XLSX_FONT = 'Roboto';
export const NAVY_ARGB = argb(COLOR.navy);
