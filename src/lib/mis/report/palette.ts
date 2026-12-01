import { SPECTRUM_EMAIL_COLORS } from '@/lib/email/spectrum-email-tokens';

/**
 * The VCFO design system's light-theme colours as Excel wants them (hex without the hash), read
 * from the same generated token table the emails use, so the report follows `design-tokens.json`.
 */
export type ReportColor = keyof (typeof SPECTRUM_EMAIL_COLORS)['light'];

export function hex(name: ReportColor): string {
  return SPECTRUM_EMAIL_COLORS.light[name].replace('#', '').toUpperCase();
}

/** exceljs colours carry an alpha byte first. */
export const argb = (name: ReportColor) => `FF${hex(name)}`;
