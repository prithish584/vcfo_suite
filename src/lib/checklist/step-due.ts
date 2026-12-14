import type { ChecklistItem } from '@/data/checklist';
import { computeDueDate } from '@/lib/projects/deadlines';
import type { ChecklistItemStateSlice } from '@/lib/checklist/checklist-state-key';

/**
 * Steps whose due date counts from a date entered on the step itself, not from incorporation.
 * FC-GPR (owner, 14 Dec 2026): 30 days from the allotment of shares. Until that date is filled
 * in, the step's own deadline rule (30 days from incorporation) applies.
 */
const DUE_FROM_FIELD: Record<string, { fieldId: string; days: number }> = {
  'post-7': { fieldId: 'fcgprAllotmentDate', days: 30 },
};

function parseYmd(value: string | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec((value ?? '').trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function stepDueDate(
  item: Pick<ChecklistItem, 'id' | 'deadline'>,
  incorporation: Date | null,
  slice: ChecklistItemStateSlice | undefined,
): Date | null {
  const rule = DUE_FROM_FIELD[item.id];
  const from = rule ? parseYmd(slice?.responses?.[rule.fieldId]) : null;
  if (rule && from) {
    const due = new Date(from);
    due.setDate(due.getDate() + rule.days);
    return due;
  }
  return computeDueDate(item.deadline, incorporation);
}
