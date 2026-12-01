import type { SalaryFlag } from '@/lib/mis/model';

/** What each salary flag means, in words for the review grid. */
export const FLAG_TEXT: Record<SalaryFlag, string> = {
  hours_mismatch: 'client hours do not add up to the timesheet hours',
  no_gross: 'no gross pay in the sheet',
  unpaid_hours: 'hours logged with no pay',
  copied_hours: 'same hours as last month (copied timesheet?)',
  cost_spike: 'cost per hour more than twice last month',
  unmatched: 'not in the employee master yet',
};
