/**
 * Limits and words of the onboarding tracker import (plan M3) that the server and the page share.
 * Pure: no database and no network, so the browser may import it.
 */

/** A monthly compliance tracker is a few hundred rows; a file this large is not one. */
export const MAX_TRACKER_BYTES = 10 * 1024 * 1024;

/** A publish that has not moved for this long is taken as stopped, and a manager may resume it. */
export const PUBLISH_STALE_MS = 10 * 60_000;

/** Rows marked filed in one step of a publish. A step writes its progress before the next one. */
export const PUBLISH_CHUNK_ROWS = 40;

/** What each row outcome is called on the page and in summaries. */
export const OUTCOME_LABEL: Record<string, string> = {
  matched: 'Matched',
  filed: 'Filed',
  already_filed: 'Already filed',
  conflict: 'Conflict',
  unmapped: 'Not mapped',
  ignored: 'Ignored',
  before_start: 'Before go-live',
  history: 'Saved as history',
  invalid_date: 'Bad date',
  duplicate: 'Repeat',
  error: 'Error',
};

/** True when the file name looks like an Excel workbook the importer reads. */
export function isTrackerFileName(name: string): boolean {
  return /\.xlsx$/i.test(name.trim());
}
