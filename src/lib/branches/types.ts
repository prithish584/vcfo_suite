/**
 * BRANCHES — the shapes the pure helpers share (Dec 2026). Safe in the browser: no database.
 * The rules are in `docs/context/notes/branches.md`.
 */

export const BRANCH_KINDS = ['office', 'factory', 'warehouse', 'shop', 'site', 'other'] as const;
export type BranchKind = (typeof BRANCH_KINDS)[number];

/** One branch as the helpers read it: a database row or a form being filled. */
export interface BranchLike {
  id: string;
  name: string;
  kind: string;
  stateCode: string;
  city?: string | null;
  openedOn?: string | null;
  closedOn?: string | null;
  staffCount?: number | null;
  contractStaffCount?: number | null;
  isHeadOffice: boolean;
  gstin?: string | null;
}

/** A Scope row for a state or a branch. */
export interface BranchScopeRow {
  scopeKey: string;
  obligationId: string;
  mode: 'include' | 'exclude';
  params?: Record<string, unknown> | null;
}

export const REGISTRATION_ITEMS = ['gst', 'pt', 'lwf', 'se', 'trade', 'posh', 'clra', 'esi_sub', 'labour_registers'] as const;
export type RegistrationItem = (typeof REGISTRATION_ITEMS)[number];

export const REGISTRATION_STATUSES = ['held', 'applied', 'needed', 'not_needed'] as const;
export type RegistrationStatus = (typeof REGISTRATION_STATUSES)[number];

/** A registration held, applied for or needed, for a state or a branch. */
export interface BranchRegistrationRow {
  scopeKey: string;
  item: string;
  number?: string | null;
  registeredOn?: string | null;
  status: string;
}

/** The words the page uses for each registration. */
export const REGISTRATION_LABEL: Record<RegistrationItem, string> = {
  gst: 'GST registration',
  pt: 'Professional tax',
  lwf: 'Labour welfare fund',
  se: 'Shops and Establishments',
  trade: 'Trade licence',
  posh: 'POSH Internal Committee',
  clra: 'Contract labour licence',
  esi_sub: 'ESI sub-code',
  labour_registers: 'Labour registers',
};
