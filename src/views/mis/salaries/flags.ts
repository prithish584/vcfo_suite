import type { SalaryFlag } from '@/lib/mis/model';
import type { UploadDto } from '@/lib/mis/wire';

/**
 * The warning for a timesheet that counted hours entomo had not approved yet, or null when every
 * entry was approved. Shown on the staged file and above the salary grid.
 */
export function draftHoursWarning(stats: UploadDto['stats'] | null | undefined): string | null {
  const draft = stats?.draft;
  if (!draft || !(draft.entries > 0)) return null;
  const hours = Math.round(draft.hours * 100) / 100;
  return `${draft.entries.toLocaleString('en-IN')} timesheet ${draft.entries === 1 ? 'entry' : 'entries'} (${hours.toLocaleString('en-IN')} hours) ${draft.entries === 1 ? 'was' : 'were'} still in draft in entomo and ${draft.entries === 1 ? 'was' : 'were'} counted.`;
}

/** What each salary flag means, in words for the review grid. */
export const FLAG_TEXT: Record<SalaryFlag, string> = {
  hours_mismatch: 'client hours do not add up to the timesheet hours',
  no_gross: 'no gross pay in the sheet',
  unpaid_hours: 'hours logged with no pay',
  copied_hours: 'same hours as last month (copied timesheet?)',
  cost_spike: 'cost per hour more than twice last month',
  unmatched: 'not in the employee master yet',
};
