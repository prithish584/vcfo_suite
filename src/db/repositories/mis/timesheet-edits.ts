import 'server-only';
import { eq, isNotNull, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { misMonths, misTimesheetHours, misTimesheetRows, misUploads } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import type { StaffKind } from '@/lib/mis/model';
import { invalid, notFound, UUID } from './shared';
import { scopedUpload } from './uploads';

/**
 * MIS — changing a stored timesheet row in the app (owner, 3 Dec 2026: "give us an option to edit
 * later, so we should not upload excels again and again if there is any change"). A person corrects
 * one person's gross pay, kind or client hours on the upload that is already there; the file in S3
 * stays as it was uploaded, and the row is marked as edited with who did it.
 *
 * >>> ACCESS CONTROL <<<
 *   The same rule as applying an upload (`scopedUpload`): the firm-wide admins, the MIS team, the
 *   book's manager and its editors. A row in any other book reads as not found.
 *
 * A published version is not touched. The dashboard's draft is computed on read from the applied
 * upload's rows (dashboard.ts), and a version is a frozen snapshot (versions.ts), so an edit shows
 * in the draft at once and reaches readers only when the month is published again. Nothing else is
 * needed for a month that already has a published version.
 */

export type TimesheetRowPatch = {
  /** The person's gross pay for the month; null clears it. */
  gross?: number | null;
  kind?: StaffKind;
  /** The total hours as the timesheet states them; null clears it. Left out with `hours`, it becomes their sum. */
  timesheetHours?: number | null;
  /** Client column → hours. Replaces every client hour of the row; a column at 0 or left out is removed. */
  hours?: Record<string, number>;
};

export const MAX_ROW_COLUMNS = 200;

const round2 = (n: number) => Math.round(n * 100) / 100;
const amount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** Checks the client hours and returns them with trimmed names, rounded, without the empty columns. */
function cleanHours(hours: Record<string, number>): Array<[string, number]> {
  const entries = Object.entries(hours ?? {});
  if (entries.length > MAX_ROW_COLUMNS) throw invalid('too_many_columns');
  const out = new Map<string, number>();
  for (const [name, h] of entries) {
    const column = name.trim();
    if (!column || column.length > 200 || out.has(column)) throw invalid('bad_column');
    if (!amount(h)) throw invalid('bad_hours');
    out.set(column, round2(h));
  }
  return [...out].filter(([, h]) => h > 0);
}

/** Changes one stored timesheet row. The upload must be staged or applied; a discarded one is refused. */
export async function updateTimesheetRow(ctx: AuthContext, rowId: string, patch: TimesheetRowPatch): Promise<void> {
  if (!UUID.test(rowId ?? '')) throw notFound();
  const [row] = await db.select().from(misTimesheetRows).where(eq(misTimesheetRows.id, rowId)).limit(1);
  if (!row) throw notFound();
  const upload = await scopedUpload(ctx, row.uploadId);
  if (upload.kind !== 'timesheet') throw notFound();
  if (upload.status === 'discarded') throw invalid('discarded');

  const set: Partial<typeof misTimesheetRows.$inferInsert> = {};
  if (patch.gross !== undefined) {
    if (patch.gross !== null && !amount(patch.gross)) throw invalid('bad_gross');
    set.gross = patch.gross === null ? null : String(round2(patch.gross));
  }
  if (patch.kind !== undefined) {
    if (patch.kind !== 'fte' && patch.kind !== 'consultant') throw invalid('bad_kind');
    set.staffKind = patch.kind;
  }
  if (patch.timesheetHours !== undefined) {
    if (patch.timesheetHours !== null && !amount(patch.timesheetHours)) throw invalid('bad_hours');
    set.timesheetHours = patch.timesheetHours === null ? null : String(round2(patch.timesheetHours));
  }
  const cells = patch.hours === undefined ? null : cleanHours(patch.hours);
  if (cells && patch.timesheetHours === undefined) set.timesheetHours = String(round2(cells.reduce((s, [, h]) => s + h, 0)));
  if (Object.keys(set).length === 0 && !cells) throw invalid('nothing_to_change');

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(misTimesheetRows)
      .set({ ...set, editedAt: now, editedBy: ctx.userId })
      .where(eq(misTimesheetRows.id, row.id));
    if (cells) {
      await tx.delete(misTimesheetHours).where(eq(misTimesheetHours.rowId, row.id));
      if (cells.length) await tx.insert(misTimesheetHours).values(cells.map(([columnName, h]) => ({ rowId: row.id, columnName, hours: String(h) })));
    }
    // The upload's totals follow its rows, so the upload card and the edited count stay true.
    const [totals] = await tx
      .select({
        edited: sql<number>`count(*) filter (where ${isNotNull(misTimesheetRows.editedAt)})::int`,
        gross: sql<string | null>`sum(${misTimesheetRows.gross})`,
        hours: sql<string | null>`sum(${misTimesheetRows.timesheetHours})`,
      })
      .from(misTimesheetRows)
      .where(eq(misTimesheetRows.uploadId, upload.id));
    const stats = { ...upload.stats, edited: Number(totals?.edited ?? 0), gross: Number(totals?.gross ?? 0), hours: Number(totals?.hours ?? 0) };
    await tx.update(misUploads).set({ stats }).where(eq(misUploads.id, upload.id));
    // The month's `updatedAt` moves, as on Apply, so the draft on screen is read again.
    await tx.update(misMonths).set({ updatedAt: now }).where(eq(misMonths.id, upload.monthId));
  });
}
