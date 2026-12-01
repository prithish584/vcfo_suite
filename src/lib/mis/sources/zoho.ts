import 'server-only';

import { getBook, MisError, stageTimesheetUpload, type StagedUpload } from '@/db/repositories/mis';
import type { AuthContext } from '@/auth/guards';
import type { ZohoTimesheetSource } from '../model';

/**
 * MIS — Sync from Zoho (owner, 1 Dec 2026): the second way in for the month's entomo-style sheet,
 * beside Upload entomo and Upload Zoho export on the Dashboard. A sync stages the sheet exactly as an upload does, with
 * `source: 'zoho'`, so it goes through the same reader, the same new-person and new-column cards
 * and the same Apply. Nothing from Zoho reaches the month until a person applies it.
 *
 * Where the sheet lives in Zoho is still to be decided by the owner (a WorkDrive file, a Zoho
 * Sheet, or People timesheets). Until a book has `settings.zohoTimesheet`, Sync answers
 * `zoho_not_set_up`; a source of a kind whose reader is not written yet answers
 * `zoho_source_not_ready`. Add the reader to `READERS` when the owner says where the sheet is.
 */

export type ZohoSheet = { fileName: string; bytes: Uint8Array };
type Reader = (ctx: AuthContext, source: ZohoTimesheetSource) => Promise<ZohoSheet>;

/** One reader per kind of Zoho source; none is written yet. */
export const READERS: Partial<Record<ZohoTimesheetSource['kind'], Reader>> = {};

export async function syncTimesheetFromZoho(ctx: AuthContext, bookId: string, month: string, readers = READERS): Promise<StagedUpload> {
  const { book } = await getBook(ctx, bookId);
  const source = book.settings?.zohoTimesheet ?? null;
  if (!source) throw new MisError(409, 'zoho_not_set_up');
  const read = readers[source.kind];
  if (!read) throw new MisError(409, 'zoho_source_not_ready');
  const sheet = await read(ctx, source);
  return stageTimesheetUpload(ctx, book.id, { fileName: sheet.fileName, bytes: sheet.bytes, month, source: 'zoho' });
}
