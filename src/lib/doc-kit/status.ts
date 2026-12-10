import { COLOR } from './tokens';

/**
 * SBC Document Kit — one map from a status word to a tone, used by the PDF pills, the Excel status
 * cells and the receivables email, so "Overdue" is the same red everywhere.
 */

export type Tone = 'positive' | 'warning' | 'danger' | 'muted' | 'info';

const TONE_OF: Record<string, Tone> = {
  filed: 'positive',
  'filed-on-time': 'positive',
  received: 'positive',
  paid: 'positive',
  done: 'positive',
  complete: 'positive',
  completed: 'positive',
  'filed-late': 'warning',
  'due-soon': 'warning',
  'due-today': 'warning',
  today: 'warning',
  'part-paid': 'warning',
  overdue: 'danger',
  late: 'danger',
  pending: 'muted',
  upcoming: 'muted',
  'due-later': 'muted',
};

/** The tone of a status word. "Due soon", "due_soon" and "DUE-SOON" are the same; an unknown word is muted. */
export function statusTone(status: string | null | undefined): Tone {
  const key = (status ?? '').trim().toLowerCase().replace(/[\s_]+/g, '-');
  return TONE_OF[key] ?? 'muted';
}

/** A tone's text colour (with `#`). */
export const toneColor = (tone: Tone): string => COLOR[tone];

/** A tone's soft background (with `#`). */
export const toneSoft = (tone: Tone): string => COLOR[`${tone}Soft` as const];
