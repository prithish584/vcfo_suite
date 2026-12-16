import { stateRule } from '@/data/state-rules';
import { gstinProblem } from './gst';
import type { BranchLike } from './types';

/**
 * The rules a client's set of branches must keep. `validateBranches` checks the whole set after a
 * change, so the routes and the form use the same rules.
 *
 *  - Every branch has a name, unique within the client (ignoring case and spaces).
 *  - Every branch is in a state on the list.
 *  - Once there are branches, exactly one open branch is the head office.
 *  - The head office cannot be closed; make another branch the head office first.
 *  - A branch closes on or after the day it opened.
 *  - Staff counts are whole numbers, 0 or more.
 *  - A GSTIN, when given, is well formed, is in the branch's state and carries the company's PAN.
 */
export interface BranchProblem {
  branchId: string | null;
  field: 'name' | 'stateCode' | 'isHeadOffice' | 'closedOn' | 'staffCount' | 'contractStaffCount' | 'gstin';
  message: string;
}

const norm = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

export function validateBranches(branches: readonly BranchLike[], opts: { companyPan?: string | null } = {}): BranchProblem[] {
  const problems: BranchProblem[] = [];
  const seen = new Map<string, string>();
  for (const b of branches) {
    const name = norm(b.name ?? '');
    if (!name) problems.push({ branchId: b.id, field: 'name', message: 'Give the branch a name.' });
    else if (seen.has(name)) problems.push({ branchId: b.id, field: 'name', message: `Another branch is already called ${b.name.trim()}.` });
    else seen.set(name, b.id);
    if (!stateRule(b.stateCode)) problems.push({ branchId: b.id, field: 'stateCode', message: 'Pick the state the branch is in.' });
    if (b.isHeadOffice && b.closedOn) problems.push({ branchId: b.id, field: 'closedOn', message: 'Make another branch the head office before you close this one.' });
    if (b.closedOn && b.openedOn && b.closedOn < b.openedOn) problems.push({ branchId: b.id, field: 'closedOn', message: 'A branch closes on or after the day it opened.' });
    for (const field of ['staffCount', 'contractStaffCount'] as const) {
      const n = b[field];
      if (n !== null && n !== undefined && (!Number.isInteger(n) || n < 0)) problems.push({ branchId: b.id, field, message: 'Use a whole number, 0 or more.' });
    }
    const gst = gstinProblem(b.gstin, b.stateCode, opts.companyPan);
    if (gst) problems.push({ branchId: b.id, field: 'gstin', message: gst });
  }
  const heads = branches.filter((b) => b.isHeadOffice);
  if (heads.length > 1) problems.push({ branchId: heads[1]!.id, field: 'isHeadOffice', message: 'Only one branch can be the head office.' });
  if (branches.length > 0 && heads.length === 0) problems.push({ branchId: null, field: 'isHeadOffice', message: 'Mark one branch as the head office.' });
  return problems;
}

/** The head office, when there is exactly one. */
export function headOffice<T extends BranchLike>(branches: readonly T[]): T | undefined {
  const heads = branches.filter((b) => b.isHeadOffice);
  return heads.length === 1 ? heads[0] : undefined;
}
