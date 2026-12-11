import { TONE_BADGE, type IconChipTone } from '@/components/common/IconChip';
import type { ChipTone, Owner } from '@/components/ui/spectrum-chip';
import type { InternChipTone } from '@/lib/intern/intern-work';
import type { StatusBoxState } from '@/components/ui/status-box';

function internIconTone(tone: InternChipTone): IconChipTone {
  return tone;
}

export function internToneBadge(tone: InternChipTone): string {
  return TONE_BADGE[internIconTone(tone)];
}

/* A kind is a state, so it wears a status tone (docs/design/TOKENS.md): in flight
   is brand, waiting on someone is warning, late or rejected is danger, done is
   positive. The word on the chip carries the detail. */
export const KIND_TONE: Record<string, InternChipTone> = {
  rejected: 'danger',
  review: 'primary',
  deliver: 'primary',
  overdue: 'danger',
  'in-progress': 'primary',
  'waiting-client': 'warning',
  'waiting-manager': 'warning',
  'waiting-request': 'warning',
  filing: 'warning',
  task: 'primary',
  done: 'success',
};

export function internKindChipLabel(kind: string): string {
  if (kind === 'in-progress') return 'In progress';
  const raw = kind.replaceAll('-', ' ');
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/* VCFO Spectrum status chip (R-13) for a work item. The chip keeps to the six status words
   where a kind has one; "Sent back" stays because it names a different state. The full reason
   (`item.why`) goes in the chip title and in the task drawer. */
export function internKindStatus(item: { kind: string; isOverdue?: boolean }): { word: string; tone: ChipTone } {
  switch (item.kind) {
    case 'rejected':
      return { word: 'Sent back', tone: 'bad' };
    case 'overdue':
      return { word: 'Overdue', tone: 'bad' };
    case 'review':
    case 'deliver':
    case 'in-progress':
      return { word: 'In progress', tone: 'prog' };
    case 'waiting-client':
    case 'waiting-manager':
    case 'waiting-request':
      return { word: 'Waiting', tone: 'teal' };
    case 'filing':
      return item.isOverdue ? { word: 'Overdue', tone: 'bad' } : { word: 'Due soon', tone: 'warn' };
    case 'task':
      return item.isOverdue ? { word: 'Overdue', tone: 'bad' } : { word: 'In progress', tone: 'prog' };
    case 'done':
      return { word: 'Done', tone: 'ok' };
    default:
      return { word: internKindChipLabel(item.kind), tone: 'idle' };
  }
}

/** Who holds a waiting item, for the owner chip (R-14). Undefined when the lead holds it. */
export function internKindOwner(kind: string): Owner | undefined {
  if (kind === 'waiting-client' || kind === 'waiting-request') return 'client';
  if (kind === 'waiting-manager') return 'manager';
  return undefined;
}

/**
 * P26: the status sign for work items whose chip word only states the due state (Overdue, Due soon,
 * Done). Other states (In progress, Waiting, Sent back) say more, so they keep their chip (null).
 */
export function internKindBox(item: { kind: string; isOverdue?: boolean }): StatusBoxState | null {
  switch (item.kind) {
    case 'overdue':
      return 'overdue';
    case 'filing':
      return item.isOverdue ? 'overdue' : 'soon';
    case 'task':
      return item.isOverdue ? 'overdue' : null;
    case 'done':
      return 'done';
    default:
      return null;
  }
}
