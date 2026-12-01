import type { NoteCategory } from '@/lib/mis/model';

/** Category names for the CFO notes card and its edit dialog, in the wireframe's order. */
export const NOTE_CATEGORIES: Array<{ value: NoteCategory; label: string }> = [
  { value: 'margin', label: 'Margin' },
  { value: 'lines', label: 'Service lines' },
  { value: 'customers', label: 'Customers' },
  { value: 'salaries', label: 'Salaries' },
  { value: 'cash', label: 'Cash' },
  { value: 'checks', label: 'Checks' },
  { value: 'tax', label: 'Tax' },
  { value: 'other', label: 'Other' },
];

export const categoryLabel = (c: NoteCategory) => NOTE_CATEGORIES.find((x) => x.value === c)?.label ?? c;

/** The steps the card shows while a Generate run is going (wireframe B). */
export const GENERATE_STEPS = ['Reading the month’s MIS', 'Comparing with last month', 'Writing notes', 'Checking every number against the MIS'];
