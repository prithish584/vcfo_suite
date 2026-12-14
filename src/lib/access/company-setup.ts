import { isAccessLevel } from './catalog';
import { can, type AccessHolder } from './effective';

/**
 * The "Company setup forms" box (Zoho-style profiles, Z2). The company setup steps of an
 * incorporation (the direct-flow steps in src/lib/incorporation/pre-inc-direct-flow.ts) are filled
 * by the client and by staff whose profile ticks Edit on this box. The default profiles tick it for
 * the Project lead only, which is exactly who filled them before.
 */
export const COMPANY_SETUP_EDIT = 'company_setup.edit';

/**
 * True when this staff person fills and submits company setup steps. The super admin always does.
 * A client never does through this box (the client portal has its own rules). When the person's
 * keys were not loaded (an internal context), the old rule applies: only the project lead.
 */
export function fillsCompanySetup(holder: AccessHolder | null | undefined): boolean {
  if (!holder) return false;
  if (holder.role === 'super_admin') return true;
  if (!isAccessLevel(holder.role)) return false;
  if (!Array.isArray(holder.access)) return holder.role === 'intern';
  return can(holder, COMPANY_SETUP_EDIT);
}
