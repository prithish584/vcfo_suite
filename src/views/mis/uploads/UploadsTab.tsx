'use client';

import { useRef, useState } from 'react';
import { RefreshCw, Upload } from 'lucide-react';
import { DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/spectrum-chip';
import { useDraftMonth, useMisActions, useMisSetup, useMisUploads } from '@/hooks/use-mis';
import type { StagedUploadDto } from '@/lib/mis/wire';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { monthLabel, rupees } from '../format';
import { NewColumnCard } from './NewColumnCard';
import { NewEmployeeCard } from './NewEmployeeCard';
import { NewLedgerCard } from './NewLedgerCard';

/**
 * The Uploads tab (docs/specs/mis/WIREFRAMES.md, sections 2 and 3). Drop the entomo report and the
 * Tally trial balance exactly as downloaded; the app reads them, says what it found, and Apply makes
 * them the month's files. The entomo sheet has two ways in (owner, 1 Dec 2026): Upload sheet (entomo)
 * and Sync from Zoho, which stages the same sheet fetched from Zoho (`src/lib/mis/sources/zoho.ts`). Anything new (a ledger with no report head, a person not in the master, a
 * client column not set up) gets a card, filled in once and remembered for every later month.
 */
export function UploadsTab({ bookId, month, onOpenMonth }: { bookId: string; month: string; onOpenMonth: (month: string) => void }) {
  const draft = useDraftMonth(bookId, month);
  const setup = useMisSetup(bookId);
  const uploads = useMisUploads(bookId, month);
  const actions = useMisActions(bookId, month);
  const [staged, setStaged] = useState<StagedUploadDto | null>(null);
  const [zohoNote, setZohoNote] = useState<string | null>(null);
  const manages = draft.data?.manages ?? false;

  const send = (kind: 'tb' | 'timesheet', file: File) =>
    actions.upload.mutate(
      { kind, file, month: kind === 'timesheet' ? month : undefined },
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
  const lastSync = (uploads.data ?? []).find((u) => u.kind === 'timesheet' && u.stats.source === 'zoho');
  const apply = (id: string) =>
    actions.applyUpload.mutate(id, {
      onSuccess: () => {
        setStaged(null);
        toastSuccess(`Applied to ${monthLabel(month)}`);
      },
      onError: (e) => toastError('Could not apply', e.message),
    });
  const discard = (id: string) => actions.discardUpload.mutate(id, { onSuccess: () => setStaged(null), onError: (e) => toastError('Could not discard', e.message) });

  const unmapped = draft.data?.snapshot.statement.unmapped.map((u) => u.ledger) ?? [];
  const unmatched = draft.data?.unmatched ?? [];
  const newColumns = draft.data?.newColumns ?? [];
  const noSetup = setup.data && setup.data.reportHeads.length === 0;

  return (
    <div className="flex flex-col gap-4">
      {noSetup && manages ? <LegacyImport bookId={bookId} month={month} /> : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <DropZone title="entomo report" chooseLabel="Upload sheet (entomo)" hint={`As downloaded (.xlsx). The ${monthLabel(month)} sheet is read.`} busy={actions.upload.isPending} onFile={(f) => send('timesheet', f)}>
          <Button size="sm" variant="secondary" disabled={actions.syncZoho.isPending} onClick={sync}>
            <RefreshCw className="h-4 w-4" aria-hidden /> {actions.syncZoho.isPending ? 'Syncing…' : 'Sync from Zoho'}
          </Button>
          {lastSync ? <p className="w-full text-[12px] text-ink-muted">Last synced {new Date(lastSync.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p> : null}
          {zohoNote ? (
            <p role="status" className="w-full text-[12.5px] text-warning">
              {zohoNote}
            </p>
          ) : null}
        </DropZone>
        <DropZone title="Tally trial balance" hint="As exported (.xlsx), with the month as the period." busy={actions.upload.isPending} onFile={(f) => send('tb', f)} />
      </div>

      {staged ? <StagedResult staged={staged} month={month} onApply={apply} onDiscard={discard} onOpenMonth={onOpenMonth} busy={actions.applyUpload.isPending} /> : null}

      {unmapped.length && setup.data ? <NewLedgerCard bookId={bookId} month={month} ledgers={unmapped} heads={setup.data.reportHeads} /> : null}
      {unmatched.length && setup.data ? <NewEmployeeCard bookId={bookId} month={month} rows={unmatched} serviceLines={setup.data.serviceLines} /> : null}
      {newColumns.length ? <NewColumnCard bookId={bookId} month={month} columns={newColumns} /> : null}

      <DashSection title="Files this month" meta={monthLabel(month)} loading={uploads.isLoading}>
        {(uploads.data ?? []).length === 0 ? (
          <p className="py-2 text-[13px] text-ink-muted">Nothing uploaded for {monthLabel(month)} yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line-soft">
            {(uploads.data ?? []).map((u) => (
              <li key={u.id} className="flex flex-wrap items-center gap-2 py-2 text-[13.5px]">
                <span className="w-36 shrink-0 text-ink-muted">{u.kind === 'tb' ? 'Trial balance' : 'entomo report'}</span>
                <span className="min-w-0 flex-1 truncate text-ink">{u.fileName}</span>
                <span className="text-[12px] text-ink-muted">{u.stats.source === 'zoho' ? 'From Zoho' : 'Uploaded'}</span>
                <Chip tone={u.status === 'applied' ? 'ok' : u.status === 'staged' ? 'warn' : 'idle'}>{u.status === 'applied' ? 'Applied' : u.status === 'staged' ? 'Not applied' : 'Set aside'}</Chip>
                {u.status === 'staged' ? (
                  <Button size="sm" variant="secondary" onClick={() => apply(u.id)}>
                    Apply
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </DashSection>
    </div>
  );
}

function DropZone({ title, hint, busy, onFile, chooseLabel = 'Choose file', children }: { title: string; hint: string; busy: boolean; onFile: (f: File) => void; chooseLabel?: string; children?: React.ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (f) onFile(f);
      }}
      className={`flex flex-col items-center gap-2 rounded-lg border-1.5 px-4 py-6 text-center ${over ? 'border-brand bg-brand-soft' : 'border-line-strong bg-surface-raised'}`}
    >
      <Upload className="h-5 w-5 text-ink-muted" aria-hidden />
      <p className="text-[14px] font-semibold text-ink">Drop {title} here</p>
      <p className="text-[12.5px] text-ink-muted">{hint}</p>
      <input
        ref={input}
        type="file"
        accept=".xlsx,.xls"
        className="hidden"
        aria-label={`Choose ${title}`}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = '';
        }}
      />
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
          {chooseLabel}
        </Button>
        {children}
      </div>
    </div>
  );
}

function StagedResult({
  staged,
  month,
  busy,
  onApply,
  onDiscard,
  onOpenMonth,
}: {
  staged: StagedUploadDto;
  month: string;
  busy: boolean;
  onApply: (id: string) => void;
  onDiscard: (id: string) => void;
  onOpenMonth: (month: string) => void;
}) {
  const u = staged.upload;
  const other = staged.month !== month;
  const lines: string[] = [];
  if (u.kind === 'tb') {
    lines.push(`${u.stats.rows} ledgers · ${u.stats.periodText ?? 'no period line'}`);
    lines.push(Math.abs((u.stats.debit ?? 0) - (u.stats.credit ?? 0)) < 1 ? 'Debit equals credit' : `Debit ${rupees(u.stats.debit)} vs credit ${rupees(u.stats.credit)}`);
    if (staged.unmappedLedgers?.length) lines.push(`${staged.unmappedLedgers.length} new ledgers to map after Apply`);
  } else {
    lines.push(`${u.stats.rows} employees · ${u.stats.columns ?? 0} client columns · sheet ${u.sheetName ?? ''}`);
    lines.push(`${rupees(u.stats.gross)} gross · ${u.stats.hours ?? 0} hours`);
    if (staged.newEmployees?.length) lines.push(`${staged.newEmployees.length} new: ${staged.newEmployees.map((e) => e.rawName).join(', ')}`);
    if (staged.ambiguous?.length) lines.push(`${staged.ambiguous.length} names fit two people: ${staged.ambiguous.map((e) => e.rawName).join(', ')}`);
    if (staged.newColumns?.length) lines.push(`${staged.newColumns.length} new client columns: ${staged.newColumns.join(', ')}`);
  }
  return (
    <DashSection title="Last upload" meta={u.fileName}>
      <ul className="flex flex-col gap-1 text-[13.5px] text-ink">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {other ? (
        <p className="mt-2 text-[13px] text-warning">
          This file is for {monthLabel(staged.month)}.{' '}
          <button type="button" className="font-medium text-brand-text underline" onClick={() => onOpenMonth(staged.month)}>
            Open {monthLabel(staged.month)}
          </button>
        </p>
      ) : null}
      <div className="mt-3 flex gap-2">
        <Button variant="secondary" onClick={() => onDiscard(u.id)}>
          Discard
        </Button>
        <Button disabled={busy} onClick={() => onApply(u.id)}>
          Apply to {monthLabel(staged.month)}
        </Button>
      </div>
    </DashSection>
  );
}

function LegacyImport({ bookId, month }: { bookId: string; month: string }) {
  const actions = useMisActions(bookId, month);
  const input = useRef<HTMLInputElement>(null);
  return (
    <DashSection title="Set up from the client's existing MIS workbook">
      <p className="text-[13.5px] text-ink-2">Upload the workbook the team uses today. Its mapping sheet gives the service lines, report heads and ledger mapping, so the first trial balance maps itself.</p>
      <input
        ref={input}
        type="file"
        accept=".xlsx"
        className="hidden"
        aria-label="Choose the MIS workbook"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          actions.importLegacy.mutate(f, {
            onSuccess: (r) => toastSuccess('Set-up imported', `${r.serviceLines} service lines, ${r.heads} report heads, ${r.ledgers} ledgers`),
            onError: (err) => toastError('Could not import the set-up', err.message),
          });
        }}
      />
      <Button className="mt-3" size="sm" variant="secondary" disabled={actions.importLegacy.isPending} onClick={() => input.current?.click()}>
        Choose workbook
      </Button>
    </DashSection>
  );
}
