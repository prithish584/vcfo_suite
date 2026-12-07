import 'server-only';
import { and, eq, gte, inArray, lt } from 'drizzle-orm';
import { db } from '@/db/client';
import { misCfoNotes, misMonths, misTbLines, misTimesheetHours, misTimesheetRows, misVersions } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import type { NoteCategory, NoteFlag, Statement, TbLine, TimesheetRow } from '@/lib/mis/model';
import { closeDayLabel, closeRuleApplies, closesAt, reportState } from '@/lib/mis/close';
import type { MonthCloseDto } from '@/lib/mis/wire';
import { clientRows } from '@/lib/mis/sections';
import { assembleDraft, type Draft, type DraftInput } from '@/lib/mis/snapshot';
import { fyStart, type YtdPart } from '@/lib/mis/ytd';
import { splitRow, type PreviousMonth } from '@/lib/mis/timesheet/split';
import { columnsOf, masterOf } from './master';
import { ledgerMapOf, ohAllocationOf, reportHeadsOf, serviceLinesOf } from './setup';
import { ensureMonth, num, scopedBook, type BookRow, type MonthRow } from './shared';
import { ensureClosed, ensurePreviousClosed } from './late-entries';
import { appliedUpload, type UploadRow } from './uploads';

/**
 * MIS — the month as the dashboard shows it before publishing (docs/specs/mis/PLAN.md, section 3).
 * Everything is computed on read from the applied uploads, the set-up and the master; nothing here
 * is stored. Publishing (versions.ts) freezes the same snapshot.
 */

export type DraftMonth = Omit<Draft, 'splits'> & {
  monthId: string;
  manages: boolean;
  /** Per-employee split: for the firm-wide admins and the book's manager only, else null. */
  splits: Draft['splits'] | null;
  uploads: { tb: UploadRow | null; timesheet: UploadRow | null; sales: UploadRow | null };
  publishedVersionId: string | null;
  close: MonthCloseDto | null;
};

/** Hides per-employee salaries from anyone who does not manage the book. */
export function redactDraft(draft: Draft, manages: boolean): Pick<DraftMonth, 'splits' | 'unmatched'> {
  return {
    splits: manages ? draft.splits : null,
    unmatched: manages ? draft.unmatched : draft.unmatched.map((r) => ({ ...r, gross: null })),
  };
}

function previousMonthKey(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

async function tbOf(upload: UploadRow | null): Promise<DraftInput['tb']> {
  if (!upload) return null;
  const rows = await db.select().from(misTbLines).where(eq(misTbLines.uploadId, upload.id));
  const lines: TbLine[] = rows.map((r) => ({
    ledger: r.ledger,
    opening: num(r.opening) ?? 0,
    debit: num(r.debit) ?? 0,
    credit: num(r.credit) ?? 0,
    closing: num(r.closing) ?? 0,
    monthAmount: num(r.monthAmount) ?? 0,
    closingSigned: num(r.closingSigned) ?? 0,
  }));
  return { lines, periodText: upload.stats.periodText ?? null, debit: upload.stats.debit ?? 0, credit: upload.stats.credit ?? 0 };
}

async function timesheetOf(upload: UploadRow | null): Promise<(DraftInput['timesheet'] & { employeeIds: Map<number, string | null> }) | null> {
  if (!upload) return null;
  const rows = await db.select().from(misTimesheetRows).where(eq(misTimesheetRows.uploadId, upload.id));
  const ids = rows.map((r) => r.id);
  const cells = ids.length ? await db.select().from(misTimesheetHours).where(inArray(misTimesheetHours.rowId, ids)) : [];
  const columns: string[] = [];
  const hoursByRow = new Map<string, Record<string, number>>();
  for (const c of cells) {
    if (!columns.includes(c.columnName)) columns.push(c.columnName);
    hoursByRow.set(c.rowId, { ...(hoursByRow.get(c.rowId) ?? {}), [c.columnName]: num(c.hours) ?? 0 });
  }
  const out: TimesheetRow[] = rows
    .sort((a, b) => a.sourceRow - b.sourceRow)
    .map((r) => ({
      // The stored row's id, its kind and whether a person changed it, so the salary screen can edit the row in place.
      rowId: r.id,
      kind: r.staffKind === 'consultant' ? 'consultant' : 'fte',
      edited: r.editedAt !== null,
      sourceRow: r.sourceRow,
      rawCode: r.rawCode,
      rawName: r.rawName,
      gross: num(r.gross),
      timesheetHours: num(r.timesheetHours),
      hours: hoursByRow.get(r.id) ?? {},
    }));
  return { rows: out, columns, eor: upload.stats?.eor ?? [], employeeIds: new Map(rows.map((r) => [r.sourceRow, r.employeeId])) };
}

/**
 * The earlier months of the financial year, for YTD (src/lib/mis/ytd.ts): each month's published
 * version when it has one, else its draft when a trial balance is applied. Months with neither are
 * left out, and the YTD names them as missing.
 */
async function priorMonthsOf(book: BookRow, month: string): Promise<YtdPart[]> {
  const rows = await db
    .select()
    .from(misMonths)
    .where(and(eq(misMonths.bookId, book.id), gte(misMonths.month, `${fyStart(month)}-01`), lt(misMonths.month, `${month}-01`)));
  const parts: YtdPart[] = [];
  for (const pm of rows) {
    const key = pm.month.slice(0, 7);
    // A month under the close counts as it stands now, late entries included (owner, 7 Dec 2026).
    if (pm.publishedVersionId && !closeRuleApplies(key)) {
      const [v] = await db.select({ snapshot: misVersions.snapshot }).from(misVersions).where(eq(misVersions.id, pm.publishedVersionId)).limit(1);
      if (v) {
        parts.push({ month: key, statement: v.snapshot.statement, clients: clientRows(v.snapshot) });
        continue;
      }
    }
    if (!(await appliedUpload(pm.id, 'tb'))) continue;
    const draft = assembleDraft(await loadDraftInput(book, pm, { ytd: false }));
    parts.push({ month: key, statement: draft.snapshot.statement, clients: clientRows(draft.snapshot) });
  }
  return parts;
}

/**
 * Everything `assembleDraft` needs for one month. Internal: the caller has scoped the book.
 * `ytd: false` skips the earlier months, for a draft built only to feed another month's YTD.
 */
export async function loadDraftInput(book: BookRow, m: MonthRow, opts: { ytd?: boolean } = {}): Promise<DraftInput> {
  const month = m.month.slice(0, 7);
  const serviceLines = await serviceLinesOf(book.id);
  const heads = await reportHeadsOf(book.id);
  const ledgerMap = await ledgerMapOf(book.id);
  const ohAllocation = await ohAllocationOf(book.id, m.id, book.settings.defaultOhAllocation);
  const tb = await tbOf(await appliedUpload(m.id, 'tb'));
  const ts = await timesheetOf(await appliedUpload(m.id, 'timesheet'));
  const salesUpload = await appliedUpload(m.id, 'sales');
  const sales: DraftInput['sales'] = salesUpload?.stats.revenueSource && salesUpload.stats.parties ? { source: salesUpload.stats.revenueSource, parties: salesUpload.stats.parties } : null;
  const master = await masterOf(book.id);
  const columnSetup = await columnsOf(book.id);

  // Last month: its published statement for the KPI deltas, and its salary split for the flags.
  let previousStatement: Statement | null = null;
  let previousSalary: Map<string, PreviousMonth> | undefined;
  const [prev] = await db
    .select()
    .from(misMonths)
    .where(and(eq(misMonths.bookId, book.id), eq(misMonths.month, `${previousMonthKey(month)}-01`)))
    .limit(1);
  if (prev?.publishedVersionId) {
    const [v] = await db.select({ snapshot: misVersions.snapshot }).from(misVersions).where(eq(misVersions.id, prev.publishedVersionId)).limit(1);
    previousStatement = v?.snapshot.statement ?? null;
  }
  if (prev) {
    const prevTs = await timesheetOf(await appliedUpload(prev.id, 'timesheet'));
    if (prevTs) {
      previousSalary = new Map();
      for (const r of prevTs.rows) {
        const id = prevTs.employeeIds.get(r.sourceRow);
        if (id) previousSalary.set(id, { hours: r.hours, costPerHour: splitRow(r, null).costPerHour });
      }
    }
  }

  const notes = await db
    .select({ category: misCfoNotes.category, flag: misCfoNotes.flag, text: misCfoNotes.text, sort: misCfoNotes.sort })
    .from(misCfoNotes)
    .where(and(eq(misCfoNotes.monthId, m.id), eq(misCfoNotes.status, 'accepted')));

  return {
    orgName: book.orgName,
    month,
    currency: book.currency,
    serviceLines,
    heads,
    ledgerMap,
    ohAllocation,
    hiddenViews: book.settings.hiddenViews,
    dashboardStyle: book.settings.dashboardStyle,
    tb,
    timesheet: ts ? { rows: ts.rows, columns: ts.columns, eor: ts.eor } : null,
    sales,
    master,
    columnSetup,
    previousSalary,
    previousStatement,
    priorMonths: opts.ytd === false ? undefined : await priorMonthsOf(book, month),
    tallyNetProfit: num(m.tallyNetProfit),
    checkNotes: m.checkNotes ?? {},
    acceptedNotes: notes.sort((a, b) => a.sort - b.sort).map((n) => ({ category: n.category as NoteCategory, flag: n.flag as NoteFlag, text: n.text })),
  };
}

export async function getDraftMonth(ctx: AuthContext, bookId: string, month: string): Promise<DraftMonth> {
  const { book, manages } = await scopedBook(ctx, bookId);
  const m = await ensureMonth(book.id, month);
  // Opening a month freezes it, and the month before, when their close has passed (src/lib/mis/close.ts).
  await ensureClosed(book, m);
  await ensurePreviousClosed(book, month);
  const input = await loadDraftInput(book, m);
  const draft = assembleDraft(input);
  const uploads = { tb: await appliedUpload(m.id, 'tb'), timesheet: await appliedUpload(m.id, 'timesheet'), sales: await appliedUpload(m.id, 'sales') };
  return {
    ...draft,
    ...redactDraft(draft, manages),
    monthId: m.id,
    manages,
    uploads,
    publishedVersionId: m.publishedVersionId,
    close: monthClose(month),
  };
}

/** Where the month stands under the close, or null before the rule (src/lib/mis/close.ts). */
export function monthClose(month: string, now: Date = new Date()): MonthCloseDto | null {
  const state = reportState(month, now);
  return state ? { state, closesAt: closesAt(month).toISOString(), closeDay: closeDayLabel(month) } : null;
}

/** Saves the month's Tally net profit (for the cross-check) and the notes that explain checks. */
export async function updateMonthChecks(ctx: AuthContext, bookId: string, month: string, patch: { tallyNetProfit?: number | null; checkNotes?: Record<string, string> }): Promise<void> {
  const { book } = await scopedBook(ctx, bookId);
  const m = await ensureMonth(book.id, month);
  const set: Partial<typeof misMonths.$inferInsert> = { updatedAt: new Date() };
  if (patch.tallyNetProfit !== undefined) set.tallyNetProfit = patch.tallyNetProfit === null ? null : String(patch.tallyNetProfit);
  if (patch.checkNotes) {
    const merged = { ...(m.checkNotes ?? {}) };
    for (const [code, note] of Object.entries(patch.checkNotes)) {
      if (note.trim()) merged[code] = note.trim().slice(0, 500);
      else delete merged[code];
    }
    set.checkNotes = merged;
  }
  await db.update(misMonths).set(set).where(eq(misMonths.id, m.id));
}
