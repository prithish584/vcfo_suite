import 'server-only';
import { and, desc, eq, ne } from 'drizzle-orm';
import { db } from '@/db/client';
import { misMonths, misTbLines, misTimesheetHours, misTimesheetRows, misUploads, type MisUploadStats } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { reportState } from '@/lib/mis/close';
import { ledgerKey } from '@/lib/mis/model';
import { parseTallyTrialBalance, TbImportError } from '@/lib/mis/tb/parse-tally-tb';
import { parseZohoTrialBalance } from '@/lib/mis/tb/parse-zoho-tb';
import { matchTimesheet } from '@/lib/mis/timesheet/match';
import { zipSync } from 'fflate';
import { parseClientRevenue, SalesImportError } from '@/lib/mis/sales/parse-client-revenue';
import { readCostCentrePl, type CostCentrePl } from '@/lib/mis/sales/parse-cost-centre-pl';
import { periodDates } from '@/lib/mis/tb/parse-tally-tb';
import { detectEntomoFile, parseEntomoPair, type EntomoPair } from '@/lib/mis/timesheet/entomo-pair';
import { stageSortedFiles, type SkippedFile } from '@/lib/mis/uploads/sort-files';
import { MAX_ZIP_FILES } from '@/lib/mis/uploads/unzip';
import { parseEntomoTimesheet, TimesheetImportError, type EntomoTimesheet } from '@/lib/mis/timesheet/parse-entomo';
import { putObject } from '@/storage/s3';
import { freezeIfClosed } from './late-entries';
import { columnsOf, masterOf } from './master';
import { ledgerMapOf } from './setup';
import { ensureMonth, invalid, MisError, MONTH, notFound, scopedBook, UUID, type BookRow } from './shared';
import { looksLikeZohoTrialBalance } from '@/lib/mis/tb/detect-zoho-tb';
import { mirrorMisFilesToSharepoint } from '@/lib/sharepoint/mirror-upload';

/**
 * MIS — uploaded files. Every upload is kept (the file in S3, its rows in the database) and starts
 * `staged`; Apply makes it the month's file of that kind and retires the one before; Discard sets
 * it aside. The dashboard reads only the applied trial balance and the applied timesheet.
 */

export type UploadKind = 'tb' | 'timesheet' | 'sales';
export type UploadRow = typeof misUploads.$inferSelect;

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export type StagedUpload = {
  upload: UploadRow;
  month: string;
  /** Trial balance: ledgers with no report head yet. */
  unmappedLedgers?: string[];
  /** Timesheet: people not in the master, and client columns not set up. */
  newEmployees?: Array<{ sourceRow: number; rawName: string; rawCode: string | null; gross: number | null; timesheetHours: number | null }>;
  ambiguous?: Array<{ sourceRow: number; rawName: string }>;
  newColumns?: string[];
  /** Timesheet: the sheets in the file, for the sheet picker. */
  sheets?: Array<{ name: string; month: string | null }>;
};

function storageKey(bookId: string, month: string, uploadId: string, ext = 'xlsx'): string {
  return `mis/${bookId}/${month}/${uploadId}.${ext}`;
}

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function checkFile(bytes: Uint8Array) {
  if (bytes.length === 0) throw invalid('file_required');
  if (bytes.length > MAX_UPLOAD_BYTES) throw invalid('too_large');
}

async function insertUpload(ctx: AuthContext, values: typeof misUploads.$inferInsert, bytes: Uint8Array, contentType = XLSX_TYPE): Promise<UploadRow> {
  const [upload] = await db.insert(misUploads).values(values).returning();
  await putObject(upload.storageKey, bytes, contentType);
  // A file pulled from Zoho is not a client upload, so only uploaded files go to SharePoint.
  if (values.stats?.source !== 'zoho') {
    await mirrorMisFilesToSharepoint(ctx, upload.bookId, values.storageKey.split('/')[2] ?? '', [{ key: upload.storageKey, fileName: upload.fileName, contentType, size: bytes.byteLength }]);
  }
  return upload;
}

/** Reads a Tally trial balance and stages it for the month it covers (or `month` when given). */
export async function stageTbUpload(ctx: AuthContext, bookId: string, file: { fileName: string; bytes: Uint8Array; month?: string }): Promise<StagedUpload> {
  const { book } = await scopedBook(ctx, bookId);
  checkFile(file.bytes);
  // A Tally trial balance first; a file that is not one is tried as a Zoho Books trial balance (owner, 3 Dec 2026).
  let tb;
  let warnings: string[] = [];
  let source: MisUploadStats['source'] = 'upload';
  try {
    tb = await parseTallyTrialBalance(file.bytes);
  } catch (e) {
    if (!(e instanceof TbImportError)) throw e;
    const zoho = e.code === 'not_trial_balance' ? await parseZohoTrialBalance(file.bytes) : null;
    if (!zoho) throw invalid(e.code);
    tb = zoho;
    warnings = zoho.warnings;
    source = 'zoho';
  }
  const month = file.month ?? tb.month;
  if (!month || !MONTH.test(month)) throw invalid('month_required');
  const m = await ensureMonth(book.id, month);
  const id = crypto.randomUUID();
  const stats: MisUploadStats = { rows: tb.lines.length, periodText: tb.periodText, sheetName: tb.sheetName, debit: tb.totals.debit, credit: tb.totals.credit, source };
  if (warnings.length) stats.warnings = warnings;
  const upload = await insertUpload(
    ctx,
    { id, bookId: book.id, monthId: m.id, kind: 'tb', fileName: file.fileName.slice(0, 200), storageKey: storageKey(book.id, month, id), sheetName: tb.sheetName, stats, uploadedBy: ctx.userId },
    file.bytes,
  );
  await db.insert(misTbLines).values(
    tb.lines.map((l) => ({
      uploadId: upload.id,
      ledger: l.ledger,
      opening: String(l.opening),
      debit: String(l.debit),
      credit: String(l.credit),
      closing: String(l.closing),
      monthAmount: String(l.monthAmount),
      closingSigned: String(l.closingSigned),
    })),
  );
  const map = await ledgerMapOf(book.id);
  const unmappedLedgers = tb.lines.filter((l) => !map[ledgerKey(l.ledger)]).map((l) => l.ledger);
  return { upload, month, unmappedLedgers };
}

/**
 * One file is the allocation sheet. When it is not, the refusal says which half of the two-file
 * month it is, so the screen can ask for the other one.
 */
async function parseOneTimesheetFile(bytes: Uint8Array, opts: { month?: string; sheet?: string }): Promise<EntomoTimesheet> {
  try {
    return await parseEntomoTimesheet(bytes, opts);
  } catch (e) {
    if (!(e instanceof TimesheetImportError) || e.code !== 'no_timesheet') throw e;
    const kind = await detectEntomoFile(bytes);
    if (kind === 'pay_register') throw new TimesheetImportError('need_timesheet_file');
    if (kind === 'timesheet_log') throw new TimesheetImportError('need_pay_register');
    throw e;
  }
}

export type TimesheetUploadFile = { fileName: string; bytes: Uint8Array };

/**
 * Reads the pay register and the day-by-day timesheet for the month the files themselves are for
 * (the pay register's dates, else the month with the most timesheet entries), so a person looking at
 * November who uploads October's files gets October. Only files that name no month are read for the
 * month on screen.
 */
async function readPair(files: TimesheetUploadFile[], screenMonth: string | undefined): Promise<EntomoPair> {
  const list = files.map((f) => ({ name: f.fileName, bytes: f.bytes }));
  try {
    return await parseEntomoPair(list, {});
  } catch (e) {
    if (!(e instanceof TimesheetImportError) || e.code !== 'month_required' || !screenMonth) throw e;
    return parseEntomoPair(list, { month: screenMonth });
  }
}

/**
 * Reads the month's entomo timesheet and stages it. The month comes as one file (the "Cost-Centre
 * TimeSheet Allocation" sheet) or as two (owner, 3 Dec 2026): the pay register and the day-by-day
 * timesheet, in either order, given in `files`. A pay register or a day-by-day timesheet on its own
 * is refused with the code that names the missing half. Both files are kept in S3.
 */
export async function stageTimesheetUpload(
  ctx: AuthContext,
  bookId: string,
  file: { fileName?: string; bytes?: Uint8Array; files?: TimesheetUploadFile[]; month?: string; sheet?: string; source?: 'upload' | 'zoho' },
): Promise<StagedUpload> {
  const { book } = await scopedBook(ctx, bookId);
  const files: TimesheetUploadFile[] = file.files?.length ? file.files : file.bytes ? [{ fileName: file.fileName ?? 'timesheet.xlsx', bytes: file.bytes }] : [];
  if (files.length === 0) throw invalid('file_required');
  if (files.length > MAX_ZIP_FILES) throw invalid('zip_too_many_files');
  for (const f of files) checkFile(f.bytes);
  let t: EntomoTimesheet;
  let draft: MisUploadStats['draft'];
  let eor: MisUploadStats['eor'];
  let pairMonth: string | null = null;
  try {
    if (files.length >= 2) {
      const pair = await readPair(files, file.month);
      t = pair;
      draft = pair.draft;
      eor = pair.eor;
      pairMonth = pair.month;
    } else {
      t = await parseOneTimesheetFile(files[0].bytes, { month: file.sheet ? undefined : file.month, sheet: file.sheet });
    }
  } catch (e) {
    if (e instanceof TimesheetImportError) throw invalid(e.code);
    throw e;
  }
  // The two-file month is filed under the month its files are for, like a trial balance; the single sheet under the month asked for.
  const month = pairMonth ?? file.month ?? t.month;
  if (!month || !MONTH.test(month)) throw invalid('month_required');
  const m = await ensureMonth(book.id, month);
  const [master, columns] = await Promise.all([masterOf(book.id), columnsOf(book.id)]);
  const match = matchTimesheet(t.rows, master, t.columns, columns.map((c) => c.key));

  const id = crypto.randomUUID();
  const gross = t.rows.reduce((s, r) => s + (r.gross ?? 0), 0);
  const hours = t.rows.reduce((s, r) => s + (r.timesheetHours ?? 0), 0);
  const names = files.map((f) => f.fileName.slice(0, 200));
  const stats: MisUploadStats = { rows: t.rows.length, sheetName: t.sheetName, gross, hours, columns: t.columns.length, source: file.source ?? 'upload' };
  if (files.length >= 2) stats.files = names;
  if (draft) stats.draft = draft;
  if (eor?.length) stats.eor = eor;
  // The upload row names the first file and its key; the others sit beside it as `<uploadId>-2.xlsx`, `-3` and so on.
  const upload = await insertUpload(
    ctx,
    { id, bookId: book.id, monthId: m.id, kind: 'timesheet', fileName: names[0], storageKey: storageKey(book.id, month, id), sheetName: t.sheetName, stats, uploadedBy: ctx.userId },
    files[0].bytes,
  );
  for (let i = 1; i < files.length; i++) await putObject(storageKey(book.id, month, `${id}-${i + 1}`), files[i].bytes, XLSX_TYPE);
  if (files.length > 1 && stats.source !== 'zoho') {
    await mirrorMisFilesToSharepoint(
      ctx,
      book.id,
      month,
      files.slice(1).map((f, j) => ({ key: storageKey(book.id, month, `${id}-${j + 2}`), fileName: f.fileName.slice(0, 200), contentType: XLSX_TYPE, size: f.bytes.byteLength })),
    );
  }
  if (t.rows.length) {
    const rows = await db
      .insert(misTimesheetRows)
      .values(
        t.rows.map((r) => ({
          uploadId: upload.id,
          sourceRow: r.sourceRow,
          employeeId: match.matched.get(r.sourceRow) ?? null,
          rawCode: r.rawCode,
          rawName: r.rawName,
          gross: r.gross === null ? null : String(r.gross),
          timesheetHours: r.timesheetHours === null ? null : String(r.timesheetHours),
          staffKind: r.kind ?? null,
        })),
      )
      .returning({ id: misTimesheetRows.id, sourceRow: misTimesheetRows.sourceRow });
    const rowId = new Map(rows.map((r) => [r.sourceRow, r.id]));
    const cells = t.rows.flatMap((r) => Object.entries(r.hours).map(([columnName, h]) => ({ rowId: rowId.get(r.sourceRow)!, columnName, hours: String(h) })));
    if (cells.length) await db.insert(misTimesheetHours).values(cells);
  }
  const brief = (r: (typeof t.rows)[number]) => ({ sourceRow: r.sourceRow, rawName: r.rawName, rawCode: r.rawCode, gross: r.gross, timesheetHours: r.timesheetHours });
  return {
    upload,
    month,
    newEmployees: match.unmatched.map(brief),
    ambiguous: match.ambiguous.map((r) => ({ sourceRow: r.sourceRow, rawName: r.rawName })),
    newColumns: match.newColumns,
    sheets: t.sheets,
  };
}

/**
 * Reads the month's sales file (a Tally sales register or a Zoho Books sales export) and stages it.
 * Revenue per client is kept in the upload's stats; the dashboard sets it beside the entomo staff
 * cost (src/lib/mis/clients.ts). The month is the one on screen, or the Tally period's last month.
 */
export async function stageSalesUpload(ctx: AuthContext, bookId: string, file: { fileName: string; bytes: Uint8Array; month?: string }): Promise<StagedUpload> {
  const { book } = await scopedBook(ctx, bookId);
  checkFile(file.bytes);
  let sales;
  try {
    sales = await parseClientRevenue(file.bytes);
  } catch (e) {
    if (e instanceof SalesImportError) throw invalid(e.code);
    throw e;
  }
  // The period printed in the file wins over the month on screen, as it does for the entomo files.
  const periodMonth = sales.periodText ? periodDates(sales.periodText).to?.slice(0, 7) : undefined;
  const month = periodMonth ?? file.month;
  if (!month || !MONTH.test(month)) throw invalid('month_required');
  const csv = !/\.xlsx?$/i.test(file.fileName) && /\.csv$/i.test(file.fileName);
  return stageSalesParties(ctx, book, {
    month,
    fileName: file.fileName,
    sheetName: sales.sheetName,
    file: { bytes: file.bytes, ext: csv ? 'csv' : 'xlsx', contentType: csv ? 'text/csv' : XLSX_TYPE },
    stats: {
      rows: sales.rows,
      periodText: sales.periodText,
      sheetName: sales.sheetName,
      revenueSource: sales.source,
      parties: sales.parties,
      total: sales.total,
      warnings: sales.warnings.slice(0, 20),
      source: sales.source === 'zoho' ? 'zoho' : 'upload',
    },
  });
}

/**
 * Internal: the caller has scoped the book. Stages revenue per party as the month's client revenue
 * (one `sales` upload, which waits for Apply like any other) and keeps `file` beside it in S3: the
 * uploaded sales file, the zip of cost-centre files, or the JSON summary of a Sync from Zoho.
 */
export async function stageSalesParties(
  ctx: AuthContext,
  book: Pick<BookRow, 'id'>,
  input: { month: string; fileName: string; sheetName?: string | null; file: { bytes: Uint8Array; ext: string; contentType: string }; stats: MisUploadStats },
): Promise<StagedUpload> {
  const m = await ensureMonth(book.id, input.month);
  const id = crypto.randomUUID();
  const upload = await insertUpload(
    ctx,
    {
      id,
      bookId: book.id,
      monthId: m.id,
      kind: 'sales',
      fileName: input.fileName.slice(0, 200),
      storageKey: storageKey(book.id, input.month, id, input.file.ext),
      sheetName: input.sheetName ?? null,
      stats: input.stats,
      uploadedBy: ctx.userId,
    },
    input.file.bytes,
    input.file.contentType,
  );
  return { upload, month: input.month };
}

/**
 * Stages Zoho Books "Profit and Loss" files run per cost centre (one per client) as the month's
 * client revenue (owner, 2 Dec 2026). The files of one month become ONE sales upload: each cost
 * centre is a client, its revenue the Operating Income added up from the account rows, and its own
 * costs are kept beside it in `partyCosts`. A cost centre with costs only (the firm-wide one) is
 * named in a warning. Files for other months are staged as their own upload, one per month. The
 * files are stored together as one zip.
 */
export async function stageCostCentreSales(
  ctx: AuthContext,
  bookId: string,
  files: Array<{ fileName: string; bytes: Uint8Array; pl: CostCentrePl }>,
  screenMonth?: string,
): Promise<StagedUpload[]> {
  const { book } = await scopedBook(ctx, bookId);
  const byMonth = new Map<string, typeof files>();
  for (const f of files) {
    const month = f.pl.month ?? screenMonth;
    if (!month || !MONTH.test(month)) throw invalid('month_required');
    byMonth.set(month, [...(byMonth.get(month) ?? []), f]);
  }
  const out: StagedUpload[] = [];
  for (const [month, group] of [...byMonth].sort((a, b) => a[0].localeCompare(b[0]))) {
    const revenue = new Map<string, number>();
    const costs = new Map<string, number>();
    for (const { pl } of group) {
      revenue.set(pl.costCentre, paiseOf((revenue.get(pl.costCentre) ?? 0) + pl.revenue));
      costs.set(pl.costCentre, paiseOf((costs.get(pl.costCentre) ?? 0) + pl.cost));
    }
    const parties = [...revenue].filter(([, r]) => r !== 0).map(([name, r]) => ({ name, revenue: r })).sort((a, b) => b.revenue - a.revenue);
    if (!parties.length) throw invalid('no_rows');
    const costsOnly = [...revenue].filter(([, r]) => r === 0).map(([name]) => name);
    const warnings = costsOnly.length ? [`No income in ${costsOnly.length} cost ${costsOnly.length === 1 ? 'centre' : 'centres'} (costs only): ${costsOnly.join(', ')}.`] : [];
    const one = group.length === 1;
    const staged = await stageSalesParties(ctx, book, {
      month,
      fileName: one ? group[0].fileName : `Zoho Books P&L by cost centre (${group.length} files)`,
      file: one
        ? { bytes: group[0].bytes, ext: 'xlsx', contentType: XLSX_TYPE }
        : { bytes: zipSync(Object.fromEntries(group.map((f) => [f.fileName, f.bytes]))), ext: 'zip', contentType: 'application/zip' },
      stats: {
        rows: group.length,
        periodText: group[0].pl.periodText,
        sheetName: null,
        revenueSource: 'zoho',
        parties,
        partyCosts: [...costs].map(([name, cost]) => ({ name, cost })),
        total: paiseOf(parties.reduce((t, p) => t + p.revenue, 0)),
        warnings,
        source: 'zoho',
      },
    });
    out.push(staged);
  }
  return out;
}

const paiseOf = (n: number) => Math.round(n * 100) / 100;

/** The upload, if and only if the caller may edit its book; anything else reads as not found. */
export async function scopedUpload(ctx: AuthContext, uploadId: string): Promise<UploadRow> {
  if (!UUID.test(uploadId ?? '')) throw notFound();
  const [upload] = await db.select().from(misUploads).where(eq(misUploads.id, uploadId)).limit(1);
  if (!upload) throw notFound();
  await scopedBook(ctx, upload.bookId);
  return upload;
}

/** True when the upload's month has passed its close; the month is in the storage key (`storageKey`). */
const closedMonth = (u: UploadRow) => reportState(u.storageKey?.split('/')[2] ?? '') === 'closed';

/** Makes the upload the month's file of its kind; the one before is set aside. */
export async function applyUpload(ctx: AuthContext, uploadId: string): Promise<UploadRow> {
  const upload = await scopedUpload(ctx, uploadId);
  if (upload.status === 'discarded') throw invalid('discarded');
  // A closed month is frozen as it stood before this file changes it (src/lib/mis/close.ts).
  if (closedMonth(upload)) await freezeIfClosed(upload.monthId);
  return db.transaction(async (tx) => {
    await tx
      .update(misUploads)
      .set({ status: 'discarded' })
      .where(and(eq(misUploads.monthId, upload.monthId), eq(misUploads.kind, upload.kind), eq(misUploads.status, 'applied'), ne(misUploads.id, upload.id)));
    const [row] = await tx.update(misUploads).set({ status: 'applied', appliedAt: new Date() }).where(eq(misUploads.id, upload.id)).returning();
    await tx.update(misMonths).set({ updatedAt: new Date() }).where(eq(misMonths.id, upload.monthId));
    return row;
  });
}

/** Sets an upload aside. Discarding the applied one leaves the month without a file of that kind. */
export async function discardUpload(ctx: AuthContext, uploadId: string): Promise<void> {
  const upload = await scopedUpload(ctx, uploadId);
  if (upload.status === 'applied' && closedMonth(upload)) await freezeIfClosed(upload.monthId);
  await db.update(misUploads).set({ status: 'discarded' }).where(eq(misUploads.id, upload.id));
}

export async function listUploads(ctx: AuthContext, bookId: string, month: string): Promise<UploadRow[]> {
  const { book } = await scopedBook(ctx, bookId);
  const m = await ensureMonth(book.id, month);
  return db.select().from(misUploads).where(eq(misUploads.monthId, m.id)).orderBy(desc(misUploads.createdAt));
}

/** The month's applied upload of a kind, if any. Internal: the caller has scoped the book. */
export async function appliedUpload(monthId: string, kind: UploadKind): Promise<UploadRow | null> {
  const [row] = await db
    .select()
    .from(misUploads)
    .where(and(eq(misUploads.monthId, monthId), eq(misUploads.kind, kind), eq(misUploads.status, 'applied')))
    .orderBy(desc(misUploads.appliedAt))
    .limit(1);
  return row ?? null;
}

/**
 * "Import Tally / Zoho Books Excel" (owner, 2 Dec 2026): one import for the accounts files, which
 * works out what the file is. A Tally trial balance is staged as the month's trial balance; a Tally
 * Sales Register or a Zoho Books Sales by Customer export as its client revenue. A Zoho Books trial
 * balance is read by `stageTbUpload` (owner, 3 Dec 2026); one that looks like Zoho's but could not be
 * read is 400 `zoho_tb_not_supported`; anything else is 400 `not_accounts_file`. `month` is only used for a sales file (a trial balance carries its period).
 */
export async function stageAccountsUpload(ctx: AuthContext, bookId: string, file: { fileName: string; bytes: Uint8Array; month?: string }): Promise<StagedUpload> {
  const notThis = (e: unknown, codes: string[]) => e instanceof MisError && e.status === 400 && codes.includes(e.code);
  try {
    return await stageTbUpload(ctx, bookId, { fileName: file.fileName, bytes: file.bytes });
  } catch (e) {
    if (!notThis(e, ['not_trial_balance', 'not_xlsx', 'no_rows'])) throw e;
  }
  try {
    return await stageSalesUpload(ctx, bookId, file);
  } catch (e) {
    if (!notThis(e, ['not_sales_file', 'not_xlsx', 'no_rows'])) throw e;
  }
  const pl = await readCostCentrePl(file.bytes);
  if (pl) return (await stageCostCentreSales(ctx, bookId, [{ fileName: file.fileName, bytes: file.bytes, pl }], file.month))[0];
  throw invalid((await looksLikeZohoTrialBalance(file.bytes)) ? 'zoho_tb_not_supported' : 'not_accounts_file');
}

export type StagedBatch = { staged: StagedUpload[]; skipped: SkippedFile[] };

/**
 * Stages a set of the month's files at once: the Excel files of one zip, or two files picked together
 * (owner, 3 Dec 2026: "the zip file can be uploaded from both the tally/zoho or entomo"). Each file
 * is filed by what it is, whichever import it came from; the rules are in
 * `src/lib/mis/uploads/sort-files.ts`. Nothing is applied: each staged upload still waits for Apply.
 * When no file could be staged, the first refusal is thrown as it would be for that file alone.
 */
export async function stageMonthFiles(ctx: AuthContext, bookId: string, input: { files: TimesheetUploadFile[]; month?: string }): Promise<StagedBatch> {
  await scopedBook(ctx, bookId);
  if (input.files.length === 0) throw invalid('file_required');
  if (input.files.length > MAX_ZIP_FILES) throw invalid('zip_too_many_files');
  // Zoho cost-centre P&L files (one per client) are staged together as one client-revenue upload;
  // every other file is sorted file by file.
  const plFiles: Array<{ fileName: string; bytes: Uint8Array; pl: CostCentrePl }> = [];
  const rest: TimesheetUploadFile[] = [];
  for (const f of input.files) {
    const pl = await readCostCentrePl(f.bytes);
    if (pl) plFiles.push({ ...f, pl });
    else rest.push(f);
  }
  const fromPl = plFiles.length ? await stageCostCentreSales(ctx, bookId, plFiles, input.month) : [];
  if (!rest.length) return { staged: fromPl, skipped: [] };
  const out = await stageSortedFiles<StagedUpload>(rest, {
    isEntomo: async (f) => (await detectEntomoFile(f.bytes)) !== null,
    stageAccounts: (f) => stageAccountsUpload(ctx, bookId, { fileName: f.fileName, bytes: f.bytes, month: input.month }),
    stageTimesheet: (files) => stageTimesheetUpload(ctx, bookId, { files, month: input.month }),
    refusalCode: (e) => (e instanceof MisError && e.status === 400 ? e.code : null),
    kindOf: (staged) => staged.upload.kind,
  });
  const order: Record<string, number> = { tb: 0, sales: 1, timesheet: 2 };
  const staged = [...out.staged, ...fromPl].sort((a, b) => (order[a.upload.kind] ?? 9) - (order[b.upload.kind] ?? 9));
  if (staged.length === 0) throw invalid(out.firstRefusal ?? 'not_accounts_file');
  return { staged, skipped: out.skipped };
}
