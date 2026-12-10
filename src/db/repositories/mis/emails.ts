import 'server-only';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { misEmailSends, misVersions } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { isEmailAddress } from '@/lib/email/recipient-input';
import { templateOf, type MisEmailEdits } from '@/lib/mis/email-template';
import type { EmailRecipient, MisEmailTemplate } from '@/lib/mis/model';
import { updateBookSettings } from './books';
import { invalid, managedBook, notFound, scopedBook, UUID } from './shared';

/**
 * MIS — the emails a book's MIS was sent in (docs/specs/mis/PLAN.md, section 4; the Sent tab).
 * A send always carries a published version. The firm-wide admins and the book's manager send;
 * the row is written as `sending` first because the email goes out after the response.
 */

export type SendRow = typeof misEmailSends.$inferSelect;

export type Recipients = { to: EmailRecipient[]; cc: EmailRecipient[]; bcc: EmailRecipient[] };

const MAX_RECIPIENTS = 50;

/** Trims, lower-cases, drops duplicates across To/Cc/Bcc (To wins, then Cc) and refuses a bad address. */
export function cleanMisRecipients(r: Recipients): Recipients {
  const seen = new Set<string>();
  const clean = (list: EmailRecipient[]) =>
    list
      .map((x) => ({ email: x.email.trim().toLowerCase(), name: x.name?.trim() || undefined }))
      .filter((x) => {
        if (!isEmailAddress(x.email)) throw invalid('bad_email');
        if (seen.has(x.email)) return false;
        seen.add(x.email);
        return true;
      });
  const out = { to: clean(r.to ?? []), cc: clean(r.cc ?? []), bcc: clean(r.bcc ?? []) };
  if (out.to.length === 0) throw invalid('to_required');
  if (out.to.length + out.cc.length + out.bcc.length > MAX_RECIPIENTS) throw invalid('too_many_recipients');
  return out;
}

export async function recordMisSend(
  ctx: AuthContext,
  bookId: string,
  input: { versionId: string | null; subject: string } & Recipients,
): Promise<SendRow> {
  const book = await managedBook(ctx, bookId);
  // A month under the close is sent as it stands, not as a version (owner, 7 Dec 2026): no version id then.
  if (input.versionId !== null) {
    if (!UUID.test(input.versionId ?? '')) throw invalid('version_required');
    const [v] = await db.select({ bookId: misVersions.bookId }).from(misVersions).where(eq(misVersions.id, input.versionId)).limit(1);
    if (!v || v.bookId !== book.id) throw invalid('version_required');
  }
  const subject = input.subject?.trim().replace(/\s+/g, ' ');
  if (!subject) throw invalid('subject_required');
  const r = cleanMisRecipients(input);
  const [row] = await db
    .insert(misEmailSends)
    .values({ bookId: book.id, versionId: input.versionId, toList: r.to, ccList: r.cc, bccList: r.bcc, subject: subject.slice(0, 250), status: 'sending', sentBy: ctx.userId })
    .returning();
  return row;
}

/** Job and after-response only (no session): records how a send ended. */
export async function finishMisSend(sendId: string, outcome: { status: 'sent' | 'failed'; error?: string }): Promise<void> {
  await db.update(misEmailSends).set({ status: outcome.status, error: outcome.error?.slice(0, 300) ?? null }).where(eq(misEmailSends.id, sendId));
}

export async function getMisSendStatus(ctx: AuthContext, sendId: string): Promise<Pick<SendRow, 'id' | 'status' | 'error'>> {
  if (!UUID.test(sendId ?? '')) throw notFound();
  const [row] = await db.select().from(misEmailSends).where(eq(misEmailSends.id, sendId)).limit(1);
  if (!row) throw notFound();
  await scopedBook(ctx, row.bookId);
  return { id: row.id, status: row.status, error: row.error };
}

export async function listMisSends(ctx: AuthContext, bookId: string): Promise<SendRow[]> {
  const { book } = await scopedBook(ctx, bookId);
  return db.select().from(misEmailSends).where(eq(misEmailSends.bookId, book.id)).orderBy(desc(misEmailSends.sentAt)).limit(100);
}

/** The MIS email as this client's senders last saved it, or null for the default email. */
export async function misEmailTemplate(ctx: AuthContext, bookId: string): Promise<MisEmailTemplate | null> {
  const { book } = await scopedBook(ctx, bookId);
  return book.settings.emailTemplate ?? null;
}

/**
 * Keeps one send's choices as the client's template for its next months (owner, 10 Dec 2026). Only
 * people who may send (the book's manager, the MIS team and the firm-wide admins) may save it. The
 * month's message and decision notes are not kept.
 */
export async function saveMisEmailTemplate(ctx: AuthContext, bookId: string, edits: MisEmailEdits): Promise<MisEmailTemplate> {
  const emailTemplate = templateOf(edits);
  await updateBookSettings(ctx, bookId, { settings: { emailTemplate } });
  return emailTemplate;
}

/** "Same as last time": the recipients of the book's last successful send. */
export async function lastRecipients(ctx: AuthContext, bookId: string): Promise<Recipients | null> {
  const sends = await listMisSends(ctx, bookId);
  const last = sends.find((s) => s.status === 'sent');
  return last ? { to: last.toList, cc: last.ccList, bcc: last.bccList } : null;
}
