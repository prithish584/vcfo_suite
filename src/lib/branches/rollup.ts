/**
 * THE BRANCH STATUS — one line per branch, as the company's status reads today, worst first.
 *
 * A branch's status rolls up the filings it answers for:
 *  - the head office answers for the company's own filings (key '');
 *  - any other branch answers for its own filings (`br:<id>`) and for its state's (`st:XX`), unless
 *    it sits in the head office's state, whose filings are the company's.
 * The worst open filing wins: overdue, then due within 30 days, then on track. A filing marked not
 * applicable is left out. With nothing open and nothing filed the branch reads as "no filings yet".
 */
import { branchKey, stateKey } from './keys';
import type { BranchLike } from './types';

export interface RollupInstance {
  branchKey: string;
  obligationId: string;
  filing: string;
  dueDate: string;
  status: string;
  filedOn?: string | null;
  stage?: string | null;
}

export type BranchHealth = 'overdue' | 'due_soon' | 'on_track' | 'none';

export interface BranchRollup {
  branchId: string;
  health: BranchHealth;
  overdue: number;
  dueSoon: number;
  open: number;
  filed: number;
  total: number;
  next: { filing: string; dueDate: string } | null;
}

const isFiled = (r: RollupInstance) => r.status === 'filed' || Boolean(r.filedOn);

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The keys a branch answers for. */
export function keysForBranch(branch: BranchLike, head: BranchLike | undefined): string[] {
  if (branch.isHeadOffice) return [''];
  const keys = [branchKey(branch.id)];
  if (!head || head.stateCode.toUpperCase() !== branch.stateCode.toUpperCase()) keys.push(stateKey(branch.stateCode));
  return keys;
}

export function rollupFor(keys: readonly string[], rows: readonly RollupInstance[], today: string, branchId = ''): BranchRollup {
  const mine = rows.filter((r) => keys.includes(r.branchKey ?? '') && r.stage !== 'not-applicable');
  const soon = addDays(today, 30);
  const open = mine.filter((r) => !isFiled(r));
  const overdue = open.filter((r) => r.dueDate < today);
  const dueSoon = open.filter((r) => r.dueDate >= today && r.dueDate <= soon);
  const next = open.filter((r) => r.dueDate >= today).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  const filed = mine.length - open.length;
  const health: BranchHealth = overdue.length ? 'overdue' : dueSoon.length ? 'due_soon' : mine.length ? 'on_track' : 'none';
  return {
    branchId,
    health,
    overdue: overdue.length,
    dueSoon: dueSoon.length,
    open: open.length,
    filed,
    total: mine.length,
    next: next ? { filing: next.filing, dueDate: next.dueDate } : null,
  };
}

/** Each branch's roll-up. */
export function branchRollups(branches: readonly BranchLike[], rows: readonly RollupInstance[], today: string): BranchRollup[] {
  const head = branches.find((b) => b.isHeadOffice);
  return branches.map((b) => rollupFor(keysForBranch(b, head), rows, today, b.id));
}

const RANK: Record<BranchHealth, number> = { overdue: 3, due_soon: 2, on_track: 1, none: 0 };

/** The worst of several healths: a state is as late as its latest branch. */
export function worstHealth(list: readonly BranchHealth[]): BranchHealth {
  return list.reduce<BranchHealth>((worst, h) => (RANK[h] > RANK[worst] ? h : worst), 'none');
}
