import 'server-only';
import { and, asc, eq, max, ne } from 'drizzle-orm';
import { db } from '@/db/client';
import { misBooks, misCfoNotes, misMonths, misVersions, type MisNotesJob } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import type { MisSnapshot, NoteCategory, NoteFlag } from '@/lib/mis/model';
import { assembleDraft } from '@/lib/mis/snapshot';
import { loadDraftInput } from './dashboard';
import { conflict, ensureMonth, invalid, notFound, scopedBook, UUID } from './shared';

/**
 * MIS — CFO notes (docs/specs/mis/PLAN.md, sections 5 and 6, wireframes A–D). The AI writes drafts;
 * staff accept, edit or drop each one. Only accepted notes go into a published version and the
 * email. A draft whose numbers could not all be found in the month's facts (`number_check =
 * failed`) cannot be accepted until someone edits it; an edited or hand-written note is the
 * person's own words and needs no number check.
 */

export type NoteRow = typeof misCfoNotes.$inferSelect;

const CATEGORIES = new Set<NoteCategory>(['margin', 'lines', 'customers', 'salaries', 'cash', 'checks', 'tax', 'other']);
const FLAGS = new Set<NoteFlag>(['info', 'needs_decision']);
const MAX_TEXT = 600;

function cleanText(text: string | undefined): string {
  const t = (text ?? '').trim().replace(/\s+/g, ' ');
  if (!t) throw invalid('text_required');
  return t.slice(0, MAX_TEXT);
}

export async function listNotes(ctx: AuthContext, bookId: string, month: string): Promise<{ notes: NoteRow[]; job: MisNotesJob | null }> {
  const { book } = await scopedBook(ctx, bookId);
  const m = await ensureMonth(book.id, month);
  const notes = await db
    .select()
    .from(misCfoNotes)
    .where(and(eq(misCfoNotes.monthId, m.id), ne(misCfoNotes.status, 'dropped')))
    .orderBy(asc(misCfoNotes.sort));
  return { notes, job: m.notesJob ?? null };
}

async function nextSort(monthId: string): Promise<number> {
  const [{ top }] = await db.select({ top: max(misCfoNotes.sort) }).from(misCfoNotes).where(eq(misCfoNotes.monthId, monthId));
  return (top ?? -1) + 1;
}

/** "Write my own": a person's note is accepted as written. */
export async function createManualNote(
  ctx: AuthContext,
  bookId: string,
  month: string,
  input: { category: NoteCategory; flag: NoteFlag; text: string },
): Promise<NoteRow> {
  const { book } = await scopedBook(ctx, bookId);
  if (!CATEGORIES.has(input.category) || !FLAGS.has(input.flag)) throw invalid('bad_note');
  const text = cleanText(input.text);
  const m = await ensureMonth(book.id, month);
  const now = new Date();
  const [row] = await db
    .insert(misCfoNotes)
    .values({ monthId: m.id, category: input.category, flag: input.flag, text, source: 'manual', status: 'accepted', sort: await nextSort(m.id), createdBy: ctx.userId, acceptedBy: ctx.userId, acceptedAt: now })
    .returning();
  return row;
}

export type NoteAction =
  | { action: 'accept' }
  | { action: 'drop' }
  | { action: 'edit'; text: string; category?: NoteCategory; flag?: NoteFlag };

export async function updateNote(ctx: AuthContext, noteId: string, change: NoteAction): Promise<NoteRow> {
  if (!UUID.test(noteId ?? '')) throw notFound();
  const [note] = await db.select().from(misCfoNotes).where(eq(misCfoNotes.id, noteId)).limit(1);
  if (!note) throw notFound();
  const [m] = await db.select({ bookId: misMonths.bookId }).from(misMonths).where(eq(misMonths.id, note.monthId)).limit(1);
  if (!m) throw notFound();
  await scopedBook(ctx, m.bookId);

  const set: Partial<typeof misCfoNotes.$inferInsert> = { updatedAt: new Date() };
  if (change.action === 'accept') {
    if (note.source === 'ai' && note.numberCheck === 'failed') throw conflict('numbers_unchecked');
    Object.assign(set, { status: 'accepted', acceptedBy: ctx.userId, acceptedAt: new Date() });
  } else if (change.action === 'drop') {
    set.status = 'dropped';
  } else {
    if (change.category && !CATEGORIES.has(change.category)) throw invalid('bad_note');
    if (change.flag && !FLAGS.has(change.flag)) throw invalid('bad_note');
    set.text = cleanText(change.text);
    if (change.category) set.category = change.category;
    if (change.flag) set.flag = change.flag;
    if (note.source === 'ai') set.source = 'ai_edited';
    set.numberCheck = null;
  }
  const [row] = await db.update(misCfoNotes).set(set).where(eq(misCfoNotes.id, note.id)).returning();
  return row;
}

/** Marks a Generate run as queued and returns the month row, for the route to queue the job. */
export async function startNotesJob(ctx: AuthContext, bookId: string, month: string): Promise<{ bookId: string; monthId: string; month: string }> {
  const { book } = await scopedBook(ctx, bookId);
  const m = await ensureMonth(book.id, month);
  if (m.notesJob && (m.notesJob.status === 'queued' || m.notesJob.status === 'running')) {
    const age = Date.now() - new Date(m.notesJob.startedAt).getTime();
    if (age < 5 * 60_000) throw conflict('notes_running');
  }
  await systemSetNotesJob(m.id, { status: 'queued', startedAt: new Date().toISOString() });
  return { bookId: book.id, monthId: m.id, month };
}

/** Job only (no session): records the progress of a Generate run. */
export async function systemSetNotesJob(monthId: string, job: MisNotesJob): Promise<void> {
  await db.update(misMonths).set({ notesJob: job }).where(eq(misMonths.id, monthId));
}

export type DraftNote = { category: NoteCategory; flag: NoteFlag; text: string; signalIds: string[]; numberCheck: 'ok' | 'failed' };

/**
 * Job only (no session): replaces the month's AI drafts with a new set. Accepted notes, edited
 * notes and hand-written notes stay; dropped ones stay dropped.
 */
export async function systemSaveDraftNotes(
  monthId: string,
  drafts: DraftNote[],
  meta: { model: string; promptVersion: string; createdBy: string | null },
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(misCfoNotes).where(and(eq(misCfoNotes.monthId, monthId), eq(misCfoNotes.status, 'draft'), eq(misCfoNotes.source, 'ai')));
    if (drafts.length === 0) return;
    const [{ top }] = await tx.select({ top: max(misCfoNotes.sort) }).from(misCfoNotes).where(eq(misCfoNotes.monthId, monthId));
    const start = (top ?? -1) + 1;
    await tx.insert(misCfoNotes).values(
      drafts.map((d, i) => ({
        monthId,
        category: d.category,
        flag: d.flag,
        text: d.text.slice(0, MAX_TEXT),
        source: 'ai',
        status: 'draft',
        signalIds: d.signalIds,
        numberCheck: d.numberCheck,
        model: meta.model,
        promptVersion: meta.promptVersion,
        sort: start + i,
        createdBy: meta.createdBy,
      })),
    );
  });
}

/**
 * Job only (no session): the month's draft snapshot and last month's published one, which the
 * note generator reads. The route that queued the job already checked the caller's access.
 */
export async function systemNotesContext(monthId: string): Promise<{ now: MisSnapshot; previous: MisSnapshot | null } | null> {
  const [m] = await db.select().from(misMonths).where(eq(misMonths.id, monthId)).limit(1);
  if (!m) return null;
  const [book] = await db.select().from(misBooks).where(eq(misBooks.id, m.bookId)).limit(1);
  if (!book) return null;
  const draft = assembleDraft(await loadDraftInput(book, m));
  const [y, mo] = m.month.slice(0, 7).split('-').map(Number);
  const prevKey = mo === 1 ? `${y - 1}-12-01` : `${y}-${String(mo - 1).padStart(2, '0')}-01`;
  const [prev] = await db.select({ versionId: misMonths.publishedVersionId }).from(misMonths).where(and(eq(misMonths.bookId, book.id), eq(misMonths.month, prevKey))).limit(1);
  let previous: MisSnapshot | null = null;
  if (prev?.versionId) {
    const [v] = await db.select({ snapshot: misVersions.snapshot }).from(misVersions).where(eq(misVersions.id, prev.versionId)).limit(1);
    previous = v?.snapshot ?? null;
  }
  return { now: draft.snapshot, previous };
}
