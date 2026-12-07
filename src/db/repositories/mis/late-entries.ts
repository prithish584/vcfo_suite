import 'server-only';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '@/db/client';
import { misBooks, misLateRequests, misMonths, misTeamMembers, misVersions, profiles, type MisLateRequestItem } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { emailButton, emailParagraph, escapeHtml, renderEmailDocument } from '@/lib/email/email-layout';
import { sendEmail } from '@/lib/email/send-email';
import { siteUrl } from '@/lib/site-url';
import { applyLate, closeDayLabel, closesAt, diffLate, lateEntriesOf, prevMonthKey, reportState } from '@/lib/mis/close';
import { monthLabel } from '@/lib/mis/format';
import type { LateItem, MisLateEntries, MisReportState, MisSnapshot } from '@/lib/mis/model';
import { assembleDraft } from '@/lib/mis/snapshot';
import { firmAdmins } from '../board-meetings/shared';
import { createNotificationsForUsers } from '../notifications';
import { loadDraftInput } from './dashboard';
import { conflict, ensureMonth, forbidden, invalid, managesAll, MONTH, notFound, scopedBook, UUID, type BookRow, type MonthRow } from './shared';

/**
 * MIS — the month close and its late entries (owner, 7 Dec 2026; the rules are in
 * `src/lib/mis/close.ts`).
 *
 *  - `systemMonthReport` is what every export draws for a month the rule applies to: the live
 *    month until the close, then the frozen month with its approved late items, and in both cases
 *    last month's late entries as their own section.
 *  - A month freezes on first use after its close (`ensureClosed`): opening the dashboard, an
 *    upload or an export. There is no timer, so nothing is lost when Inngest is not running.
 *  - Anyone who can edit the book asks; the firm-wide admins and the MIS team decide each item.
 */

export type { LateEntriesDto, LateItemStatus, LateRequestDto } from '@/lib/mis/wire';
import type { LateEntriesDto, LateRequestDto } from '@/lib/mis/wire';

const key = (m: MonthRow) => String(m.month).slice(0, 7);

/** The month as the dashboard computes it now. `ytd: false` when only the figures are compared. */
async function liveSnapshot(book: BookRow, m: MonthRow, opts: { ytd?: boolean } = {}): Promise<MisSnapshot> {
  return assembleDraft(await loadDraftInput(book, m, opts)).snapshot;
}

/**
 * The month as it stood at its close, frozen on first use after the close; null before the close
 * or for a month the rule does not cover. Two callers at once keep the first freeze.
 */
export async function ensureClosed(book: BookRow, m: MonthRow, now: Date = new Date()): Promise<{ snapshot: MisSnapshot; closedAt: Date } | null> {
  if (reportState(key(m), now) !== 'closed') return null;
  if (m.closedSnapshot && m.closedAt) return { snapshot: m.closedSnapshot, closedAt: m.closedAt };
  const snapshot = await liveSnapshot(book, m);
  const [row] = await db
    .update(misMonths)
    .set({ closedSnapshot: snapshot, closedAt: now })
    .where(and(eq(misMonths.id, m.id), isNull(misMonths.closedSnapshot)))
    .returning({ closedSnapshot: misMonths.closedSnapshot, closedAt: misMonths.closedAt });
  if (row?.closedSnapshot && row.closedAt) return { snapshot: row.closedSnapshot, closedAt: row.closedAt };
  const [again] = await db.select({ closedSnapshot: misMonths.closedSnapshot, closedAt: misMonths.closedAt }).from(misMonths).where(eq(misMonths.id, m.id)).limit(1);
  return again?.closedSnapshot && again.closedAt ? { snapshot: again.closedSnapshot, closedAt: again.closedAt } : null;
}

/** Freezes a month by its id before anything changes it, when it has closed (uploads call this). */
export async function freezeIfClosed(monthId: string): Promise<void> {
  const [m] = await db.select().from(misMonths).where(eq(misMonths.id, monthId)).limit(1);
  if (!m || m.closedSnapshot || reportState(key(m)) !== 'closed') return;
  const [book] = await db.select().from(misBooks).where(eq(misBooks.id, m.bookId)).limit(1);
  if (book) await ensureClosed(book, m);
}

/** Freezes the month before `month` when it has closed: called when a month is opened or changed. */
export async function ensurePreviousClosed(book: BookRow, month: string): Promise<void> {
  const prev = prevMonthKey(month);
  if (reportState(prev) !== 'closed') return;
  await ensureClosed(book, await ensureMonth(book.id, prev));
}

async function requestsOf(monthId: string) {
  return db.select().from(misLateRequests).where(eq(misLateRequests.monthId, monthId)).orderBy(asc(misLateRequests.requestedAt));
}

/** The approved items of a month, the latest decision per item winning. */
function approvedOf(requests: Array<typeof misLateRequests.$inferSelect>): LateItem[] {
  const last = new Map<string, MisLateRequestItem>();
  for (const r of requests) for (const i of r.items) if (i.status !== 'pending') last.set(i.key, i);
  return [...last.values()].filter((i) => i.status === 'approved').map(({ status: _s, ...i }) => i);
}

/** The closed month with its approved late items folded in, or null before the close. */
async function closedReport(book: BookRow, m: MonthRow): Promise<{ snapshot: MisSnapshot; closedAt: Date; approved: LateItem[]; requests: Array<typeof misLateRequests.$inferSelect> } | null> {
  const closed = await ensureClosed(book, m);
  if (!closed) return null;
  const requests = await requestsOf(m.id);
  const approved = approvedOf(requests);
  return { snapshot: applyLate(closed.snapshot, approved), closedAt: closed.closedAt, approved, requests };
}

/** A closed month's late entries not approved into it, or null when there are none. */
async function lateEntriesOfMonth(book: BookRow, month: string): Promise<MisLateEntries | null> {
  if (reportState(month) !== 'closed') return null;
  const m = await ensureMonth(book.id, month);
  const report = await closedReport(book, m);
  if (!report) return null;
  const items = diffLate(report.snapshot, await liveSnapshot(book, m, { ytd: false }));
  return items.length ? lateEntriesOf(month, report.closedAt, report.snapshot, items) : null;
}

/**
 * SYSTEM (the caller has checked access): the report the exports draw for a month the close covers,
 * or null for an earlier month, whose exports still read its published version.
 */
export async function systemMonthReport(book: BookRow, month: string): Promise<MisSnapshot | null> {
  const state = reportState(month);
  if (!state) return null;
  const m = await ensureMonth(book.id, month);
  const lateEntries = await lateEntriesOfMonth(book, prevMonthKey(month));
  if (state !== 'closed') {
    const live = await liveSnapshot(book, m);
    return { ...live, report: { state, closesAt: closesAt(month).toISOString(), approved: 0 }, lateEntries };
  }
  const report = (await closedReport(book, m))!;
  return { ...report.snapshot, report: { state, closesAt: report.closedAt.toISOString(), approved: report.approved.length }, lateEntries };
}

/** The same, for a signed-in reader of the book. */
export async function getMonthReport(ctx: AuthContext, bookId: string, month: string): Promise<MisSnapshot | null> {
  if (!MONTH.test(month ?? '')) throw invalid('bad_month');
  const { book } = await scopedBook(ctx, bookId);
  return systemMonthReport(book, month);
}

/** What an export draws: the snapshot, and the version it came from when it is a published one. */
export type ResolvedReport = { snapshot: MisSnapshot; seq: number | null; versionId: string | null };

/**
 * The report an export, email or preview draws, from a version id or a month. A month the close
 * covers always gives its month report, whatever version was asked for, so an old link still
 * follows the rule; an earlier month gives the version asked for, or its latest published one.
 */
export async function resolveReport(ctx: AuthContext, bookId: string, opts: { versionId?: string | null; month?: string | null }): Promise<ResolvedReport> {
  const { book } = await scopedBook(ctx, bookId);
  if (opts.versionId) {
    if (!UUID.test(opts.versionId)) throw notFound();
    const [v] = await db.select().from(misVersions).where(eq(misVersions.id, opts.versionId)).limit(1);
    if (!v || v.bookId !== book.id) throw notFound();
    const report = await systemMonthReport(book, v.snapshot.month);
    return report ? { snapshot: report, seq: null, versionId: null } : { snapshot: v.snapshot, seq: v.seq, versionId: v.id };
  }
  const month = opts.month ?? '';
  if (!MONTH.test(month)) throw invalid('version_required');
  const report = await systemMonthReport(book, month);
  if (report) return { snapshot: report, seq: null, versionId: null };
  const m = await ensureMonth(book.id, month);
  if (!m.publishedVersionId) throw conflict('not_published');
  const [v] = await db.select().from(misVersions).where(eq(misVersions.id, m.publishedVersionId)).limit(1);
  if (!v) throw conflict('not_published');
  return { snapshot: v.snapshot, seq: v.seq, versionId: v.id };
}

const requestDto = (r: typeof misLateRequests.$inferSelect): LateRequestDto => ({
  id: r.id,
  status: r.status === 'decided' ? 'decided' : 'pending',
  reason: r.reason,
  items: r.items,
  requestedByName: r.requestedByName,
  requestedAt: r.requestedAt.toISOString(),
  decidedByName: r.decidedByName,
  decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
});

/** The month's late entries, each with where it stands, and its requests: the Late entries dialog. */
export async function getLateEntries(ctx: AuthContext, bookId: string, month: string): Promise<LateEntriesDto> {
  if (!MONTH.test(month ?? '')) throw invalid('bad_month');
  const { book } = await scopedBook(ctx, bookId);
  const canApprove = await managesAll(ctx);
  const state = reportState(month);
  const empty: LateEntriesDto = { month, state, closesAt: state ? closesAt(month).toISOString() : null, closeDay: state ? closeDayLabel(month) : null, items: [], ebitda: 0, pat: 0, approved: 0, requests: [], canRequest: false, canApprove };
  if (state !== 'closed') return empty;
  const m = await ensureMonth(book.id, month);
  const report = (await closedReport(book, m))!;
  const items = diffLate(report.snapshot, await liveSnapshot(book, m, { ytd: false }));
  const late = lateEntriesOf(month, report.closedAt, report.snapshot, items);
  const lastStatus = new Map<string, MisLateRequestItem['status']>();
  for (const r of report.requests) for (const i of r.items) lastStatus.set(i.key, i.status);
  return {
    ...empty,
    items: items.map((i) => ({ ...i, status: lastStatus.get(i.key) === 'pending' ? 'pending' : lastStatus.get(i.key) === 'rejected' ? 'rejected' : 'new' })),
    ebitda: late.ebitda,
    pat: late.pat,
    approved: report.approved.length,
    requests: [...report.requests].reverse().map(requestDto),
    canRequest: true,
  };
}

/** Who decides late entries: the firm-wide admins and the MIS team. */
async function approvers(): Promise<Array<{ id: string; email: string; name: string }>> {
  const admins = await firmAdmins();
  const team = await db
    .select({ id: profiles.id, email: profiles.email, name: profiles.name })
    .from(misTeamMembers)
    .innerJoin(profiles, eq(profiles.id, misTeamMembers.userId))
    .where(and(eq(profiles.status, 'active'), isNull(profiles.removedAt)));
  const out = new Map<string, { id: string; email: string; name: string }>();
  for (const p of [...admins, ...team]) out.set(p.id, { id: p.id, email: p.email, name: p.name ?? '' });
  return [...out.values()];
}

/** The MIS page for a role: where a notification opens. */
function misHref(role: string, bookId: string, month: string): string {
  const base = role === 'super_admin' ? '/app/super/practice/mis' : role === 'admin' ? '/app/admin/mis' : role === 'intern' ? '/app/lead/mis' : '/app/manager/mis';
  return `${base}?book=${bookId}&month=${month}&late=1`;
}

async function notify(book: BookRow, month: string, people: Array<{ id: string }>, title: string, body: string, actor: AuthContext): Promise<void> {
  if (!people.length) return;
  const roles = await db.select({ id: profiles.id, role: profiles.role }).from(profiles).where(inArray(profiles.id, people.map((p) => p.id)));
  const roleOf = new Map(roles.map((r) => [r.id, r.role as string]));
  await createNotificationsForUsers(
    people.map((p) => ({
      userId: p.id,
      kind: 'mis.late_entries' as const,
      title,
      body,
      engagementId: book.engagementId ?? '',
      companyName: book.orgName,
      href: misHref(roleOf.get(p.id) ?? 'manager', book.id, month),
      actorId: actor.userId,
      actorName: actor.name ?? undefined,
    })),
  ).catch(() => undefined);
}

/** Asks the admins to fold the chosen late entries into the closed month's report. */
export async function requestLateApproval(ctx: AuthContext, bookId: string, month: string, keys: string[], reason: string): Promise<LateRequestDto> {
  const current = await getLateEntries(ctx, bookId, month);
  if (current.state !== 'closed') throw conflict('not_closed');
  const want = new Set(keys);
  const chosen = current.items.filter((i) => want.has(i.key) && i.status !== 'pending');
  if (!chosen.length) throw invalid('nothing_chosen');
  if (!reason.trim()) throw invalid('reason_required');
  const { book } = await scopedBook(ctx, bookId);
  const m = await ensureMonth(book.id, month);
  const [row] = await db
    .insert(misLateRequests)
    .values({
      bookId: book.id,
      monthId: m.id,
      items: chosen.map(({ status: _s, ...i }) => ({ ...i, status: 'pending' as const })),
      reason: reason.trim().slice(0, 500),
      requestedBy: ctx.userId,
      requestedByName: ctx.name ?? '',
    })
    .returning();
  const who = ctx.name || 'A lead';
  const people = (await approvers()).filter((p) => p.id !== ctx.userId);
  await notify(book, month, people, `Late entries for ${monthLabel(month)}: approval asked`, `${who} asks to add ${chosen.length} late ${chosen.length === 1 ? 'entry' : 'entries'} to ${book.orgName}'s ${monthLabel(month)} report.`, ctx);
  await emailPeople(people, `Approve late entries: ${book.orgName} ${monthLabel(month)}`, `${who} asks to add ${chosen.length} late ${chosen.length === 1 ? 'entry' : 'entries'} to ${book.orgName}'s ${monthLabel(month)} MIS report, which closed on ${closeDayLabel(month)}.\n\nReason: ${reason.trim()}\n\n${chosen.map((i) => `- ${i.label} (${i.group}): ${i.change >= 0 ? '+' : ''}${i.change.toLocaleString('en-IN')}`).join('\n')}`, misHref('admin', book.id, month));
  return requestDto(row);
}

/** An admin's decision on each item of a request. Items left out stay pending. */
export async function decideLateRequest(ctx: AuthContext, requestId: string, decisions: Record<string, 'approved' | 'rejected'>): Promise<LateRequestDto> {
  if (!UUID.test(requestId ?? '')) throw notFound();
  const [r] = await db.select().from(misLateRequests).where(eq(misLateRequests.id, requestId)).limit(1);
  if (!r) throw notFound();
  const { book } = await scopedBook(ctx, r.bookId);
  if (!(await managesAll(ctx))) throw forbidden('admin_only');
  const items = r.items.map((i) => (i.status === 'pending' && decisions[i.key] ? { ...i, status: decisions[i.key] } : i));
  const done = items.every((i) => i.status !== 'pending');
  const [row] = await db
    .update(misLateRequests)
    .set({ items, status: done ? 'decided' : 'pending', decidedBy: ctx.userId, decidedByName: ctx.name ?? '', decidedAt: new Date() })
    .where(eq(misLateRequests.id, r.id))
    .returning();
  const [m] = await db.select().from(misMonths).where(eq(misMonths.id, r.monthId)).limit(1);
  const month = m ? key(m) : '';
  const approved = items.filter((i) => i.status === 'approved' && decisions[i.key]).length;
  const rejected = items.filter((i) => i.status === 'rejected' && decisions[i.key]).length;
  if (r.requestedBy && r.requestedBy !== ctx.userId && (approved || rejected)) {
    const [p] = await db.select({ id: profiles.id, email: profiles.email, name: profiles.name }).from(profiles).where(eq(profiles.id, r.requestedBy)).limit(1);
    const text = `${ctx.name || 'An admin'} approved ${approved} and rejected ${rejected} late ${approved + rejected === 1 ? 'entry' : 'entries'} for ${book.orgName}'s ${monthLabel(month)} report.`;
    if (p) {
      await notify(book, month, [p], `Late entries for ${monthLabel(month)}: decided`, text, ctx);
      await emailPeople([{ email: p.email, name: p.name ?? '' }], `Late entries decided: ${book.orgName} ${monthLabel(month)}`, text, misHref('manager', book.id, month));
    }
  }
  return requestDto(row);
}

/** A short email to each person in the app's email shell; a failed send never blocks the request. */
async function emailPeople(people: Array<{ email: string; name: string }>, subject: string, text: string, path: string): Promise<void> {
  if (!people.length) return;
  const link = `${siteUrl()}${path}`;
  const paras = text.split(/\n{2,}/).map((p) => emailParagraph(escapeHtml(p).replace(/\n/g, '<br />'))).join('');
  const html = renderEmailDocument({ brand: 'sbc', title: subject, bodyHtml: `${paras}${emailButton('Open the late entries', link, { size: 'lg' })}` });
  await Promise.all(people.map((p) => sendEmail({ to: p.email, subject, html, text: `${text}\n\nOpen: ${link}`, purpose: 'mis.late_entries' }).catch(() => undefined)));
}
