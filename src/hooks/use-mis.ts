'use client';

/**
 * MIS data (docs/specs/mis/PLAN.md, section 6): TanStack Query over /api/mis. Every route scopes by
 * the caller's AuthContext in its repository. Each write refetches the month, so the dashboard,
 * the checks and the salary grid always show the applied files.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { TimesheetColumnKind } from '@/lib/mis/model';
import type { MisSnapshot } from '@/lib/mis/model';
import { snapshotInUsd, type UsdRates } from '@/lib/mis/currency';
import { monthLabel } from '@/lib/mis/format';
import type { EmailRecipient, NoteCategory, NoteFlag } from '@/lib/mis/model';
import type { BookDto, DraftMonthDto, EmployeeDto, NoteDto, NotesJobDto, SendDto, SetupDto, StagedUploadDto, UploadDto, VersionSummaryDto } from '@/lib/mis/wire';

const ERROR_TEXT: Record<string, string> = {
  not_found: 'This MIS is not assigned to you.',
  Forbidden: 'Your role cannot open MIS.',
  manager_only: "Only the MIS's manager (or an admin) can do this.",
  admin_only: 'Only an admin can do this.',
  bad_source: 'Choose whether the file is an entomo upload or a Zoho export.',
  zoho_not_set_up: 'Zoho is not set up for this client yet. Upload the entomo sheet for now.',
  zoho_source_not_ready: 'Sync from Zoho is not ready for this client yet. Upload the entomo sheet for now.',
  bad_month: 'Pick a month.',
  file_required: 'Choose a file.',
  too_large: 'The file is over 10 MB.',
  bad_kind: 'Choose a trial balance, a timesheet or a sales file.',
  not_sales_file: 'This is not a sales file. Upload the Tally Sales Register (Excel) or the Zoho Books Sales by Customer export (Excel or CSV).',
  not_xlsx: 'Export the file from Tally or entomo as Excel (.xlsx).',
  not_trial_balance: 'This is not a Tally trial balance. Export Trial Balance with the month as the period.',
  no_rows: 'The file has no rows to read.',
  no_timesheet: 'This file has no timesheet sheet (Employees Name, Gross Earnings, Timesheet Hours).',
  sheet_not_found: 'That month is not in the file. Pick the sheet.',
  month_required: 'The file has no period. Pick the month.',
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
  versions: (bookId: string, month: string) => ['mis', 'versions', bookId, month] as const,
  version: (id: string) => ['mis', 'version', id] as const,
  notes: (bookId: string, month: string) => ['mis', 'notes', bookId, month] as const,
  sends: (bookId: string) => ['mis', 'sends', bookId] as const,
  fx: (bookId: string, month: string) => ['mis', 'fx', bookId, month] as const,
};

/** The Sent tab, and the recipients of the last successful send for "Same as last time". */
export function useMisSends(bookId: string | null) {
  return useQuery({
    queryKey: misKeys.sends(bookId ?? ''),
    enabled: Boolean(bookId),
    queryFn: () => misCall<{ sends: SendDto[]; last: { to: EmailRecipient[]; cc: EmailRecipient[]; bcc: EmailRecipient[] } | null }>(`/api/mis/books/${bookId}/sends`),
  });
}

export type MisSendInput = {
  versionId: string;
  to: EmailRecipient[];
  cc: EmailRecipient[];
  bcc: EmailRecipient[];
  subject?: string;
  message?: string;
  parts: { kpis: boolean; lines: boolean; customers: boolean; notes: boolean; salary: boolean };
  attachPack: boolean;
};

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

/** The INR-per-USD rates of the year to `month`, fetched only when the viewer picked USD. */
export function useUsdRates(bookId: string | null, month: string, enabled: boolean) {
  return useQuery({
    queryKey: misKeys.fx(bookId ?? '', month),
    enabled: Boolean(bookId) && enabled,
    staleTime: 10 * 60_000,
    queryFn: () => misCall<{ rates: UsdRates }>(`/api/mis/books/${bookId}/fx?month=${month}`),
  });
}

/**
 * The snapshot in the viewer's currency (src/lib/mis/currency.ts). In INR it is the snapshot as it
 * is. In USD it waits for the rates; `fxProblem` says why the figures stayed in INR, or which
 * earlier months YTD and the "vs last month" changes leave out for want of a rate.
 */
export function useSnapshotInCurrency(bookId: string | null, month: string, snapshot: MisSnapshot | undefined, currency: 'INR' | 'USD'): { snapshot: MisSnapshot | undefined; fxProblem: string | null; loading: boolean } {
  const rates = useUsdRates(bookId, month, currency === 'USD');
  if (!snapshot || currency === 'INR') return { snapshot, fxProblem: null, loading: false };
  if (rates.isLoading) return { snapshot: undefined, fxProblem: null, loading: true };
  if (!rates.data) return { snapshot, fxProblem: 'The US dollar rates could not be loaded, so the figures are in INR.', loading: false };
  const { snapshot: out, missing } = snapshotInUsd(snapshot, rates.data.rates);
  if (out.currency !== 'USD') return { snapshot: out, fxProblem: `No INR to USD rate is stored for ${monthLabel(month)}, so the figures are in INR. Rates come from the firm's daily FX rates (Receivables › FX).`, loading: false };
  return { snapshot: out, fxProblem: missing.length ? `No USD rate for ${missing.map(monthLabel).join(', ')}: left out of YTD and the change against last month.` : null, loading: false };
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

/** Every MIS write for one book and month. Each refetches what it changes. */
export function useMisActions(bookId: string, month: string) {
  const qc = useQueryClient();
  const refresh = (...keys: Array<readonly unknown[]>) => Promise.all(keys.map((queryKey) => qc.invalidateQueries({ queryKey })));
  const monthKey = misKeys.month(bookId, month);
  const uploadsKey = misKeys.uploads(bookId, month);

  const upload = useMutation({
    mutationFn: (input: { kind: 'tb' | 'timesheet' | 'sales'; file: File; month?: string; sheet?: string; source?: 'upload' | 'zoho' }) => {
      const fd = new FormData();
      fd.set('file', input.file);
      fd.set('kind', input.kind);
      if (input.month) fd.set('month', input.month);
      if (input.sheet) fd.set('sheet', input.sheet);
      if (input.source) fd.set('source', input.source);
      return misCall<StagedUploadDto>(`/api/mis/books/${bookId}/uploads`, { method: 'POST', body: fd });
    },
    onSuccess: () => refresh(uploadsKey),
  });
  const syncZoho = useMutation({
    mutationFn: () => misCall<StagedUploadDto>(`/api/mis/books/${bookId}/months/${month}/zoho-sync`, json('POST')),
    onSuccess: () => refresh(uploadsKey),
  });
  const applyUpload = useMutation({
    mutationFn: (uploadId: string) => misCall<{ upload: UploadDto }>(`/api/mis/uploads/${uploadId}/apply`, json('POST')),
    onSuccess: () => refresh(uploadsKey, monthKey),
  });
  const discardUpload = useMutation({
    mutationFn: (uploadId: string) => misCall(`/api/mis/uploads/${uploadId}`, json('DELETE')),
    onSuccess: () => refresh(uploadsKey, monthKey),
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
      return misCall<{ created: number; updated: number; left: number; leftNames: string[]; rejoined: number; unassignedCategories: string[] }>(`/api/mis/books/${bookId}/employees/import`, { method: 'POST', body: fd });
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

  return { upload, syncZoho, applyUpload, discardUpload, createEmployee, changeEmployee, importAlloc, mapColumn, mapLedgers, importLegacy, setMonthChecks, setAlloc, publish, generateNotes, addNote, changeNote, sendMis };
}
