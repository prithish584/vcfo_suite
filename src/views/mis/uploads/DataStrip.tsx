'use client';

import { useRef, useState, type ReactNode } from 'react';
import { Check, RefreshCw, Upload } from 'lucide-react';
import { DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import { useDraftMonth, useMisActions, useMisSetup, useMisUploads } from '@/hooks/use-mis';
import type { StagedUploadDto, UploadDto } from '@/lib/mis/wire';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { cn } from '@/lib/utils';
import { exact, monthLabel } from '../format';
import { FilesThisMonth } from './FilesThisMonth';
import { LegacyImport } from './LegacyImport';
import { NewColumnCard } from './NewColumnCard';
import { NewEmployeeCard } from './NewEmployeeCard';
import { NewLedgerCard } from './NewLedgerCard';
import { StagedResult } from './StagedResult';

/**
 * "Data for <month>" at the top of the Dashboard (owner, 1 Dec 2026; it replaced the Uploads tab).
 * One compact row per kind of file, each naming the month's applied file:
 *
 * - Timesheet: Upload entomo (the entomo report as downloaded), Upload Zoho export (the same sheet,
 *   same columns, exported from Zoho by hand and staged with `source: 'zoho'`), and Sync from Zoho,
 *   which fetches it automatically once a Zoho source is set up (`src/lib/mis/sources/zoho.ts`) and
 *   until then says it is not set up.
 * - Trial balance: Upload Tally (the trial balance as exported, with the month as the period).
 * - Client revenue: the month's sales file, for the dashboard's client level section (owner, 1 Dec
 *   2026: "either from Tally or Zoho; the firm is shifting to Zoho"). Upload Tally sales register or
 *   Upload Zoho sales export; both go to the same reader, which tells the two apart by their columns.
 *
 * A file can also be dropped on its row. Below the strip sit the staged result (Discard or Apply),
 * the set-up import for a new book, and a card for anything new in the applied files (a ledger with
 * no report head, a person not in the master, a client column not set up), filled in once and
 * remembered for every later month. The month's files are listed behind a closed disclosure.
 */
export function DataStrip({ bookId, month, onOpenMonth }: { bookId: string; month: string; onOpenMonth: (month: string) => void }) {
  const draft = useDraftMonth(bookId, month);
  const setup = useMisSetup(bookId);
  const uploads = useMisUploads(bookId, month);
  const actions = useMisActions(bookId, month);
  const [staged, setStaged] = useState<StagedUploadDto | null>(null);
  const [zohoNote, setZohoNote] = useState<string | null>(null);
  const manages = draft.data?.manages ?? false;
  const busy = actions.upload.isPending;

  const send = (kind: 'tb' | 'timesheet' | 'sales', file: File, source: 'upload' | 'zoho' = 'upload') =>
    actions.upload.mutate(
      { kind, file, month: kind === 'tb' ? undefined : month, source: kind === 'timesheet' ? source : undefined },
      { onSuccess: setStaged, onError: (e) => toastError('The file could not be read', e.message) },
    );
  const sync = () => {
    setZohoNote(null);
    actions.syncZoho.mutate(undefined, {
      onSuccess: setStaged,
      onError: (e) => {
        const code = (e as { code?: string }).code;
        if (code === 'zoho_not_set_up' || code === 'zoho_source_not_ready') setZohoNote(e.message);
        else toastError('Could not sync from Zoho', e.message);
      },
    });
  };
  const apply = (id: string) =>
    actions.applyUpload.mutate(id, {
      onSuccess: () => {
        setStaged(null);
        toastSuccess(`Applied to ${monthLabel(month)}`);
      },
      onError: (e) => toastError('Could not apply', e.message),
    });
  const discard = (id: string) => actions.discardUpload.mutate(id, { onSuccess: () => setStaged(null), onError: (e) => toastError('Could not discard', e.message) });

  const unmapped = draft.data?.snapshot?.statement?.unmapped?.map((u) => u.ledger) ?? [];
  const unmatched = draft.data?.unmatched ?? [];
  const newColumns = draft.data?.newColumns ?? [];
  const heads = setup.data?.reportHeads;
  const noSetup = Array.isArray(heads) && heads.length === 0;

  return (
    <div className="flex flex-col gap-3">
      <DashSection title={`Data for ${monthLabel(month)}`} flush>
        <div className="flex flex-col divide-y divide-line-soft">
          <FileRow
            label="Timesheet"
            applied={draft.data?.uploads?.timesheet ?? null}
            busy={busy}
            onDrop={(f) => send('timesheet', f)}
            pickers={[
              { label: 'Upload entomo', input: 'Choose entomo report', onFile: (f) => send('timesheet', f, 'upload') },
              { label: 'Upload Zoho export', input: 'Choose Zoho export', onFile: (f) => send('timesheet', f, 'zoho') },
            ]}
            note={
              zohoNote ? (
                <span role="status" className="text-warning">
                  {zohoNote}
                </span>
              ) : (
                'Automatic sync: coming later'
              )
            }
          >
            <Button size="sm" variant="secondary" disabled={actions.syncZoho.isPending} onClick={sync}>
              <RefreshCw className="h-4 w-4" aria-hidden /> {actions.syncZoho.isPending ? 'Syncing…' : 'Sync from Zoho'}
            </Button>
          </FileRow>
          <FileRow
            label="Trial balance"
            applied={draft.data?.uploads?.tb ?? null}
            busy={busy}
            onDrop={(f) => send('tb', f)}
            pickers={[{ label: 'Upload Tally', input: 'Choose Tally trial balance', onFile: (f) => send('tb', f) }]}
          />
          <FileRow
            label="Client revenue"
            applied={draft.data?.uploads?.sales ?? null}
            busy={busy}
            onDrop={(f) => send('sales', f)}
            pickers={[
              { label: 'Upload Tally sales register', input: 'Choose Tally sales register', onFile: (f) => send('sales', f) },
              { label: 'Upload Zoho sales export', input: 'Choose Zoho Books sales export', accept: '.xlsx,.xls,.csv', onFile: (f) => send('sales', f) },
            ]}
            note={
              draft.data?.uploads?.sales
                ? `${draft.data.uploads.sales.stats.revenueSource === 'zoho' ? 'Zoho Books' : 'Tally'} · ${draft.data.uploads.sales.stats.parties?.length ?? 0} clients · ${exact(draft.data.uploads.sales.stats.total)} before GST`
                : 'Revenue per client: Tally Sales Register, or Zoho Books Sales by Customer'
            }
          />
          <FilesThisMonth files={uploads.data ?? []} month={month} onApply={apply} />
        </div>
      </DashSection>

      {staged ? <StagedResult staged={staged} month={month} onApply={apply} onDiscard={discard} onOpenMonth={onOpenMonth} busy={actions.applyUpload.isPending} /> : null}
      {noSetup && manages ? <LegacyImport bookId={bookId} month={month} /> : null}
      {unmapped.length && setup.data ? <NewLedgerCard bookId={bookId} month={month} ledgers={unmapped} heads={setup.data.reportHeads} /> : null}
      {unmatched.length && setup.data ? <NewEmployeeCard bookId={bookId} month={month} rows={unmatched} serviceLines={setup.data.serviceLines} /> : null}
      {newColumns.length ? <NewColumnCard bookId={bookId} month={month} columns={newColumns} /> : null}
    </div>
  );
}

type Picker = { label: string; input: string; accept?: string; onFile: (f: File) => void };

/** One kind of file: its label, the applied file (or "Nothing yet"), and its buttons. A file dropped on the row goes to `onDrop`. */
function FileRow({
  label,
  applied,
  busy,
  onDrop,
  pickers,
  note,
  children,
}: {
  label: string;
  applied: UploadDto | null;
  busy: boolean;
  onDrop: (f: File) => void;
  pickers: Picker[];
  note?: ReactNode;
  children?: ReactNode;
}) {
  const inputs = useRef<Array<HTMLInputElement | null>>([]);
  const [over, setOver] = useState(false);
  return (
    <div
      data-testid={`row-${label}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (f) onDrop(f);
      }}
      className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2 md:px-5', over && 'bg-brand-soft ring-1 ring-inset ring-brand')}
    >
      <span className="w-28 shrink-0 text-[13px] font-medium text-ink-2">{label}</span>
      <div className="flex min-w-0 flex-1 flex-col">
        {applied ? (
          <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-ink">
            <Check className="h-4 w-4 shrink-0 text-positive" aria-label="Applied" />
            <span className="truncate">{applied.fileName}</span>
          </span>
        ) : (
          <span className="flex items-center gap-1.5 text-[13px] text-ink-muted">
            <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden /> Nothing yet
          </span>
        )}
        {note ? <span className="text-[12px] text-ink-muted">{note}</span> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {pickers.map((p, i) => (
          <span key={p.label} className="contents">
            <input
              ref={(el) => {
                inputs.current[i] = el;
              }}
              type="file"
              accept={p.accept ?? '.xlsx,.xls'}
              className="hidden"
              aria-label={p.input}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) p.onFile(f);
                e.target.value = '';
              }}
            />
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => inputs.current[i]?.click()}>
              {p.label}
            </Button>
          </span>
        ))}
        {children}
      </div>
    </div>
  );
}
