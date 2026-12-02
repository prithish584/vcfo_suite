'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { misErrorText, useDraftMonth, useMisActions, useMisSetup } from '@/hooks/use-mis';
import type { SkippedFileDto, StagedUploadDto } from '@/lib/mis/wire';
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
 *  - the uploads just read, one card each with what was found in it, and Discard or Apply
 *    (`staged`). One import can bring several (a zip, or two files), each for its own month, so two
 *    or more also get one row above them with Apply all and Discard all;
 *  - the set-up import for a book with no report heads yet;
 *  - a card for anything new in the applied files (a ledger with no report head, a person not in
 *    the master, a client column not set up), filled in once and remembered for every later month.
 *
 * A card that is applied or discarded is taken off the list with `onStagedRemove`; the others stay.
 * Files of the import that could not be used are named in a note above the cards until dismissed, so
 * a file that went missing is not only a toast that has already gone.
 */

/** The months a set of uploads is for, each named once: "Apr-26" or "Apr-26, May-26". */
const monthsOf = (list: StagedUploadDto[]) => [...new Set(list.map((s) => monthLabel(s.month)))].join(', ');

export function DataCards({
  bookId,
  month,
  staged,
  onStagedRemove,
  skipped = [],
  onSkippedDismiss = () => undefined,
  onOpenMonth,
}: {
  bookId: string;
  month: string;
  staged: StagedUploadDto[];
  onStagedRemove: (uploadId: string) => void;
  /** Files of the last import the app could not use; they stay named here until dismissed. */
  skipped?: SkippedFileDto[];
  onSkippedDismiss?: () => void;
  onOpenMonth: (month: string) => void;
}) {
  const draft = useDraftMonth(bookId, month);
  const setup = useMisSetup(bookId);
  const actions = useMisActions(bookId, month);
  const manages = draft.data?.manages ?? false;
  // True while Apply all or Discard all works through the list, one upload after the other.
  const [running, setRunning] = useState(false);
  const busy = running || actions.applyUpload.isPending || actions.discardUpload.isPending;

  const apply = (s: StagedUploadDto) =>
    actions.applyUpload.mutate(s.upload.id, {
      onSuccess: () => {
        onStagedRemove(s.upload.id);
        toastSuccess(`Applied to ${monthLabel(s.month)}`);
      },
      onError: (e) => toastError('Could not apply', e.message),
    });
  const discard = (s: StagedUploadDto) => actions.discardUpload.mutate(s.upload.id, { onSuccess: () => onStagedRemove(s.upload.id), onError: (e) => toastError('Could not discard', e.message) });

  /**
   * Applies or discards every staged upload in the order shown. The first failure stops the run:
   * the ones already done have left the list, and the rest stay to be tried again.
   */
  const runAll = async (run: (uploadId: string) => Promise<unknown>, failed: string) => {
    const done: StagedUploadDto[] = [];
    setRunning(true);
    try {
      for (const s of staged) {
        await run(s.upload.id);
        onStagedRemove(s.upload.id);
        done.push(s);
      }
    } catch (e) {
      toastError(failed, e instanceof Error ? e.message : undefined);
    } finally {
      setRunning(false);
    }
    return done;
  };
  const applyAll = async () => {
    const done = await runAll(actions.applyUpload.mutateAsync, 'Could not apply');
    if (done.length) toastSuccess(`Applied to ${monthsOf(done)}`);
  };
  const discardAll = () => runAll(actions.discardUpload.mutateAsync, 'Could not discard');

  const unmapped = draft.data?.snapshot?.statement?.unmapped?.map((u) => u.ledger) ?? [];
  const unmatched = draft.data?.unmatched ?? [];
  const newColumns = draft.data?.newColumns ?? [];
  const heads = setup.data?.reportHeads;
  const noSetup = Array.isArray(heads) && heads.length === 0;

  return (
    <>
      {skipped.length ? (
        <div role="status" aria-label="Files left out" className="surface flex flex-wrap items-start gap-2 px-4 py-2 md:px-5">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-warning">
              {skipped.length} {skipped.length === 1 ? 'file was' : 'files were'} left out
            </p>
            <ul className="mt-0.5 flex flex-col gap-0.5 text-[13px] text-ink">
              {skipped.map((f) => (
                <li key={f.fileName}>
                  <b className="font-medium">{f.fileName}</b>: {misErrorText(f.error)}
                </li>
              ))}
            </ul>
          </div>
          <Button size="sm" variant="secondary" onClick={onSkippedDismiss}>
            Dismiss
          </Button>
        </div>
      ) : null}
      {staged.length > 1 ? (
        <div role="group" aria-label="Files read" className="surface flex flex-wrap items-center gap-2 px-4 py-2 md:px-5">
          <p className="text-[13px] font-medium text-ink">{staged.length} files read</p>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <Button size="sm" variant="secondary" disabled={busy} onClick={discardAll}>
              Discard all
            </Button>
            <Button size="sm" disabled={busy} onClick={applyAll}>
              Apply all
            </Button>
          </div>
        </div>
      ) : null}
      {staged.map((s) => (
        <StagedResult key={s.upload.id} staged={s} month={month} onApply={() => apply(s)} onDiscard={() => discard(s)} onOpenMonth={onOpenMonth} busy={busy} />
      ))}
      {noSetup && manages ? <LegacyImport bookId={bookId} month={month} /> : null}
      {unmapped.length && setup.data ? <NewLedgerCard bookId={bookId} month={month} ledgers={unmapped} heads={setup.data.reportHeads} /> : null}
      {unmatched.length && setup.data ? <NewEmployeeCard bookId={bookId} month={month} rows={unmatched} serviceLines={setup.data.serviceLines} /> : null}
      {newColumns.length ? <NewColumnCard bookId={bookId} month={month} columns={newColumns} /> : null}
    </>
  );
}
