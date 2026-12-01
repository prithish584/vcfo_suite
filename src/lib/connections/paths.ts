import { roleSettingsPath } from '@/lib/auth-routes';
import type { Role } from '@/lib/auth';

/**
 * Settings > Connections for the signed-in role (docs/specs/ask-general/SPEC.md, Changes 7).
 * Every staff role opens the section through `?tab=connections`; the super admin's settings page
 * already uses `?tab=` for its own tabs, so its Profile view takes `&section=connections`.
 */
export function connectionsPath(role: Role): string {
  const base = roleSettingsPath(role);
  return base.includes('?') ? `${base}&section=connections` : `${base}?tab=connections`;
}
