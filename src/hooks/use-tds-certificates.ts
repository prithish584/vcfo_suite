'use client';

/**
 * TDS certificates data (docs/specs/tds-certificates/PLAN.md): TanStack Query over
 * /api/compliances/tds-certificates. Every route scopes by the caller's AuthContext in its
 * repository. Each write refetches the board and the emails, so every tab shows the same state.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SEND_ERROR_COPY } from '@/lib/tds-certificates/match';
import { TDS_ZIP_ERROR_COPY } from '@/lib/tds-certificates/zip';
import type { TdsBoardDto, TdsPeriod, TdsReadCardDto, TdsRecipientDto, TdsSharepointZipDto, TdsShareDto } from '@/lib/tds-certificates/wire';

const ERROR_TEXT: Record<string, string> = {
  ...TDS_ZIP_ERROR_COPY,
  not_found: 'This client is not assigned to you.',
  forbidden: 'Your role cannot open TDS certificates.',
  managers_only: 'Only a manager or an admin can approve, reject or retry emails.',
  bad_form: 'Pick Form 16 or Form 16A.',
  bad_fy: 'Pick the financial year.',
  bad_quarter: 'Pick the quarter for Form 16A.',
  file_required: 'Choose the TRACES zip or a PDF.',
  zip_or_pdf_only: 'Upload the TRACES zip or a PDF.',
  too_large: 'The file is over 50 MB. Split the zip and upload each part.',
  not_staged: 'This zip was already applied or discarded.',
  invalid_pan: 'That is not a valid PAN (5 letters, 4 digits, 1 letter).',
  invalid_email: 'Enter a valid email address.',
  name_required: 'Enter the name.',
  pan_exists: 'A recipient with this PAN is already saved for this client.',
  nothing_to_share: 'Pick at least one certificate.',
  not_ready: 'This certificate is held, too large or already waiting or sent.',
  already_shared: 'This certificate is already waiting, going or sent to this address.',
  not_failed: 'Only a failed email can be sent again.',
  sharepoint_not_linked: "This client has no SharePoint folder linked. Link it on the client's page first.",
  server_error: 'Something went wrong. Try again.',
};

export class TdsApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

export function tdsErrorText(code: string | undefined, detail?: string): string {
  return detail || (code && ERROR_TEXT[code]) || code || 'Something went wrong. Try again.';
}

export function tdsSendErrorText(code: string | null): string {
  return (code && SEND_ERROR_COPY[code]) || code || '';
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = (await res.json().catch(() => ({}))) as T & { error?: string; detail?: string };
  if (!res.ok) throw new TdsApiError(tdsErrorText(body.error, body.detail), res.status, body.error);
  return body;
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
});

const BASE = '/api/compliances/tds-certificates';
const periodQuery = (p: TdsPeriod) => `form=${p.form}&fy=${encodeURIComponent(p.fy)}&quarter=${p.quarter}`;

export const tdsKeys = {
  all: ['tds-certificates'] as const,
  clients: () => ['tds-certificates', 'clients'] as const,
  board: (client: string, p: TdsPeriod) => ['tds-certificates', 'board', client, p.form, p.fy, p.quarter] as const,
  shares: (client: string) => ['tds-certificates', 'shares', client] as const,
  sharepoint: (client: string) => ['tds-certificates', 'sharepoint', client] as const,
};

export function useTdsClients() {
  return useQuery({ queryKey: tdsKeys.clients(), queryFn: () => call<{ clients: Array<{ id: string; name: string }> }>(`${BASE}/clients`).then((r) => r.clients) });
}

export function useTdsBoard(client: string | null, period: TdsPeriod) {
  return useQuery({
    queryKey: tdsKeys.board(client ?? '', period),
    queryFn: () => call<TdsBoardDto>(`${BASE}/board?client=${encodeURIComponent(client!)}&${periodQuery(period)}`),
    enabled: Boolean(client),
  });
}

export function useTdsShares(client: string | null) {
  return useQuery({
    queryKey: tdsKeys.shares(client ?? ''),
    queryFn: () => call<{ shares: TdsShareDto[]; mayApprove: boolean }>(`${BASE}/shares?client=${encodeURIComponent(client!)}`),
    enabled: Boolean(client),
    // An approved email goes after the answer; look again while any is on its way.
    refetchInterval: (q) => (q.state.data?.shares.some((s) => s.status === 'sending') ? 3000 : false),
  });
}

export function useTdsSharepointZips(client: string | null, enabled: boolean) {
  return useQuery({
    queryKey: tdsKeys.sharepoint(client ?? ''),
    queryFn: () => call<{ folderName: string; zips: TdsSharepointZipDto[] }>(`${BASE}/sharepoint?client=${encodeURIComponent(client!)}`),
    enabled: Boolean(client) && enabled,
    retry: false,
  });
}

function useRefresh(client: string | null) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['tds-certificates', 'board', client ?? ''] });
    void qc.invalidateQueries({ queryKey: tdsKeys.shares(client ?? '') });
  };
}

export function useTdsUpload(client: string | null) {
  const refresh = useRefresh(client);
  return useMutation({
    mutationFn: (v: { period: TdsPeriod; file: File; password: string; saveToSharepoint: boolean }) => {
      const form = new FormData();
      form.set('file', v.file);
      form.set('client', client ?? '');
      form.set('form', v.period.form);
      form.set('fy', v.period.fy);
      form.set('quarter', v.period.quarter);
      if (v.password) form.set('password', v.password);
      form.set('saveToSharepoint', v.saveToSharepoint ? 'true' : 'false');
      return call<TdsReadCardDto>(`${BASE}/uploads`, { method: 'POST', body: form });
    },
    onSuccess: refresh,
  });
}

export function useTdsPull(client: string | null) {
  const refresh = useRefresh(client);
  return useMutation({
    mutationFn: (v: { period: TdsPeriod; itemId: string; password: string }) =>
      call<TdsReadCardDto>(`${BASE}/sharepoint`, json('POST', { client, itemId: v.itemId, ...v.period, password: v.password || undefined })),
    onSuccess: refresh,
  });
}

export function useTdsDecideUpload(client: string | null) {
  const refresh = useRefresh(client);
  return useMutation({
    mutationFn: (v: { uploadId: string; decision: 'apply' | 'discard' }) => call<{ ok: true }>(`${BASE}/uploads/${v.uploadId}`, json('POST', { decision: v.decision })),
    onSuccess: refresh,
  });
}

export function useTdsSetPan(client: string | null) {
  const refresh = useRefresh(client);
  return useMutation({
    mutationFn: (v: { fileId: string; pan: string | null }) => call<{ ok: true }>(`${BASE}/files/${v.fileId}/pan`, json('PUT', { pan: v.pan })),
    onSuccess: refresh,
  });
}

export function useTdsSaveRecipient(client: string | null) {
  const refresh = useRefresh(client);
  return useMutation({
    mutationFn: (v: Omit<TdsRecipientDto, 'id'> & { id?: string }) => call<{ recipient: TdsRecipientDto }>(`${BASE}/recipients`, json('POST', { client, ...v })),
    onSuccess: refresh,
  });
}

export function useTdsRemoveRecipient(client: string | null) {
  const refresh = useRefresh(client);
  return useMutation({
    mutationFn: (id: string) => call<{ ok: true }>(`${BASE}/recipients?client=${encodeURIComponent(client ?? '')}&id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
}

export function useTdsImportRecipients(client: string | null) {
  const refresh = useRefresh(client);
  return useMutation({
    mutationFn: (text: string) => call<{ saved: number; errors: Array<{ line: number; error: string }> }>(`${BASE}/recipients/import`, json('POST', { client, text })),
    onSuccess: refresh,
  });
}

export function useTdsRequestShares(client: string | null) {
  const refresh = useRefresh(client);
  return useMutation({
    mutationFn: (v: { fileIds?: string[]; allReady?: TdsPeriod }) => call<{ queued: number; skipped: number }>(`${BASE}/shares`, json('POST', { client, ...v })),
    onSuccess: refresh,
  });
}

export function useTdsDecideShares(client: string | null) {
  const refresh = useRefresh(client);
  return useMutation({
    mutationFn: (v: { ids: string[]; decision: 'approve' | 'reject' }) => call<{ count: number }>(`${BASE}/shares/decide`, json('POST', { client, ...v })),
    onSuccess: refresh,
  });
}

export function useTdsRetryShare(client: string | null) {
  const refresh = useRefresh(client);
  return useMutation({
    mutationFn: (id: string) => call<{ ok: true }>(`${BASE}/shares/${id}/retry`, json('POST', { client })),
    onSuccess: refresh,
  });
}
