import { isAccessLevel } from './catalog';
import { can, type AccessHolder } from './effective';

/**
 * The Approve box (Zoho-style profiles, Z3). Approving a step (Accept, the board resolution's
 * "Approve and send to client", a lead's "ask the client to fill" request) and sending it back
 * follow Approvals > Approve on the person's profile. The default profiles tick it for Manager and
 * Admin, which is exactly who approved before. Until Z4 the role check stays too, so a profile
 * cannot give Approve to a Project lead yet.
 */
export const APPROVE_KEY = 'approvals.approve';

/** True when this staff person may approve. When keys were not loaded, the old role rule applies. */
export function holdsApprove(holder: AccessHolder | null | undefined): boolean {
  if (!holder) return false;
  if (holder.role === 'super_admin') return true;
  if (!isAccessLevel(holder.role)) return false;
  if (!Array.isArray(holder.access)) return holder.role === 'admin' || holder.role === 'manager';
  return can(holder, APPROVE_KEY);
}

export const NO_APPROVE_BOX = 'Your profile does not let you approve (Approvals > Approve).';
export const OWN_REQUEST = 'You sent this for approval, so another person with Approve signs it off.';
export const OWN_EDIT = 'You edited this step, so another person with Approve signs it off.';

/**
 * Why this person may not approve their own work, or null when they may. Nobody approves a step
 * they sent for approval or edited last, the super admin included. Steps saved before this rule
 * carry no ids, so they are not blocked.
 */
export function selfApprovalReason(
  record: { approvalRequestedBy?: string; lastEditedBy?: string } | null | undefined,
  userId: string | null | undefined,
): string | null {
  if (!record || !userId) return null;
  if (record.approvalRequestedBy && record.approvalRequestedBy === userId) return OWN_REQUEST;
  if (record.lastEditedBy && record.lastEditedBy === userId) return OWN_EDIT;
  return null;
}

/** True for the refusals above; routes answer them with 403. */
export function isApprovalRefusal(message: string): boolean {
  return message === NO_APPROVE_BOX || message === OWN_REQUEST || message === OWN_EDIT;
}
