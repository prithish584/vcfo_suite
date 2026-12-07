/**
 * MIS (30 Nov 2026, docs/specs/mis/PLAN.md, section 1). Re-exported from src/db/schema.ts so
 * drizzle-kit and the repositories see one schema. Additive only: new tables, no change to old ones.
 *
 * Circular import note: this file is evaluated BEFORE schema.ts's body, so `profiles` and
 * `engagements` may only be touched lazily, inside `.references(() => base.x.id)` callbacks.
 *
 * One MIS "book" is one client organisation's monthly management report, run by one manager (like a
 * receivables sheet). Checks and the draft dashboard are computed on read from the applied uploads,
 * the ledger map and the allocation; only a published version is frozen (`mis_versions.snapshot`).
 *
 * Tables:
 *  - mis_books              — the client organisation, its manager, currency and settings.
 *  - mis_book_editors       — extra staff (a project lead) who may edit a book.
 *  - mis_service_lines      — TA, BSS, Workspace … (`line`) and overhead pools such as Corporate.
 *  - mis_report_heads       — the P&L heads, each with a type and a service line.
 *  - mis_ledger_map         — Tally ledger → report head, remembered across months.
 *  - mis_months             — one row per book and month: Tally net profit, check notes, notes job.
 *  - mis_uploads            — every uploaded file (trial balance, entomo timesheet or sales file) and its state.
 *  - mis_tb_lines           — the ledgers of a trial balance upload.
 *  - mis_employees          — the employee master: code, department, fixed service line, sub-line.
 *  - mis_employee_aliases   — names an employee appears under in uploads.
 *  - mis_employee_periods   — service-line moves, so history keeps the old line.
 *  - mis_timesheet_columns  — the client columns of the timesheet and what each one is.
 *  - mis_timesheet_rows     — one row per employee per timesheet upload.
 *  - mis_timesheet_hours    — hours per client cell.
 *  - mis_oh_alloc           — corporate overhead % per service line per month.
 *  - mis_versions           — what Update published; the email and the Excel pack read only these.
 *  - mis_cfo_notes          — AI-drafted and hand-written CFO notes.
 *  - mis_team_members       — staff who manage every MIS book whatever their role.
 *  - mis_email_sends        — each MIS email sent (the Sent tab).
 *  - mis_share_links        — the read-only link to a month's published MIS, for the user's seniors.
 *  - mis_share_views        — each opening of a share link.
 *  - mis_late_requests      — a lead's request to fold late entries into a closed month.
 */
import { boolean, date, index, integer, jsonb, numeric, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import * as base from './schema';
import type { EmailRecipient, LateItem, MisSettings, MisSnapshot } from '@/lib/mis/model';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();
const money = (name: string) => numeric(name, { precision: 16, scale: 2 });
const hours = (name: string) => numeric(name, { precision: 8, scale: 2 });

export const misBooks = pgTable(
  'mis_books',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgName: text('org_name').notNull(),
    /** The engagement this client is, when it has one; an MIS book can exist without. */
    engagementId: uuid('engagement_id').references(() => base.engagements.id, { onDelete: 'set null' }),
    /** The one staff member who runs and publishes this book. Firm-wide admins may also. */
    managerUserId: uuid('manager_user_id').references(() => base.profiles.id, { onDelete: 'set null' }),
    currency: text('currency').notNull().default('INR'),
    /** The first month of the reporting year, for YTD. */
    firstMonth: date('first_month'),
    settings: jsonb('settings').$type<MisSettings>().notNull().default({}),
    createdBy: uuid('created_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => ({
    managerIdx: index('mis_books_manager_idx').on(t.managerUserId),
  }),
);

/** Extra staff who may read and edit one book, besides its manager and the firm-wide admins. */
export const misBookEditors = pgTable(
  'mis_book_editors',
  {
    bookId: uuid('book_id')
      .notNull()
      .references(() => misBooks.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => base.profiles.id, { onDelete: 'cascade' }),
    addedBy: uuid('added_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.bookId, t.userId] }),
    userIdx: index('mis_book_editors_user_idx').on(t.userId),
  }),
);

/**
 * The MIS team (owner, 30 Nov 2026): staff who manage every book whatever their app role, as a
 * firm-wide admin does inside MIS only. Added by an admin on the MIS page or with `npm run mis:team`.
 */
export const misTeamMembers = pgTable('mis_team_members', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => base.profiles.id, { onDelete: 'cascade' }),
  addedBy: uuid('added_by').references(() => base.profiles.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
});

export const misServiceLines = pgTable(
  'mis_service_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookId: uuid('book_id')
      .notNull()
      .references(() => misBooks.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    /** line | overhead_pool. */
    kind: text('kind').notNull().default('line'),
    sort: integer('sort').notNull().default(0),
    active: boolean('active').notNull().default(true),
  },
  (t) => ({
    codeIdx: uniqueIndex('mis_service_lines_book_code_idx').on(t.bookId, t.code),
  }),
);

export const misReportHeads = pgTable(
  'mis_report_heads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookId: uuid('book_id')
      .notNull()
      .references(() => misBooks.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** revenue | direct | overhead | other_income | depreciation | interest | tax | cash | not_in_mis. */
    type: text('type').notNull(),
    serviceLineId: uuid('service_line_id').references(() => misServiceLines.id, { onDelete: 'set null' }),
    sort: integer('sort').notNull().default(0),
  },
  (t) => ({
    nameIdx: uniqueIndex('mis_report_heads_book_name_idx').on(t.bookId, t.name),
  }),
);

/** Ledger name (lower case, spaces collapsed: `ledgerKey`) → report head. */
export const misLedgerMap = pgTable(
  'mis_ledger_map',
  {
    bookId: uuid('book_id')
      .notNull()
      .references(() => misBooks.id, { onDelete: 'cascade' }),
    ledgerKey: text('ledger_key').notNull(),
    ledgerName: text('ledger_name').notNull(),
    reportHeadId: uuid('report_head_id')
      .notNull()
      .references(() => misReportHeads.id, { onDelete: 'cascade' }),
    updatedBy: uuid('updated_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    updatedAt: updatedAt(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.bookId, t.ledgerKey] }),
  }),
);

export type MisNotesJob = { status: 'queued' | 'running' | 'done' | 'failed'; startedAt: string; error?: string };

export const misMonths = pgTable(
  'mis_months',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookId: uuid('book_id')
      .notNull()
      .references(() => misBooks.id, { onDelete: 'cascade' }),
    /** The first day of the month. */
    month: date('month').notNull(),
    /** The version a reader sees. No foreign key, to keep the two tables acyclic. */
    publishedVersionId: uuid('published_version_id'),
    /** Net profit typed in from Tally for the cross-check, if any. */
    tallyNetProfit: money('tally_net_profit'),
    /** Check code → the note that explains it. */
    checkNotes: jsonb('check_notes').$type<Record<string, string>>().notNull().default({}),
    /** The last "Generate notes" run, for the card's progress. */
    notesJob: jsonb('notes_job').$type<MisNotesJob>(),
    /**
     * The month as it stood at its close, 11:59 pm IST on the 5th of the next month (owner, 7 Dec
     * 2026, `src/lib/mis/close.ts`). Frozen on first use after the close; its exports draw this.
     */
    closedSnapshot: jsonb('closed_snapshot').$type<MisSnapshot>(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => ({
    monthIdx: uniqueIndex('mis_months_book_month_idx').on(t.bookId, t.month),
  }),
);

export type MisUploadStats = {
  rows: number;
  periodText?: string | null;
  sheetName?: string | null;
  debit?: number;
  credit?: number;
  gross?: number;
  hours?: number;
  columns?: number;
  warnings?: string[];
  /** Where the file came from: an entomo or Tally file a person uploaded (`upload`), or a sheet from Zoho, uploaded as a Zoho export or fetched by Sync from Zoho (`zoho`). */
  source?: 'upload' | 'zoho';
  /** Sales file (kind `sales`): which system wrote it, and the revenue per client before GST. Kept here, not in a table of its own, so client revenue needs no migration. */
  revenueSource?: 'tally' | 'zoho';
  parties?: Array<{ name: string; revenue: number }>;
  total?: number;
  /** Zoho Books Profit and Loss by cost centre: each cost centre's own costs (salaries, legal and so on charged to it). Kept for client EBITDA; not used by the dashboard yet. */
  partyCosts?: Array<{ name: string; cost: number }>;
  /** Timesheet from a pay register and a day-by-day timesheet: the two file names, and the hours counted from entries not yet approved. */
  files?: string[];
  draft?: { entries: number; hours: number };
  /** The pay register's EOR staff per client (gross earnings added up by cost center), charged in full to that client. */
  eor?: Array<{ client: string; people: number; gross: number }>;
  /** Timesheet rows a person changed in the app after the upload. */
  edited?: number;
};

export const misUploads = pgTable(
  'mis_uploads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookId: uuid('book_id')
      .notNull()
      .references(() => misBooks.id, { onDelete: 'cascade' }),
    monthId: uuid('month_id')
      .notNull()
      .references(() => misMonths.id, { onDelete: 'cascade' }),
    /** tb | timesheet | sales (the month's sales file, for client revenue). */
    kind: text('kind').notNull(),
    fileName: text('file_name').notNull(),
    /** The file as uploaded, in S3 (`mis/<bookId>/<month>/<uploadId>.xlsx`). */
    storageKey: text('storage_key').notNull(),
    sheetName: text('sheet_name'),
    stats: jsonb('stats').$type<MisUploadStats>().notNull(),
    /** staged | applied | discarded. One applied upload per month and kind. */
    status: text('status').notNull().default('staged'),
    uploadedBy: uuid('uploaded_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    appliedAt: timestamp('applied_at', { withTimezone: true }),
  },
  (t) => ({
    monthIdx: index('mis_uploads_month_idx').on(t.monthId, t.kind, t.status),
  }),
);

export const misTbLines = pgTable(
  'mis_tb_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    uploadId: uuid('upload_id')
      .notNull()
      .references(() => misUploads.id, { onDelete: 'cascade' }),
    ledger: text('ledger').notNull(),
    opening: money('opening').notNull(),
    debit: money('debit').notNull(),
    credit: money('credit').notNull(),
    closing: money('closing').notNull(),
    monthAmount: money('month_amount').notNull(),
    closingSigned: money('closing_signed').notNull(),
  },
  (t) => ({
    uploadIdx: index('mis_tb_lines_upload_idx').on(t.uploadId),
  }),
);

export const misEmployees = pgTable(
  'mis_employees',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookId: uuid('book_id')
      .notNull()
      .references(() => misBooks.id, { onDelete: 'cascade' }),
    employeeCode: text('employee_code'),
    name: text('name').notNull(),
    department: text('department'),
    /** The hand-kept "Revised Category", e.g. "BSS - HR Ops". */
    category: text('category'),
    /** The fixed service line; changes are kept in mis_employee_periods. */
    serviceLineId: uuid('service_line_id').references(() => misServiceLines.id, { onDelete: 'set null' }),
    subLine: text('sub_line'),
    active: boolean('active').notNull().default(true),
    leftMonth: date('left_month'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => ({
    codeIdx: uniqueIndex('mis_employees_book_code_idx').on(t.bookId, t.employeeCode),
  }),
);

export const misEmployeeAliases = pgTable(
  'mis_employee_aliases',
  {
    bookId: uuid('book_id')
      .notNull()
      .references(() => misBooks.id, { onDelete: 'cascade' }),
    /** `nameKey(name)`: lower case, dots and extra spaces removed. */
    aliasKey: text('alias_key').notNull(),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => misEmployees.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.bookId, t.aliasKey] }),
    employeeIdx: index('mis_employee_aliases_employee_idx').on(t.employeeId),
  }),
);

export const misEmployeePeriods = pgTable(
  'mis_employee_periods',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => misEmployees.id, { onDelete: 'cascade' }),
    /** The first month the line below applies. */
    fromMonth: date('from_month').notNull(),
    serviceLineId: uuid('service_line_id').references(() => misServiceLines.id, { onDelete: 'set null' }),
    subLine: text('sub_line'),
    department: text('department'),
    createdBy: uuid('created_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => ({
    employeeIdx: index('mis_employee_periods_employee_idx').on(t.employeeId, t.fromMonth),
  }),
);

export const misTimesheetColumns = pgTable(
  'mis_timesheet_columns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookId: uuid('book_id')
      .notNull()
      .references(() => misBooks.id, { onDelete: 'cascade' }),
    /** `columnKey(name)`. */
    columnKey: text('column_key').notNull(),
    columnName: text('column_name').notNull(),
    /** customer | internal | presales. */
    kind: text('kind').notNull().default('customer'),
    /** Groups several columns into one customer (two sites of one client). */
    customerName: text('customer_name'),
  },
  (t) => ({
    keyIdx: uniqueIndex('mis_timesheet_columns_book_key_idx').on(t.bookId, t.columnKey),
  }),
);

export const misTimesheetRows = pgTable(
  'mis_timesheet_rows',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    uploadId: uuid('upload_id')
      .notNull()
      .references(() => misUploads.id, { onDelete: 'cascade' }),
    sourceRow: integer('source_row').notNull(),
    employeeId: uuid('employee_id').references(() => misEmployees.id, { onDelete: 'set null' }),
    rawCode: text('raw_code'),
    rawName: text('raw_name').notNull(),
    gross: money('gross'),
    timesheetHours: hours('timesheet_hours'),
    /** fte | consultant, from the pay register. Null (every upload before 3 Dec 2026, and files that do not say) reads as fte. */
    staffKind: text('staff_kind'),
    /** Set when a person changes the row in the app after the upload, with who did it. */
    editedAt: timestamp('edited_at', { withTimezone: true }),
    editedBy: uuid('edited_by').references(() => base.profiles.id, { onDelete: 'set null' }),
  },
  (t) => ({
    uploadIdx: index('mis_timesheet_rows_upload_idx').on(t.uploadId),
  }),
);

export const misTimesheetHours = pgTable(
  'mis_timesheet_hours',
  {
    rowId: uuid('row_id')
      .notNull()
      .references(() => misTimesheetRows.id, { onDelete: 'cascade' }),
    /** The column exactly as in the sheet; matched to mis_timesheet_columns by `columnKey`. */
    columnName: text('column_name').notNull(),
    hours: hours('hours').notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.rowId, t.columnName] }),
  }),
);

export const misOhAlloc = pgTable(
  'mis_oh_alloc',
  {
    monthId: uuid('month_id')
      .notNull()
      .references(() => misMonths.id, { onDelete: 'cascade' }),
    serviceLineId: uuid('service_line_id')
      .notNull()
      .references(() => misServiceLines.id, { onDelete: 'cascade' }),
    /** Share of the corporate pool, 0..1. */
    pct: numeric('pct', { precision: 7, scale: 6 }).notNull(),
    basis: text('basis'),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.monthId, t.serviceLineId] }),
  }),
);

export const misVersions = pgTable(
  'mis_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookId: uuid('book_id')
      .notNull()
      .references(() => misBooks.id, { onDelete: 'cascade' }),
    monthId: uuid('month_id')
      .notNull()
      .references(() => misMonths.id, { onDelete: 'cascade' }),
    /** 1, 2, 3 … per month. */
    seq: integer('seq').notNull(),
    snapshot: jsonb('snapshot').$type<MisSnapshot>().notNull(),
    note: text('note').notNull().default(''),
    publishedBy: uuid('published_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    publishedByName: text('published_by_name').notNull().default(''),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    seqIdx: uniqueIndex('mis_versions_month_seq_idx').on(t.monthId, t.seq),
    bookIdx: index('mis_versions_book_idx').on(t.bookId, t.publishedAt),
  }),
);

export const misCfoNotes = pgTable(
  'mis_cfo_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    monthId: uuid('month_id')
      .notNull()
      .references(() => misMonths.id, { onDelete: 'cascade' }),
    /** margin | lines | customers | salaries | cash | checks | tax | other. */
    category: text('category').notNull(),
    /** info | needs_decision. */
    flag: text('flag').notNull().default('info'),
    text: text('text').notNull(),
    /** ai | ai_edited | manual. */
    source: text('source').notNull(),
    /** draft | accepted | dropped. Only accepted notes go into a version and the email. */
    status: text('status').notNull().default('draft'),
    signalIds: jsonb('signal_ids').$type<string[]>().notNull().default([]),
    /** ok | failed: every number in the text was found in the facts, or not. */
    numberCheck: text('number_check'),
    model: text('model'),
    promptVersion: text('prompt_version'),
    sort: integer('sort').notNull().default(0),
    createdBy: uuid('created_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    acceptedBy: uuid('accepted_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => ({
    monthIdx: index('mis_cfo_notes_month_idx').on(t.monthId, t.status),
  }),
);

export const misEmailSends = pgTable(
  'mis_email_sends',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookId: uuid('book_id')
      .notNull()
      .references(() => misBooks.id, { onDelete: 'cascade' }),
    versionId: uuid('version_id').references(() => misVersions.id, { onDelete: 'set null' }),
    toList: jsonb('to_list').$type<EmailRecipient[]>().notNull().default([]),
    ccList: jsonb('cc_list').$type<EmailRecipient[]>().notNull().default([]),
    bccList: jsonb('bcc_list').$type<EmailRecipient[]>().notNull().default([]),
    subject: text('subject').notNull(),
    /** sending | sent | failed. The send finishes after the response, so the row is written first. */
    status: text('status').notNull().default('sending'),
    error: text('error'),
    sentBy: uuid('sent_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    bookIdx: index('mis_email_sends_book_idx').on(t.bookId, t.sentAt),
  }),
);

/**
 * A read-only link to one month's published MIS (owner, 2 Dec 2026): anyone with the link may open
 * `/mis/s/<token>`, view it, change the chart views and download the PDF or Excel. One live link
 * per month; making a new one revokes the old. It always shows the month's latest published
 * version and never per-person pay.
 */
export const misShareLinks = pgTable(
  'mis_share_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookId: uuid('book_id')
      .notNull()
      .references(() => misBooks.id, { onDelete: 'cascade' }),
    monthId: uuid('month_id')
      .notNull()
      .references(() => misMonths.id, { onDelete: 'cascade' }),
    /** The random, URL-safe part of the link. */
    token: text('token').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    viewCount: integer('view_count').notNull().default(0),
    lastViewedAt: timestamp('last_viewed_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    tokenIdx: uniqueIndex('mis_share_links_token_idx').on(t.token),
    monthIdx: index('mis_share_links_month_idx').on(t.monthId),
  }),
);

/** One late item in an approval request, with the admin's decision. */
export type MisLateRequestItem = LateItem & { status: 'pending' | 'approved' | 'rejected' };

/**
 * A lead's request to fold chosen late entries into a closed month's own report (owner, 7 Dec
 * 2026). The items are kept as they were when asked, with each one's decision; an approved item
 * goes into the month's exports and leaves the next month's "Late entries" section.
 */
export const misLateRequests = pgTable(
  'mis_late_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookId: uuid('book_id')
      .notNull()
      .references(() => misBooks.id, { onDelete: 'cascade' }),
    monthId: uuid('month_id')
      .notNull()
      .references(() => misMonths.id, { onDelete: 'cascade' }),
    items: jsonb('items').$type<MisLateRequestItem[]>().notNull().default([]),
    reason: text('reason').notNull().default(''),
    /** pending until every item is decided, then decided. */
    status: text('status').notNull().default('pending'),
    requestedBy: uuid('requested_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    requestedByName: text('requested_by_name').notNull().default(''),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
    decidedBy: uuid('decided_by').references(() => base.profiles.id, { onDelete: 'set null' }),
    decidedByName: text('decided_by_name').notNull().default(''),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
  },
  (t) => ({
    monthIdx: index('mis_late_requests_month_idx').on(t.monthId, t.status),
  }),
);

/** One row per opening of a share link, so the sharer sees how often and when it was opened. */
export const misShareViews = pgTable(
  'mis_share_views',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    linkId: uuid('link_id')
      .notNull()
      .references(() => misShareLinks.id, { onDelete: 'cascade' }),
    viewedAt: timestamp('viewed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    linkIdx: index('mis_share_views_link_idx').on(t.linkId, t.viewedAt),
  }),
);
