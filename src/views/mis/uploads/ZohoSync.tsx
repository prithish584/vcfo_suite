'use client';

import { useId, useState, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FilterSelect } from '@/components/ui/native-select';
import { MisApiError, misErrorText } from '@/hooks/use-mis';
import { useMisZoho, useMisZohoSync } from '@/hooks/use-mis-zoho';
import type { StagedUploadDto } from '@/lib/mis/wire';
import { toastError } from '@/lib/toast-errors';
import { FileRow } from './FileRow';
import type { FileDef, FileState } from './upload-files';

/**
 * "Sync from Zoho" on the Upload data panel. Client revenue can be read straight from Zoho Books
 * (`useMisZohoSync` with `what: 'sales'`), once a firm admin has connected Zoho and the book has a
 * Zoho Books organisation chosen; the staged upload it returns goes on to the Dashboard like an
 * uploaded file. Zoho Books does not give the trial balance to apps yet, so the trial balance row's
 * button only explains that and never calls the server.
 */

const NOT_CONNECTED = 'Zoho is not connected yet. A firm admin connects it once in Firm settings > Integrations.';

const syncIcon = <RefreshCw size={14} strokeWidth={1.8} aria-hidden />;

/** The client revenue row, with Sync from Zoho next to its Upload button and the Zoho Books organisation under its text. */
export function ZohoSalesRow({
  bookId,
  month,
  def,
  state,
  upload,
  busy,
  onStaged,
}: {
  bookId: string;
  month: string;
  def: FileDef;
  state: FileState;
  upload: ReactNode;
  busy: boolean;
  onStaged: (staged: StagedUploadDto) => void;
}) {
  const zoho = useMisZoho(bookId);
  const sync = useMisZohoSync(bookId, month);
  const [notice, setNotice] = useState(false);
  const [changing, setChanging] = useState(false);
  const selectId = useId();
  const z = zoho.data;
  const ready = Boolean(z?.configured && z.connected);
  const chosen = ready && Boolean(z?.orgId);

  const run = () => {
    if (!ready) return setNotice(true);
    sync.mutate(
      { what: 'sales' },
      {
        onSuccess: (staged) => onStaged(staged),
        onError: (e) => toastError('Could not sync from Zoho', e instanceof MisApiError && e.code ? misErrorText(e.code) : e.message),
      },
    );
  };
  const choose = (orgId: string) =>
    zoho.setOrg.mutate(orgId || null, {
      onSuccess: () => setChanging(false),
      onError: (e: Error) => toastError('Could not save the organisation', e.message),
    });

  const select =
    z && z.canChoose ? (
      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12.5px] text-ink-2">
        <label htmlFor={selectId}>Zoho Books organisation</label>
        <FilterSelect
          id={selectId}
          value={z.orgId ?? ''}
          disabled={zoho.setOrg.isPending}
          onChange={(e) => choose(e.target.value)}
          options={[{ value: '', label: 'Choose…' }, ...z.orgs.map((o) => ({ value: o.id, label: o.name }))]}
        />
      </div>
    ) : (
      <p className="mt-1 text-[12.5px] text-ink-muted">The MIS manager chooses the Zoho Books organisation first.</p>
    );

  const orgLine = (
    <p className="mt-1 text-[12.5px] text-ink-muted">
      Zoho: <span className="text-ink-2">{z?.orgName ?? z?.orgId}</span>
      {z?.canChoose ? (
        <>
          {' · '}
          <Button variant="link" size="sm" className="text-[12.5px]" onClick={() => setChanging(true)}>
            Change
          </Button>
        </>
      ) : null}
    </p>
  );
  const notConnected = notice ? (
    <p className="mt-1 text-[12.5px] text-ink-2" role="status">
      {NOT_CONNECTED}
    </p>
  ) : null;
  const extra = !ready ? notConnected : !chosen || changing ? select : orgLine;

  return (
    <FileRow
      def={def}
      state={state}
      extra={extra}
      actions={
        <>
          {upload}
          <Button size="sm" variant="secondary" disabled={busy || sync.isPending || !z || (ready && !chosen)} onClick={run}>
            {syncIcon}
            {sync.isPending ? 'Syncing…' : 'Sync from Zoho'}
          </Button>
        </>
      }
    />
  );
}

/** The trial balance row: a quiet Sync from Zoho that says why the trial balance must be exported instead. */
export function ZohoTbRow({ def, state, upload }: { def: FileDef; state: FileState; upload: ReactNode }) {
  const [notice, setNotice] = useState(false);
  return (
    <FileRow
      def={def}
      state={state}
      extra={
        notice ? (
          <p className="mt-1 text-[12.5px] text-ink-2" role="status">
            {misErrorText('zoho_tb_not_available')}
          </p>
        ) : null
      }
      actions={
        <>
          {upload}
          <Button size="sm" variant="quiet" onClick={() => setNotice(true)}>
            {syncIcon}
            Sync from Zoho
          </Button>
        </>
      }
    />
  );
}
