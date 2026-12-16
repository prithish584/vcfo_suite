import { stateOfGstin } from '@/data/state-rules';
import type { BranchLike } from './types';

/**
 * GST for a branch. GST registration is per state (one PAN, one GSTIN in each state it supplies
 * from), so a branch either opens a new state and needs a new GSTIN, or joins a state already
 * registered and is added to that GSTIN as an additional place of business (a non-core amendment).
 */
export type GstMode = 'new_gstin' | 'additional_place';

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** How a branch in `stateCode` is registered, given the other open branches. */
export function gstModeFor(branches: readonly BranchLike[], stateCode: string, exceptId?: string): GstMode {
  const code = stateCode.toUpperCase();
  const others = branches.filter((b) => b.id !== exceptId && !b.closedOn && b.stateCode.toUpperCase() === code);
  return others.length > 0 ? 'additional_place' : 'new_gstin';
}

/** Why a GSTIN cannot be saved on a branch, or null when it can. An empty GSTIN is allowed. */
export function gstinProblem(gstin: string | null | undefined, stateCode: string, companyPan?: string | null): string | null {
  const value = (gstin ?? '').trim().toUpperCase();
  if (!value) return null;
  if (!GSTIN.test(value)) return 'A GSTIN has 15 characters: the state code, the PAN, an entity number, Z and a check character.';
  const state = stateOfGstin(value);
  if (!state || state.code !== stateCode.toUpperCase()) return `This GSTIN is registered in ${state?.name ?? 'another state'}, not in the branch's state.`;
  const pan = (companyPan ?? '').trim().toUpperCase();
  if (pan && value.slice(2, 12) !== pan) return "This GSTIN does not carry the company's PAN.";
  return null;
}
