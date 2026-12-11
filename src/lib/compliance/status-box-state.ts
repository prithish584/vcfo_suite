import type { StatusBoxState } from '@/components/ui/status-box';
import type { SixWord } from '@/lib/compliance/spectrum-status';

const SOON_DAYS = 7;
const DAY_MS = 86_400_000;

/** Done -> done, Overdue -> overdue, Due soon or due within 7 days -> soon, anything else -> todo. */
export function statusBoxOfWord(word: SixWord, dueIso?: string | null, now: Date = new Date()): StatusBoxState {
  if (word === 'Done') return 'done';
  if (word === 'Overdue') return 'overdue';
  if (word === 'Due soon') return 'soon';
  if (dueIso) {
    const due = Date.parse(`${dueIso.slice(0, 10)}T00:00:00Z`);
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const days = Math.round((due - today) / DAY_MS);
    if (Number.isFinite(days) && days >= 0 && days <= SOON_DAYS) return 'soon';
  }
  return 'todo';
}

/** The words that add information beyond the due state; shown as muted text next to the box. */
export function statusBoxHeldBy(word: SixWord): 'Waiting' | 'In progress' | null {
  return word === 'Waiting' || word === 'In progress' ? word : null;
}
