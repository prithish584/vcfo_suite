import { can, type AccessHolder } from './effective';
import type { MisSnapshot } from '@/lib/mis/model';

/**
 * Field locks (docs/specs/access-control/ONE-APP.md, the fourth lock). A field lock hides some
 * fields inside a module the person can open, as Zoho's field-level security does. The server
 * removes a locked field before it answers, so a hidden field never reaches the browser.
 *
 * Each lock names the key that opens it. A person without that key gets the page without those
 * fields. The super admin holds every key, so nothing is hidden for them.
 */

export interface FieldLock {
  id: string;
  label: string;
  /** The module the fields sit in. */
  module: string;
  /** The key that shows the fields. */
  key: string;
  /** Which fields, in words, for the admin screen. */
  fields: string;
}

export const FIELD_LOCKS: readonly FieldLock[] = [
  {
    id: 'mis_client_revenue',
    label: 'Client profitability',
    module: 'mis',
    key: 'mis_profitability.view',
    fields: "Each client's revenue, hours and staff cost in MIS",
  },
  {
    id: 'mis_salary_split',
    label: 'Salary split',
    module: 'mis',
    key: 'mis_salaries.view',
    fields: "Each person's pay in the MIS salary split",
  },
];

/**
 * The MIS month with the client profitability fields removed when the person lacks the key.
 * The salary split is handled where the draft is answered, because it sits beside the snapshot.
 */
export function stripMisSnapshot<T extends MisSnapshot>(holder: AccessHolder | null | undefined, snapshot: T): T {
  if (can(holder, 'mis_profitability.view') || snapshot.clients == null) return snapshot;
  return { ...snapshot, clients: null };
}
