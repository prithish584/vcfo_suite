import type { Check, EmailRecipient, HeadType, LateItem, MisReportState, MisSnapshot, NoteCategory, NoteFlag, ReportHead, SalarySplit, ServiceLine, ServiceLineKind, TimesheetColumnKind, TimesheetRow } from './model';

/**
 * MIS — the JSON the /api/mis routes answer, as the browser sees it (dates are ISO strings).
 * Kept apart from the repositories so client code never imports server modules.
 */

export type BookDto = { id: string; orgName: string; managerUserId: string | null; engagementId: string | null; currency: string; firstMonth: string | null };

export type UploadDto = {
  id: string;
  kind: 'tb' | 'timesheet' | 'sales';
  fileName: string;
  sheetName: string | null;
  status: 'staged' | 'applied' | 'discarded';
  stats: {
    rows: number;
    periodText?: string | null;
    sheetName?: string | null;
    debit?: number;
    credit?: number;
    gross?: number;
    hours?: number;
    columns?: number;
    source?: 'upload' | 'zoho';
    revenueSource?: 'tally' | 'zoho';
    /** Zoho Books P&L by cost centre: each cost centre's own costs. */
    partyCosts?: Array<{ name: string; cost: number }>;
    parties?: Array<{ name: string; revenue: number }>;
    total?: number;
    warnings?: string[];
    /** A timesheet from a pay register and a day-by-day timesheet: the two file names, and the hours counted from entries still in draft. */
    files?: string[];
    draft?: { entries: number; hours: number };
    /** Timesheet rows a person changed in the app after the upload. */
    edited?: number;
  };
  createdAt: string;
  appliedAt: string | null;
};

export type DraftMonthDto = {
  monthId: string;
  manages: boolean;
  publishable: boolean;
  snapshot: MisSnapshot;
  splits: SalarySplit[] | null;
  unmatched: TimesheetRow[];
  newColumns: string[];
  uploads: { tb: UploadDto | null; timesheet: UploadDto | null; sales?: UploadDto | null };
  publishedVersionId: string | null;
  /** The month close (owner, 7 Dec 2026), or null for a month before the rule. */
  close?: MonthCloseDto | null;
};

/** Where a month stands under the close: its exports need no version, and late entries follow the close. */
export type MonthCloseDto = { state: MisReportState; closesAt: string; closeDay: string };

/** A file of an import that could not be used, with the refusal's code (`misErrorText` gives the words). */
export type SkippedFileDto = { fileName: string; error: string };

export type StagedUploadDto = {
  upload: UploadDto;
  month: string;
  unmappedLedgers?: string[];
  newEmployees?: Array<{ sourceRow: number; rawName: string; rawCode: string | null; gross: number | null; timesheetHours: number | null }>;
  ambiguous?: Array<{ sourceRow: number; rawName: string }>;
  newColumns?: string[];
  sheets?: Array<{ name: string; month: string | null }>;
  /**
   * One import that staged more than one upload (a zip, or the trial balance and the sales file
   * picked together): the rest, in order, each without its own `others`. Each has its own month.
   */
  others?: StagedUploadDto[];
  /** Files in a zip the server could not use, each with the error code that says why. */
  skipped?: SkippedFileDto[];
};

export type EmployeeDto = {
  id: string;
  code: string | null;
  name: string;
  department: string | null;
  category: string | null;
  serviceLineId: string | null;
  subLine: string | null;
  active: boolean;
  leftMonth: string | null;
  aliases: string[];
};

export type ColumnDto = { id: string; key: string; name: string; kind: TimesheetColumnKind; customer: string | null };

export type SetupDto = { serviceLines: ServiceLine[]; reportHeads: ReportHead[]; ledgerMap: Record<string, string>; columns: ColumnDto[] };

export type VersionSummaryDto = { id: string; monthId: string; seq: number; note: string; publishedAt: string; publishedByName: string };

export type NoteDto = {
  id: string;
  category: NoteCategory;
  flag: NoteFlag;
  text: string;
  source: 'ai' | 'ai_edited' | 'manual';
  status: 'draft' | 'accepted' | 'dropped';
  numberCheck: 'ok' | 'failed' | null;
  signalIds: string[];
};

export type NotesJobDto = { status: 'queued' | 'running' | 'done' | 'failed'; startedAt: string; error?: string };

export type SendDto = {
  id: string;
  versionId: string | null;
  toList: EmailRecipient[];
  ccList: EmailRecipient[];
  bccList: EmailRecipient[];
  subject: string;
  status: 'sending' | 'sent' | 'failed';
  error: string | null;
  sentAt: string;
};

export type { Check, HeadType, ServiceLineKind };

/** The month's share link, as GET/POST …/share returns it (src/db/repositories/mis/share.ts). */
export type ShareLinkDto = { id: string; token: string; expiresAt: string | null; viewCount: number; lastViewedAt: string | null; createdAt: string };

/**
 * "Sync from Zoho" for a book, as GET/PUT /api/mis/books/:id/zoho returns it
 * (src/db/repositories/mis/zoho.ts). `configured` is false until the firm's Zoho keys are set;
 * `connected` is true while the firm has a live Zoho connection; `orgs` are the firm's discovered
 * Zoho Books organisations (empty when not connected); `canChoose` is true for whoever manages the book.
 */
export type MisZohoDto = {
  configured: boolean;
  connected: boolean;
  orgId: string | null;
  orgName: string | null;
  orgs: Array<{ id: string; name: string }>;
  canChoose: boolean;
};

/* Month close: a closed month's late entries and their approval requests (src/db/repositories/mis/late-entries.ts). */
export type LateItemStatus = 'new' | 'pending' | 'rejected';
export type LateRequestDto = {
  id: string;
  status: 'pending' | 'decided';
  reason: string;
  items: Array<LateItem & { status: 'pending' | 'approved' | 'rejected' }>;
  requestedByName: string;
  requestedAt: string;
  decidedByName: string;
  decidedAt: string | null;
};
export type LateEntriesDto = {
  month: string;
  state: MisReportState | null;
  closesAt: string | null;
  /** "5 Jan 2027". */
  closeDay: string | null;
  items: Array<LateItem & { status: LateItemStatus }>;
  ebitda: number;
  pat: number;
  approved: number;
  requests: LateRequestDto[];
  canRequest: boolean;
  canApprove: boolean;
};

