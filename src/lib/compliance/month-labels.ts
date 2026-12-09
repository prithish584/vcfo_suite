/**
 * MONTH PERIOD LABELS — the text a monthly filing period carries, such as "Apr 2026" or "Sept 2026".
 *
 * The label is part of the unique key of `compliance_instances` (engagement, obligation, due date and
 * period label). It must therefore never change for a period that already exists. The generator used
 * to print it with `toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })`, and that output
 * depends on the ICU data of the runtime. A Node or browser upgrade could turn "Sept" into "Sep" and
 * create a second row for every September period.
 *
 * This table fixes the strings that call printed when the table was written, "Sept" included.
 * `month-labels.test.ts` compares the table with the runtime so a change in the locale data is seen,
 * but the table, not the runtime, is what the generator uses.
 */
export const MONTH_PERIOD_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sept',
  'Oct',
  'Nov',
  'Dec',
] as const;

/** The label of the month a date falls in, read in local time as the generator builds its dates. */
export function monthPeriodLabel(date: Date): string {
  return `${MONTH_PERIOD_NAMES[date.getMonth()]} ${date.getFullYear()}`;
}

/** The label of a month given as "2026-09" or as any ISO date inside it, or null for other text. */
export function monthPeriodLabelFromIso(iso: string): string | null {
  const match = /^(\d{4})-(0[1-9]|1[0-2])/.exec(iso.trim());
  if (!match) return null;
  return `${MONTH_PERIOD_NAMES[Number(match[2]) - 1]} ${match[1]}`;
}

/** The month ("2026-09") a label such as "Sept 2026" names, or null when the text is not such a label. */
export function parseMonthPeriodLabel(label: string): string | null {
  const match = /^([A-Za-z]+) (\d{4})$/.exec(label.trim());
  if (!match) return null;
  const index = MONTH_PERIOD_NAMES.findIndex((name) => name === match[1]);
  if (index < 0) return null;
  return `${match[2]}-${String(index + 1).padStart(2, '0')}`;
}
