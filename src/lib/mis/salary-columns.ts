import type { SalarySplit } from './model';

/** The timesheet columns in the order they first appear, as the Salaries tab shows them. */
export function salaryColumns(splits: readonly SalarySplit[]): string[] {
  const seen: string[] = [];
  for (const s of splits) for (const c of Object.keys(s.cost)) if (!seen.includes(c)) seen.push(c);
  return seen;
}
