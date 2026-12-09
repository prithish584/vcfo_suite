import { formatDate } from '@/lib/projects/deadlines';

/** Today in India time, `YYYY-MM-DD`. */
export function todayIst(now: Date = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

/** An ISO day as the app shows dates ("1 Apr 2026"), or a dash when there is none. */
export function showDay(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : formatDate(d);
}
