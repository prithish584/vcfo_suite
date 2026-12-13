import { obligationById } from '@/lib/compliance/obligations-seed';
import type { ImportRowOutcome } from '@/lib/onboarding/tracker/types';

/**
 * "Suggest profile from tracker" (client onboarding M3): the catalogue filings a client's tracker
 * names, so the compliance profile can switch them on. Pure, so the page lists the same filings
 * the server writes.
 */

/** Outcomes of rows that do not show the client carries the filing now. */
const NOT_EVIDENCE: readonly ImportRowOutcome[] = ['before_start', 'history', 'ignored', 'unmapped'];

/** The catalogue obligations the tracker's rows name, with how many rows name each, by id. */
export function trackerObligations(rows: readonly { obligationId: string | null; outcome: ImportRowOutcome }[]): { obligationId: string; rows: number }[] {
  const counts = new Map<string, number>();
  for (const r of rows) {
    if (!r.obligationId || NOT_EVIDENCE.includes(r.outcome) || !obligationById(r.obligationId)) continue;
    counts.set(r.obligationId, (counts.get(r.obligationId) ?? 0) + 1);
  }
  return [...counts.entries()].map(([obligationId, n]) => ({ obligationId, rows: n })).sort((a, b) => a.obligationId.localeCompare(b.obligationId));
}
