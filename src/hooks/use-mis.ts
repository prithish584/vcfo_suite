'use client';

/**
 * MIS data (docs/specs/mis/PLAN.md, section 6): TanStack Query over /api/mis. Every route scopes by
 * the caller's AuthContext in its repository. Each write refetches the month, so the dashboard,
 * the checks and the salary grid always show the applied files.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { monthLabel } from '@/lib/mis/format';
import type { StaffKind, TimesheetColumnKind } from '@/lib/mis/model';
import type { MisSnapshot } from '@/lib/mis/model';
import type { EmailRecipient, MisEmailTemplate, NoteCategory, NoteFlag } from '@/lib/mis/model';
import type { MisEmailEdits } from '@/lib/mis/email-template';
import type { LateEntriesDto, LateRequestDto, ShareLinkDto } from '@/lib/mis/wire';
import type { BookDto, DraftMonthDto, EmployeeDto, NoteDto, NotesJobDto, SendDto, SetupDto, StagedUploadDto, UploadDto, VersionSummaryDto } from '@/lib/mis/wire';

const ERROR_TEXT: Record<string, string> = {
  not_found: 'This MIS is not assigned to you.',
  Forbidden: 'Your role cannot open MIS.',
  manager_only: "Only the MIS's manager (or an admin) can do this.",
  admin_only: 'Only an admin can do this.',
  bad_source: 'Choose whether the file is an entomo upload or a Zoho export.',
  bad_month: 'Pick a month.',
  not_published: 'Export this month first: a share link shows the exported (published) MIS.',
  file_required: 'Choose a file.',
  too_large: 'The file is over 10 MB.',
  bad_kind: 'Choose a trial balance, a timesheet or a sales file.',
  not_accounts_file: 'This is not a Tally or Zoho Books file MIS can read. Import the Tally Trial Balance or Sales Register, the Zoho Books Sales by Customer report, or the Zoho Books Profit and Loss run per cost centre (one file per client, or one zip of them), exported as Excel.',
  zoho_tb_not_supported: 'This looks like a Zoho Books trial balance, but MIS could not read its columns. Export Reports › Trial Balance from Zoho Books as Excel (XLSX) with the Account, Net Debit and Net Credit columns, and try again.',
  zoho_not_connected: 'Zoho is not connected yet. A firm admin connects it once in Firm settings > Integrations.',
  zoho_org_not_chosen: "Choose this client's Zoho Books organisation first.",
  zoho_tb_not_available: 'Zoho Books does not give the trial balance to apps yet. Export it from Zoho Books (Reports > Trial Balance > Export as XLSX) and upload it here.',
  zoho_read_failed: 'Zoho could not be read just now. Try again in a minute, or import the Excel instead.',
  zoho_reconnect: 'Zoho needs to be connected again. A firm admin can do it in Firm settings > Integrations.',
  unknown_zoho_org: "That organisation is not one of the firm's Zoho Books organisations. Pick one from the list.",
  bad_what: 'Choose client revenue or the trial balance.',
  not_sales_file: 'This is not a sales file. Upload the Tally Sales Register (Excel) or the Zoho Books Sales by Customer export (Excel or CSV).',
  not_xlsx: 'Export the file from Tally or entomo as Excel (.xlsx).',
  not_trial_balance: 'This is not a Tally trial balance. Export Trial Balance with the month as the period.',
  no_rows: 'The file has no rows to read.',
  no_timesheet:
    'MIS could not find a timesheet in this file. It reads two layouts: the entomo pay register picked together with the Timesheet Comprehensive export, or one Cost-Centre allocation sheet (Employees Name, Gross Earnings, Timesheet Hours, then a column per client).',
  need_timesheet_file: 'This is the pay register. Pick the Timesheet Comprehensive file together with it (hold Ctrl and click both).',
  need_pay_register: 'This is the Timesheet Comprehensive file. Pick the pay register together with it (hold Ctrl and click both).',
  no_hours_in_month: 'Neither file has figures for the month on screen. Check the month at the top of the page, or export both files from entomo for that month.',
  too_many_files: 'Pick one zip, or the files themselves, up to two.',
  zip_too_many_files: 'The zip holds more than 80 Excel files. Split it into two zips and upload each one.',
  one_file_only: 'Pick one file for this import.',
  bad_zip: 'This zip could not be opened.',
  empty_zip: 'This zip has no Excel files in it.',
  zip_too_large: 'This zip is too large once opened. Upload the Excel files themselves.',
  sheet_not_found: 'That month is not in the file. Pick the sheet.',
  month_required: 'The file does not say which month it is for. Open the month on the page first, then import it again.',
  discarded: 'This upload was set aside. Upload the file again.',
  no_mapping_sheet: 'This workbook has no "2. Mapping" sheet.',
  no_alloc_sheet: 'This workbook has no "Sevice Line Alloc" sheet (Employee ID, Employee Name, Department, Revised Category).',
  name_required: 'Enter the name.',
  name_mismatch: 'Type the client name exactly as shown to confirm.',
  code_taken: 'Another employee already has this ID.',
  alias_taken: 'This name already belongs to another employee.',
  from_month_required: 'Pick the month the change starts.',
  unknown_service_line: 'Pick one of the service lines.',
  unknown_report_head: 'Pick one of the report heads.',
  bad_column: 'Choose customer, internal or pre-sales.',
  bad_pct: 'Each share must be between 0 and 100%.',
  checks_failing: 'Fix or explain the failing checks first.',
  ai_unavailable: 'AI notes are not set up here. Write your own notes.',
  notes_running: 'Notes are already being written for this month.',
  numbers_unchecked: 'A number in this note is not in the MIS. Edit it before accepting.',
  text_required: 'Write the note.',
  bad_note: 'Pick a category and a flag.',
  bad_email: 'One of the addresses is not an email address.',
  to_required: 'Add at least one person in To.',
  too_many_recipients: 'Send to 50 people at most.',
  version_required: 'Export the month before sending it.',
  subject_required: 'Write a subject.',
  outlook_not_connected: 'Connect your Outlook first.',
  outlook_reconnect: 'Reconnect your Outlook, then send again.',
  no_account: 'Nobody signs in with this email yet. Invite them first (Firm people), then add them here.',
  not_staff: 'Only staff logins can be on the MIS team.',
  not_closed: 'This month has not closed yet, so it has no late entries.',
  nothing_chosen: 'Tick at least one late entry.',
  reason_required: 'Write why these entries are late.',
};

export class MisApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

export function misErrorText(code: string | undefined): string {
  return (code && ERROR_TEXT[code]) || code || 'Something went wrong. Try again.';
}

/**
 * The message for a failed import. The ones about the month name the month on screen, which the
 * fixed table above cannot know.
 */
export function misUploadErrorText(error: unknown, month: string): string {
  const e = error as { code?: string; message?: string };
  if (e.code === 'no_hours_in_month') return `Neither file has figures for ${monthLabel(month)}. Open the month the files are for, or export both from entomo for ${monthLabel(month)}.`;
  return e.message || misErrorText(e.code);
}

export async function misCall<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new MisApiError(misErrorText(body.error), res.status, body.error);
  return body;
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
});

export const misKeys = {
  books: ['mis', 'books'] as const,
  month: (bookId: string, month: string) => ['mis', 'month', bookId, month] as const,
  setup: (bookId: string) => ['mis', 'setup', bookId] as const,
  employees: (bookId: string) => ['mis', 'employees', bookId] as const,
  uploads: (bookId: string, month: string) => ['mis', 'uploads', bookId, month] as const,
  /** Every month of one book, and every month's uploads: the start of the two keys above. */
  bookMonths: (bookId: string) => ['mis', 'month', bookId] as const,
  bookUploads: (bookId: string) => ['mis', 'uploads', bookId] as const,
  versions: (bookId: string, month: string) => ['mis', 'versions', bookId, month] as const,
  version: (id: string) => ['mis', 'version', id] as const,
  notes: (bookId: string, month: string) => ['mis', 'notes', bookId, month] as const,
  sends: (bookId: string) => ['mis', 'sends', bookId] as const,
  share: (bookId: string, month: string) => ['mis', 'share', bookId, month] as const,
  late: (bookId: string, month: string) => ['mis', 'late', bookId, month] as const,
};

/** A closed month's late entries, and asking for or deciding their approval (owner, 7 Dec 2026). */
export function useLateEntries(bookId: string, month: string, enabled = true) {
  const qc = useQueryClient();
  const key = misKeys.late(bookId, month);
  const late = useQuery({ queryKey: key, enabled, queryFn: () => misCall<LateEntriesDto>(`/api/mis/books/${bookId}/months/${month}/late`) });
  const done = () => qc.invalidateQueries({ queryKey: key });
  const request = useMutation({
    mutationFn: (input: { keys: string[]; reason: string }) => misCall<{ request: LateRequestDto }>(`/api/mis/books/${bookId}/months/${month}/late`, json('POST', input)),
    onSuccess: done,
  });
  const decide = useMutation({
    mutationFn: (input: { requestId: string; decisions: Record<string, 'approved' | 'rejected'> }) =>
      misCall<{ request: LateRequestDto }>(`/api/mis/late-requests/${input.requestId}`, json('PATCH', { decisions: input.decisions })),
    onSuccess: done,
  });
  return { late, request, decide };
}

/** The Sent tab, and the recipients of the last successful send for "Same as last time". */
export function useMisSends(bookId: string | null) {
  return useQuery({
    queryKey: misKeys.sends(bookId ?? ''),
    enabled: Boolean(bookId),
    queryFn: () =>
      misCall<{ sends: SendDto[]; last: { to: EmailRecipient[]; cc: EmailRecipient[]; bcc: EmailRecipient[] } | null; template?: MisEmailTemplate | null }>(`/api/mis/books/${bookId}/sends`),
  });
}

export type MisSendInput = {
  /** A published version; a month under the close sends `month` instead. */
  versionId?: string;
  month?: string;
  to: EmailRecipient[];
  cc: EmailRecipient[];
  bcc: EmailRecipient[];
  subject?: string;
  message?: string;
  /** How the sender's dashboard draws each section (`viewsParam`, `chartsParam`); the files follow it. */
  views?: string;
  charts?: string;
  attachPdf: boolean;
  attachExcel: boolean;
  /** The sender's changes in the Edit email tab; `saveTemplate` keeps them for the client's next months. */
  edits?: MisEmailEdits;
  saveTemplate?: boolean;
};

export type MisSendPreviewInput = { versionId?: string; month?: string; message?: string; views?: string; charts?: string; attached?: boolean; edits?: MisEmailEdits };

/** The email as it will be sent (POST …/send/preview). Null input waits. */
export function useMisSendPreview(bookId: string, input: MisSendPreviewInput | null) {
  return useQuery({
    queryKey: ['mis', 'send-preview', bookId, input],
    enabled: Boolean(input),
    staleTime: 60_000,
    placeholderData: (previous) => previous,
    queryFn: () => misCall<{ subject: string; html: string }>(`/api/mis/books/${bookId}/send/preview`, json('POST', input)),
  });
}

/** Polls a send until Outlook has taken it or it failed (about 30 s at most). */
export async function waitForMisSend(bookId: string, sendId: string, tries = 15, delayMs = 2000): Promise<{ status: string; error: string | null }> {
  for (let i = 0; i < tries; i += 1) {
    const s = await misCall<{ status: string; error: string | null }>(`/api/mis/books/${bookId}/send?send=${sendId}`);
    if (s.status !== 'sending') return s;
    await new Promise((r) => setTimeout(r, delayMs));
  }
  return { status: 'sending', error: null };
}

/** The month's CFO notes and the last Generate run; polls every 2 s while a run is going. */
export function useMisNotes(bookId: string | null, month: string) {
  return useQuery({
    queryKey: misKeys.notes(bookId ?? '', month),
    enabled: Boolean(bookId),
    queryFn: () => misCall<{ notes: NoteDto[]; job: NotesJobDto | null }>(`/api/mis/books/${bookId}/months/${month}/notes`),
    refetchInterval: (q) => (q.state.data?.job && (q.state.data.job.status === 'queued' || q.state.data.job.status === 'running') ? 2000 : false),
  });
}

export type NoteOptionsInput = { tone: 'plain' | 'board'; count: number; focus: NoteCategory[] };
export type NoteChange = { action: 'accept' } | { action: 'drop' } | { action: 'edit'; text: string; category?: NoteCategory; flag?: NoteFlag };

export function useMisVersions(bookId: string | null, month: string) {
  return useQuery({
    queryKey: misKeys.versions(bookId ?? '', month),
    enabled: Boolean(bookId),
    queryFn: () => misCall<{ versions: VersionSummaryDto[] }>(`/api/mis/books/${bookId}/versions?month=${month}`).then((r) => r.versions),
  });
}

export function useMisVersion(id: string | null) {
  return useQuery({
    queryKey: misKeys.version(id ?? ''),
    enabled: Boolean(id),
    staleTime: Infinity,
    queryFn: () => misCall<{ version: VersionSummaryDto & { snapshot: MisSnapshot } }>(`/api/mis/versions/${id}`).then((r) => r.version),
  });
}

/** The caller's books, whether they may start one, and whether they manage the MIS team. */
export function useMisBooks() {
  return useQuery({ queryKey: misKeys.books, queryFn: () => misCall<{ books: BookDto[]; canStart?: boolean; managesTeam?: boolean }>('/api/mis/books') });
}

export type TeamMemberDto = { userId: string; name: string | null; email: string; role: string };

/** The MIS team (firm-wide admins only): staff who manage every book whatever their role. */
export function useMisTeam(enabled: boolean) {
  const qc = useQueryClient();
  const key = ['mis', 'team'] as const;
  const list = useQuery({ queryKey: key, enabled, queryFn: () => misCall<{ members: TeamMemberDto[] }>('/api/mis/team').then((r) => r.members) });
  const add = useMutation({ mutationFn: (email: string) => misCall('/api/mis/team', json('POST', { email })), onSuccess: () => qc.invalidateQueries({ queryKey: key }) });
  const remove = useMutation({ mutationFn: (userId: string) => misCall(`/api/mis/team?user=${userId}`, json('DELETE')), onSuccess: () => qc.invalidateQueries({ queryKey: key }) });
  return { list, add, remove };
}

/** Starts an MIS book (firm-wide admins and managers). */
/** Deletes a whole MIS (firm-wide admins; the name must be typed to confirm). */
export function useDeleteBook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { bookId: string; confirmName: string }) => misCall<{ deleted: true; files: number }>(`/api/mis/books/${input.bookId}`, json('DELETE', { confirmName: input.confirmName })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['mis'] }),
  });
}

export function useCreateBook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { orgName: string; firstMonth?: string | null }) => misCall<{ book: BookDto }>('/api/mis/books', json('POST', input)).then((r) => r.book),
    onSuccess: () => qc.invalidateQueries({ queryKey: misKeys.books }),
  });
}

export function useDraftMonth(bookId: string | null, month: string) {
  return useQuery({
    queryKey: misKeys.month(bookId ?? '', month),
    enabled: Boolean(bookId),
    queryFn: () => misCall<DraftMonthDto>(`/api/mis/books/${bookId}?month=${month}`),
  });
}

/** The month's share link for the user's seniors (src/db/repositories/mis/share.ts): read, make anew, stop. */
export function useShareLink(bookId: string, month: string, enabled = true) {
  const qc = useQueryClient();
  const key = misKeys.share(bookId, month);
  const url = `/api/mis/books/${bookId}/months/${month}/share`;
  const link = useQuery({ queryKey: key, enabled, queryFn: () => misCall<{ link: ShareLinkDto | null }>(url) });
  const create = useMutation({ mutationFn: () => misCall<{ link: ShareLinkDto }>(url, json('POST')), onSuccess: () => qc.invalidateQueries({ queryKey: key }) });
  const revoke = useMutation({ mutationFn: () => misCall(url, json('DELETE')), onSuccess: () => qc.invalidateQueries({ queryKey: key }) });
  return { link, create, revoke };
}

export function useMisSetup(bookId: string | null) {
  return useQuery({ queryKey: misKeys.setup(bookId ?? ''), enabled: Boolean(bookId), queryFn: () => misCall<SetupDto>(`/api/mis/books/${bookId}/setup`) });
}

export function useMisEmployees(bookId: string | null) {
  return useQuery({
    queryKey: misKeys.employees(bookId ?? ''),
    enabled: Boolean(bookId),
    queryFn: () => misCall<{ employees: EmployeeDto[] }>(`/api/mis/books/${bookId}/employees`).then((r) => r.employees),
  });
}

export function useMisUploads(bookId: string | null, month: string) {
  return useQuery({
    queryKey: misKeys.uploads(bookId ?? '', month),
    enabled: Boolean(bookId),
    queryFn: () => misCall<{ uploads: UploadDto[] }>(`/api/mis/books/${bookId}/uploads?month=${month}`).then((r) => r.uploads),
  });
}

export type NewEmployeeInput = {
  code?: string | null;
  name: string;
  department?: string | null;
  category?: string | null;
  serviceLineId?: string | null;
  subLine?: string | null;
  fromMonth: string;
  seenAs?: string | null;
};

export type EmployeeChange =
  | { action: 'update'; name?: string; code?: string | null; department?: string | null; category?: string | null; serviceLineId?: string | null; subLine?: string | null; fromMonth?: string }
  | { action: 'left'; month: string }
  | { action: 'alias'; name: string }
  | { action: 'unalias'; aliasKey: string };

/**
 * One import. `files` carries what the file window gave: one file, one zip, or two files (the entomo
 * pay register and day-by-day timesheet, or the trial balance and the sales file). `file` is the
 * single-file form.
 */
export type MisUploadInput = { kind: 'accounts' | 'tb' | 'timesheet' | 'sales'; file?: File; files?: File[]; month?: string; sheet?: string };

/**
 * A change to one person's timesheet row, made in the app instead of uploading the files again.
 * `hours` replaces the person's whole set of client hours (0 removes a client), and the server sets
 * the total hours to their sum.
 */
export type TimesheetRowChange = { gross?: number | null; kind?: StaffKind; hours?: Record<string, number> };

/** Every MIS write for one book and month. Each refetches what it changes. */
export function useMisActions(bookId: string, month: string) {
  const qc = useQueryClient();
  const refresh = (...keys: Array<readonly unknown[]>) => Promise.all(keys.map((queryKey) => qc.invalidateQueries({ queryKey })));
  const monthKey = misKeys.month(bookId, month);
  const uploadsKey = misKeys.uploads(bookId, month);
  // A file may be for a month other than the one on screen (a zip can hold several months), so
  // staging, applying or discarding one marks every month of the book as out of date. Only the
  // month on screen is fetched again straight away.
  const bookMonths = misKeys.bookMonths(bookId);
  const bookUploads = misKeys.bookUploads(bookId);

  const upload = useMutation({
    mutationFn: (input: MisUploadInput) => {
      const files = input.files ?? (input.file ? [input.file] : []);
      if (files.length === 0) throw new MisApiError(misErrorText('file_required'), 400, 'file_required');
      if (files.length > 2) throw new MisApiError(misErrorText('too_many_files'), 400, 'too_many_files');
      const fd = new FormData();
      fd.set('file', files[0]);
      // Either import may bring a second file: the pay register with the day-by-day timesheet, or the trial balance with the sales file.
      if (files[1]) fd.set('file2', files[1]);
      fd.set('kind', input.kind);
      if (input.month) fd.set('month', input.month);
      if (input.sheet) fd.set('sheet', input.sheet);
      return misCall<StagedUploadDto>(`/api/mis/books/${bookId}/uploads`, { method: 'POST', body: fd });
    },
    onSuccess: () => refresh(bookUploads),
  });
  const applyUpload = useMutation({
    mutationFn: (uploadId: string) => misCall<{ upload: UploadDto }>(`/api/mis/uploads/${uploadId}/apply`, json('POST')),
    onSuccess: () => refresh(bookUploads, bookMonths),
  });
  const discardUpload = useMutation({
    mutationFn: (uploadId: string) => misCall(`/api/mis/uploads/${uploadId}`, json('DELETE')),
    onSuccess: () => refresh(bookUploads, bookMonths),
  });
  const editTimesheetRow = useMutation({
    mutationFn: ({ rowId, change }: { rowId: string; change: TimesheetRowChange }) => misCall<{ ok: true }>(`/api/mis/timesheet-rows/${rowId}`, json('PATCH', change)),
    onSuccess: () => refresh(monthKey, uploadsKey),
  });
  const createEmployee = useMutation({
    mutationFn: (input: NewEmployeeInput) => misCall(`/api/mis/books/${bookId}/employees`, json('POST', input)),
    onSuccess: () => refresh(misKeys.employees(bookId), monthKey),
  });
  const changeEmployee = useMutation({
    mutationFn: ({ id, change }: { id: string; change: EmployeeChange }) => misCall(`/api/mis/employees/${id}`, json('PATCH', change)),
    onSuccess: () => refresh(misKeys.employees(bookId), monthKey),
  });
  const importAlloc = useMutation({
    mutationFn: (input: { file: File; fromMonth: string }) => {
      const fd = new FormData();
      fd.set('file', input.file);
      fd.set('fromMonth', input.fromMonth);
      return misCall<{ created: number; updated: number; left: number; leftNames: string[]; rejoined: number; unassignedCategories: string[] }>(`/api/mis/books/${bookId}/employees/import`, {
        method: 'POST',
        body: fd,
      });
    },
    onSuccess: () => refresh(misKeys.employees(bookId), monthKey),
  });
  const mapColumn = useMutation({
    mutationFn: (input: { name: string; kind: TimesheetColumnKind; customerName?: string | null }) => misCall(`/api/mis/books/${bookId}/columns`, json('PUT', input)),
    onSuccess: () => refresh(misKeys.setup(bookId), monthKey),
  });
  const mapLedgers = useMutation({
    mutationFn: (entries: Array<{ ledger: string; headId: string }>) => misCall<{ saved: number }>(`/api/mis/books/${bookId}/ledger-map`, json('PUT', { entries })),
    onSuccess: () => refresh(misKeys.setup(bookId), monthKey),
  });
  const importLegacy = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.set('file', file);
      return misCall<{ serviceLines: number; heads: number; ledgers: number; warnings: string[] }>(`/api/mis/books/${bookId}/setup/legacy`, { method: 'POST', body: fd });
    },
    onSuccess: () => refresh(misKeys.setup(bookId), monthKey),
  });
  const setMonthChecks = useMutation({
    mutationFn: (patch: { tallyNetProfit?: number | null; checkNotes?: Record<string, string> }) => misCall(`/api/mis/books/${bookId}/months/${month}`, json('PATCH', patch)),
    onSuccess: () => refresh(monthKey),
  });
  const setAlloc = useMutation({
    mutationFn: (alloc: Record<string, number>) => misCall(`/api/mis/books/${bookId}/months/${month}/alloc`, json('PUT', { alloc })),
    onSuccess: () => refresh(monthKey),
  });

  const publish = useMutation({
    mutationFn: (note: string) => misCall<{ version: VersionSummaryDto }>(`/api/mis/books/${bookId}/months/${month}/publish`, json('POST', { note })).then((r) => r.version),
    onSuccess: () => refresh(monthKey, misKeys.versions(bookId, month)),
  });

  const notesKey = misKeys.notes(bookId, month);
  const generateNotes = useMutation({
    mutationFn: (options: NoteOptionsInput) => misCall(`/api/mis/books/${bookId}/months/${month}/notes/generate`, json('POST', options)),
    onSettled: () => refresh(notesKey),
  });
  const addNote = useMutation({
    mutationFn: (note: { category: NoteCategory; flag: NoteFlag; text: string }) => misCall(`/api/mis/books/${bookId}/months/${month}/notes`, json('POST', note)),
    onSuccess: () => refresh(notesKey, monthKey),
  });
  const changeNote = useMutation({
    mutationFn: ({ id, change }: { id: string; change: NoteChange }) => misCall(`/api/mis/notes/${id}`, json('PATCH', change)),
    onSuccess: () => refresh(notesKey, monthKey),
  });

  const sendMis = useMutation({
    mutationFn: (input: MisSendInput) => misCall<{ sendId: string; from: string }>(`/api/mis/books/${bookId}/send`, json('POST', input)),
    onSettled: () => refresh(misKeys.sends(bookId)),
  });

  return {
    upload,
    applyUpload,
    discardUpload,
    editTimesheetRow,
    createEmployee,
    changeEmployee,
    importAlloc,
    mapColumn,
    mapLedgers,
    importLegacy,
    setMonthChecks,
    setAlloc,
    publish,
    generateNotes,
    addNote,
    changeNote,
    sendMis,
  };
}
