/**
 * G18 — THE REMOTE KILL SWITCH. At every run start the engine reads Suite's catalog and refuses to
 * run when it says `agentsDisabled: true`, or when the engine's version (the live browser
 * service's version) is below `minEngineVersion`. The two catalog keys keep Suite's names.
 * A catalog that cannot be read stops the run too (the user can retry): the switch fails closed.
 */
import type { Catalog } from '../shared/types';

/** -1, 0 or 1 for dotted numeric versions (`0.2.0` < `0.10.0`); a missing part counts as 0. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

export const DISABLED_MESSAGE = 'Portal agents are switched off in VCFO Suite. Ask the firm admin before filing.';

/** Null when the run may start; otherwise the message the live session shows. */
export function killSwitchReason(catalog: Catalog | null, engineVersion: string): string | null {
  if (!catalog) return 'Could not read the portal agent switch from Suite, so the run did not start. Try again.';
  if (catalog.agentsDisabled) return DISABLED_MESSAGE;
  if (catalog.minEngineVersion && compareVersions(engineVersion, catalog.minEngineVersion) < 0) {
    return `This portal engine (${engineVersion}) is older than the version Suite requires (${catalog.minEngineVersion}). Update the live browser service before filing.`;
  }
  return null;
}
