'use client';

import { useMisActions } from '@/hooks/use-mis';
import { toastError, toastSuccess } from '@/lib/toast-errors';

/**
 * Reads the client's existing MIS workbook as the book's set-up (its "2. Mapping" sheet gives the
 * service lines, report heads and ledger mapping). The Dashboard's set-up card and the Upload data
 * panel's first row both import through this, so the toasts are the same in both places.
 */
export function useLegacyImport(bookId: string, month: string) {
  const actions = useMisActions(bookId, month);
  const run = (file: File, onDone?: () => void) =>
    actions.importLegacy.mutate(file, {
      onSuccess: (r) => {
        toastSuccess('Set-up imported', `${r.serviceLines} service lines, ${r.heads} report heads, ${r.ledgers} ledgers`);
        onDone?.();
      },
      onError: (err) => toastError('Could not import the set-up', err.message),
    });
  return { run, pending: actions.importLegacy.isPending };
}
