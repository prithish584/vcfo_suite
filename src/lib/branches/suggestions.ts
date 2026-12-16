import { stateRule } from '@/data/state-rules';
import { gstModeFor } from './gst';
import type { BranchLike, RegistrationItem } from './types';

/**
 * What a new or changed branch is likely to need, for the Add branch card and the branch page.
 * These are prompts, not rules: each comes with its reason, and a manager decides.
 *
 *  - GST: a new state needs a new GSTIN; a state already registered needs the place added to it.
 *  - Shops and Establishments: every state asks each place of work to register.
 *  - Professional tax and the labour welfare fund: only in the states that levy them.
 *  - POSH: a workplace with 10 or more workers must constitute an Internal Committee.
 *  - Contract labour: 20 or more contract workers need a licence (the contractor) and a
 *    registration (the principal employer). The OSH Code raised the threshold to 50 where it is in
 *    force, so the reason says to check which regime the state is on.
 */
export interface BranchSuggestion {
  item: RegistrationItem;
  title: string;
  reason: string;
  /** Whether the need belongs to the state (one per state) or to the branch. */
  level: 'state' | 'branch';
}

export const POSH_THRESHOLD = 10;
export const CLRA_THRESHOLD = 20;

export function branchSuggestions(branch: BranchLike, branches: readonly BranchLike[]): BranchSuggestion[] {
  const rule = stateRule(branch.stateCode);
  const out: BranchSuggestion[] = [];
  const stateName = rule?.name ?? branch.stateCode;
  if (!branch.isHeadOffice) {
    const mode = gstModeFor(branches, branch.stateCode, branch.id);
    out.push(
      mode === 'new_gstin'
        ? { item: 'gst', title: `New GSTIN in ${stateName}`, reason: 'No other branch is in this state, so it needs its own GST registration (REG-01).', level: 'state' }
        : { item: 'gst', title: 'Add as an additional place of business', reason: `A branch in ${stateName} is already registered. Add this address to that GSTIN (REG-14, non-core amendment).`, level: 'state' },
    );
  }
  out.push({ item: 'se', title: 'Shops and Establishments registration', reason: `${stateName} asks every place of work to register within its own time limit.`, level: 'branch' });
  if (rule?.pt) out.push({ item: 'pt', title: 'Professional tax registration', reason: `${stateName} levies professional tax on salaries paid there.`, level: 'state' });
  if (rule?.lwf) out.push({ item: 'lwf', title: 'Labour welfare fund', reason: `${stateName} runs a labour welfare fund that employers pay into${rule.lwfCycle ? `, ${rule.lwfCycle}` : ''}.`, level: 'state' });
  if ((branch.staffCount ?? 0) >= POSH_THRESHOLD) {
    out.push({ item: 'posh', title: 'POSH Internal Committee', reason: `${branch.staffCount} staff here, so the branch needs its own Internal Committee (10 or more).`, level: 'branch' });
  }
  if ((branch.contractStaffCount ?? 0) >= CLRA_THRESHOLD) {
    out.push({
      item: 'clra',
      title: 'Contract labour registration',
      reason: `${branch.contractStaffCount} contract staff. The old Act starts at 20; where the OSH Code is in force it starts at 50.`,
      level: 'branch',
    });
  }
  return out;
}
