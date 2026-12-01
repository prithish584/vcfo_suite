'use client';

import { useDraftMonth, useMisActions, useMisSetup } from '@/hooks/use-mis';
import type { StagedUploadDto } from '@/lib/mis/wire';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { monthLabel } from '../format';
import { LegacyImport } from './LegacyImport';
import { NewColumnCard } from './NewColumnCard';
import { NewEmployeeCard } from './NewEmployeeCard';
import { NewLedgerCard } from './NewLedgerCard';
import { StagedResult } from './StagedResult';

/**
 * The cards a month's files raise on the Dashboard. The files themselves come in through "Upload
 * data" in the page header (owner, 1 Dec 2026: the "Data for <month>" card did not look good, so
 * its buttons moved to the top; `UploadMenu`). Here sit:
 *
 *  - the file just uploaded, with what was found in it, and Discard or Apply (`staged`);
 *  - the set-up import for a book with no report heads yet;
 *  - a card for anything new in the applied files (a ledger with no report head, a person not in
 *    the master, a client column not set up), filled in once and remembered for every later month.
 */
export function DataCards({
  bookId,
  month,
  staged,
  onStagedChange,
  onOpenMonth,
}: {
  bookId: string;
  month: string;
  staged: StagedUploadDto | null;
  onStagedChange: (staged: StagedUploadDto | null) => void;
  onOpenMonth: (month: string) => void;
}) {
  const draft = useDraftMonth(bookId, month);
  const setup = useMisSetup(bookId);
  const actions = useMisActions(bookId, month);
  const manages = draft.data?.manages ?? false;

  const apply = (id: string) =>
    actions.applyUpload.mutate(id, {
      onSuccess: () => {
        onStagedChange(null);
        toastSuccess(`Applied to ${monthLabel(month)}`);
      },
      onError: (e) => toastError('Could not apply', e.message),
    });
  const discard = (id: string) => actions.discardUpload.mutate(id, { onSuccess: () => onStagedChange(null), onError: (e) => toastError('Could not discard', e.message) });

  const unmapped = draft.data?.snapshot?.statement?.unmapped?.map((u) => u.ledger) ?? [];
  const unmatched = draft.data?.unmatched ?? [];
  const newColumns = draft.data?.newColumns ?? [];
  const heads = setup.data?.reportHeads;
  const noSetup = Array.isArray(heads) && heads.length === 0;

  return (
    <>
      {staged ? <StagedResult staged={staged} month={month} onApply={apply} onDiscard={discard} onOpenMonth={onOpenMonth} busy={actions.applyUpload.isPending} /> : null}
      {noSetup && manages ? <LegacyImport bookId={bookId} month={month} /> : null}
      {unmapped.length && setup.data ? <NewLedgerCard bookId={bookId} month={month} ledgers={unmapped} heads={setup.data.reportHeads} /> : null}
      {unmatched.length && setup.data ? <NewEmployeeCard bookId={bookId} month={month} rows={unmatched} serviceLines={setup.data.serviceLines} /> : null}
      {newColumns.length ? <NewColumnCard bookId={bookId} month={month} columns={newColumns} /> : null}
    </>
  );
}
