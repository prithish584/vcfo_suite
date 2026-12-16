/** Client-safe URL of the engagement profile route the card agents read. */
export function assistProfileApiPath(engagementId: string): string {
  return `/api/engagements/${encodeURIComponent(engagementId)}/assist-profile`;
}

/** Steps whose About panel lists what the profile is missing: Name Application and SPICe+ Filing. */
export const ASSIST_PROFILE_STEP_IDS: ReadonlySet<string> = new Set(['pre-4', 'pre-10']);
