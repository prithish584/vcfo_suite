import type { EntomoTimesheet } from './parse-entomo';

/**
 * MIS — the entomo month as two files (owner, 3 Dec 2026): the pay register (each person's gross pay)
 * and the day-by-day "Timesheet Comprehensive" export (hours per client per day). Together they give
 * what the single "Cost-Centre TimeSheet Allocation" sheet gives: one row per person with gross pay
 * and hours per client.
 */

export type EntomoFile = { name: string; bytes: Uint8Array };
export type EntomoFileKind = 'allocation' | 'pay_register' | 'timesheet_log';

export type EntomoPair = EntomoTimesheet & {
  /** The two files read, by name. */
  files: { payRegister: string; timesheet: string };
  /** Entries not yet approved whose hours were counted all the same. */
  draft: { entries: number; hours: number };
  /** Timesheet entries dated outside the month, which were left out. */
  outsideMonth: number;
};

/** Which entomo export a workbook is, or null when it is none of them. */
export async function detectEntomoFile(_bytes: Uint8Array): Promise<EntomoFileKind | null> {
  throw new Error('not implemented');
}

/** Reads a pay register and a day-by-day timesheet, in either order, for one month (YYYY-MM). */
export async function parseEntomoPair(_files: EntomoFile[], _opts: { month?: string } = {}): Promise<EntomoPair> {
  throw new Error('not implemented');
}
