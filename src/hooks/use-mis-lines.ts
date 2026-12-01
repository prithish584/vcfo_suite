'use client';

/**
 * MIS service lines on the Employees tab: naming the lines once (the Service lines dialog) and
 * giving each new person a line (the "Service line needed" card). Both go through the routes the
 * rest of MIS uses, so the repositories scope every write by the caller's AuthContext.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ServiceLine, ServiceLineKind } from '@/lib/mis/model';
import { MisApiError, misCall, misKeys } from './use-mis';

/** Texts for the error codes only these writes return. */
const LINE_ERROR_TEXT: Record<string, string> = {
  duplicate_service_line: 'Two lines have the same code. Give each line its own code.',
  bad_service_line: 'Each line needs a code and a kind.',
};

async function lineCall<T>(url: string, init: RequestInit): Promise<T> {
  try {
    return await misCall<T>(url, init);
  } catch (e) {
    if (e instanceof MisApiError && e.code && LINE_ERROR_TEXT[e.code]) throw new MisApiError(LINE_ERROR_TEXT[e.code], e.status, e.code);
    throw e;
  }
}

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** `active: false` retires a line: it keeps its history but leaves the pickers. */
export type ServiceLineEdit = { code: string; name: string; kind: ServiceLineKind; sort: number; active?: boolean };

/** Saves the book's service lines by code (the manager only). Lines left out are kept. */
export function useSaveServiceLines(bookId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (lines: ServiceLineEdit[]) => lineCall<{ serviceLines: ServiceLine[] }>(`/api/mis/books/${bookId}/setup`, json('PUT', { serviceLines: lines })).then((r) => r.serviceLines),
    // A new name shows on every tab of the book, so the set-up and every month of it refetch.
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: misKeys.setup(bookId) }), qc.invalidateQueries({ queryKey: ['mis', 'month', bookId] })]),
  });
}

export type LineAssignment = { id: string; name: string; serviceLineId: string; subLine: string | null };

/**
 * Gives each person a service line from `month` (one update per person, so each one writes its
 * own period). A person who fails does not stop the others; the result names who failed and why.
 */
export function useAssignServiceLines(bookId: string, month: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (rows: LineAssignment[]) => {
      const failed: Array<{ name: string; message: string }> = [];
      let saved = 0;
      for (const r of rows) {
        try {
          await lineCall(`/api/mis/employees/${r.id}`, json('PATCH', { action: 'update', serviceLineId: r.serviceLineId, subLine: r.subLine, fromMonth: month }));
          saved += 1;
        } catch (e) {
          failed.push({ name: r.name, message: e instanceof Error ? e.message : String(e) });
        }
      }
      return { saved, failed };
    },
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: misKeys.employees(bookId) }), qc.invalidateQueries({ queryKey: misKeys.month(bookId, month) })]),
  });
}
