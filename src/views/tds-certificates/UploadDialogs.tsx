'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useTdsPull, useTdsSharepointZips, useTdsUpload } from '@/hooks/use-tds-certificates';
import { certificateFormName, periodLabel } from '@/lib/tds-certificates/match';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import type { TdsPeriod, TdsReadCardDto } from '@/lib/tds-certificates/wire';
import { kb, when } from './shared';

const periodText = (p: TdsPeriod) => `${certificateFormName(p.form)} · ${periodLabel(p.fy, p.quarter)}`;

function staged(card: TdsReadCardDto) {
  toastSuccess(`${card.upload.pdfCount} certificates read`, `${card.matched} matched by PAN. Check the read card, then Apply.`);
}

/** The zip password box: used to open the zip once, never kept. */
function PasswordField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1 text-[13px] text-ink-2">
      Zip password (TRACES sends it; leave empty if the zip has none)
      <Input type="password" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} />
      <span className="text-[12px] text-ink-muted">Used once to open the zip. It is not saved anywhere.</span>
    </label>
  );
}

export function UploadDialog({
  open,
  onOpenChange,
  client,
  period,
  sharepointWriteOn,
  onStaged,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  client: string;
  period: TdsPeriod;
  sharepointWriteOn: boolean;
  onStaged: () => void;
}) {
  const upload = useTdsUpload(client);
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [save, setSave] = useState(true);
  const close = () => {
    setFile(null);
    setPassword('');
    onOpenChange(false);
  };
  const submit = () =>
    file &&
    upload.mutate(
      { period, file, password, saveToSharepoint: sharepointWriteOn && save },
      {
        onSuccess: (card) => {
          staged(card);
          close();
          onStaged();
        },
        onError: (e) => toastError('Could not read the zip', (e as Error).message),
      },
    );
  return (
    <Modal
      open={open}
      onOpenChange={(o) => (o ? onOpenChange(true) : close())}
      title="Upload the TRACES zip"
      sub={periodText(period)}
      size="md"
      footer={
        <Button onClick={submit} disabled={!file || upload.isPending}>
          {upload.isPending ? 'Reading…' : 'Read zip'}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <label
          className="flex min-h-[96px] cursor-pointer flex-col items-center justify-center gap-1 rounded-md border-1.5 border-dashed border-line-strong px-4 py-6 text-center text-[13px] text-ink-2"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) setFile(f);
          }}
        >
          <input type="file" accept=".zip,.pdf,application/zip,application/pdf" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          {file ? (
            <span className="font-medium text-ink">
              {file.name} · {kb(file.size)}
            </span>
          ) : (
            <span>Drop the zip here, or click to pick it (zip or one PDF, up to 50 MB)</span>
          )}
          <span className="text-[12px] text-ink-muted">Each PDF is matched to a deductee by the PAN in its file name.</span>
        </label>
        <PasswordField value={password} onChange={setPassword} />
        <label className="flex items-start gap-2 text-[13px] text-ink-2">
          <Checkbox checked={sharepointWriteOn && save} disabled={!sharepointWriteOn} onCheckedChange={(v) => setSave(v === true)} className="mt-0.5" />
          <span>
            Also save the zip to the client&apos;s SharePoint folder
            {!sharepointWriteOn ? (
              <span className="block text-[12px] text-ink-muted">Off for now: VCFO can only read SharePoint until a Microsoft admin approves write access (Files.ReadWrite.All). Pull from SharePoint works today.</span>
            ) : null}
          </span>
        </label>
      </div>
    </Modal>
  );
}

export function PullDialog({ open, onOpenChange, client, period, onStaged }: { open: boolean; onOpenChange: (v: boolean) => void; client: string; period: TdsPeriod; onStaged: () => void }) {
  const zips = useTdsSharepointZips(client, open);
  const pull = useTdsPull(client);
  const [itemId, setItemId] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const close = () => {
    setItemId(null);
    setPassword('');
    onOpenChange(false);
  };
  const submit = () =>
    itemId &&
    pull.mutate(
      { period, itemId, password },
      {
        onSuccess: (card) => {
          staged(card);
          close();
          onStaged();
        },
        onError: (e) => toastError('Could not pull the zip', (e as Error).message),
      },
    );
  const list = zips.data?.zips ?? [];
  return (
    <Modal
      open={open}
      onOpenChange={(o) => (o ? onOpenChange(true) : close())}
      title="Pull from SharePoint"
      sub={zips.data ? `${zips.data.folderName} · ${periodText(period)}` : periodText(period)}
      size="md"
      footer={
        <Button onClick={submit} disabled={!itemId || pull.isPending}>
          {pull.isPending ? 'Pulling…' : 'Pull and read'}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        {zips.isLoading ? <p className="text-[13px] text-ink-muted">Looking in the client&apos;s SharePoint folder…</p> : null}
        {zips.error ? <p className="text-[13px] text-warning">{(zips.error as Error).message}</p> : null}
        {zips.data && list.length === 0 ? <p className="text-[13px] text-ink-muted">No zip in the client&apos;s SharePoint folder (three folders deep).</p> : null}
        {list.length ? (
          <ul className="flex max-h-[280px] flex-col overflow-y-auto rounded-md border border-line">
            {list.map((z) => (
              <li key={z.itemId} className="border-t border-line-soft first:border-t-0">
                <label className="flex cursor-pointer items-center gap-2 px-3 py-2 text-[13px]">
                  <input type="radio" name="tds-zip" checked={itemId === z.itemId} onChange={() => setItemId(z.itemId)} />
                  <span className="min-w-0 flex-1 truncate" title={z.path}>
                    {z.path}
                  </span>
                  <span className="whitespace-nowrap text-[12px] text-ink-muted">
                    {kb(z.sizeBytes)} · {when(z.modifiedAt)}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        ) : null}
        <PasswordField value={password} onChange={setPassword} />
      </div>
    </Modal>
  );
}
