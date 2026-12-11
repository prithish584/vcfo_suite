/**
 * Empty-state wording for the client's compliance pages (Filings, Calendar, Obligations,
 * Registrations). A first-time client opens these before the company is incorporated, when
 * there is nothing to list yet, so each card says so in one short line (owner rule P12: no
 * second explaining sentence).
 *
 * "Compliances started" is the portal's `after` flag (`effectiveAfter` in
 * `src/lib/client-portal/types.ts`): true once the engagement is incorporated
 * (`isIncorporated`), or when the client previews the After view.
 */

export const COMPLIANCES_NOT_STARTED = "Your compliances haven't started yet.";

/**
 * The Filings register's empty message, or null when the register has rows to show.
 *
 * - Before incorporation: filings begin after incorporation.
 * - After incorporation, the current or a later financial year with no statutory rows at all.
 * - A past financial year with no rows: plainly nothing was due that year.
 */
export function filingsEmptyMessage(o: {
  after: boolean;
  /** Rows on the register for the chosen financial year and category. */
  rows: number;
  category: 'all' | 'statutory' | 'non-statutory';
  fy: number;
  currentFy: number;
  fyLabel: string;
}): string | null {
  if (!o.after) return 'No filings yet. Compliances start after incorporation.';
  if (o.rows > 0) return null;
  if (o.category === 'non-statutory') return `No completed tasks in ${o.fyLabel} yet`;
  if (o.fy >= o.currentFy) return `No filings in ${o.fyLabel} yet`;
  return `No filings were due in ${o.fyLabel}.`;
}

/** Calendar, before incorporation: one line. */
export const CALENDAR_BEFORE = ['Compliances start after incorporation'] as const;

/** "Due in the next 15 days" on Obligations and Registrations. */
export const dueSoonEmpty = (after: boolean) => (after ? 'Nothing due in the next 15 days' : 'Nothing due yet');

/** "Waiting on client" on Obligations and Registrations. */
export const waitingEmpty = (_after: boolean) => 'Nothing waiting on you';

/** Obligations · Progress flow before incorporation, in place of a legend of zeros. */
export const obligationsProgressBefore = (_n: number) => 'Not started yet';

/** Registrations · Progress flow while none of them has started, in place of a legend of zeros. */
export const registrationsProgressNotStarted = (_n: number, _after: boolean) => 'Not started yet';
