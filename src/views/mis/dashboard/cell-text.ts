import type { TableCell } from '@/lib/mis/section-views';
import { exact, hours, pct } from '../format';

/** A table cell as the dashboard writes it: text as is, a dash for no figure, then money, % or hours. */
export function cellText(c: TableCell): string {
  if (c.format === 'text') return String(c.value ?? '');
  if (c.value === null) return '–';
  if (typeof c.value === 'string') return c.value;
  if (c.format === 'pct') return pct(c.value, 2);
  if (c.format === 'hours') return hours(c.value);
  return exact(c.value);
}
