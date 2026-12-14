'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { FilterSelect } from '@/components/ui/native-select';
import { useTdsBoard, useTdsImportRecipients, useTdsRemoveRecipient, useTdsSaveRecipient } from '@/hooks/use-tds-certificates';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import type { TdsPeriod, TdsRecipientDto, TdsRecipientKindWire } from '@/lib/tds-certificates/wire';
import { CARD, ROW_BTN, TD, TH } from './shared';

const KIND_LABEL: Record<TdsRecipientKindWire, string> = { employee: 'Employee (Form 16)', vendor: 'Vendor (Form 16A)', client: 'Client (Form 16A)' };

/**
 * Recipients: who each PAN's certificate goes to. One row per PAN for the client. "In bulk" means
 * "Ask approval for all ready" includes them; Share on one certificate works either way.
 */
export function RecipientsTab({ client, period }: { client: string; period: TdsPeriod }) {
  const board = useTdsBoard(client, period);
  const remove = useTdsRemoveRecipient(client);
  const [editing, setEditing] = useState<TdsRecipientDto | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  if (board.isLoading) return <div className={`${CARD} h-40`} />;
  if (board.error) return <EmptyState tone="notice" title={(board.error as Error).message} />;
  const list = board.data!.recipients;
  return (
    <div className={CARD}>
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <p className="text-[13px] text-ink-2">A certificate goes only to the email saved here for its PAN. Nothing is ever sent to an address typed at send time.</p>
        <span className="ml-auto flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => setImporting(true)}>
            Paste a list
          </Button>
          <Button size="sm" onClick={() => setEditing('new')}>
            <Plus className="h-4 w-4" /> Add recipient
          </Button>
        </span>
      </div>
      {list.length === 0 ? (
        <EmptyState className="m-3" title="No recipients yet. Add each deductee's PAN, name and email, or paste them from Excel." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={TH}>PAN</th>
                <th className={TH}>Name</th>
                <th className={TH}>Email</th>
                <th className={TH}>Kind</th>
                <th className={TH}>In bulk</th>
                <th className={TH} />
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id}>
                  <td className={`${TD} font-mono text-[12.5px]`}>{r.pan}</td>
                  <td className={TD}>{r.name}</td>
                  <td className={`${TD} text-ink-2`}>{r.email}</td>
                  <td className={TD}>{KIND_LABEL[r.kind]}</td>
                  <td className={TD}>{r.autoShare ? 'Yes' : 'No'}</td>
                  <td className={`${TD} whitespace-nowrap text-right`}>
                    <Button variant="quiet" className={ROW_BTN} onClick={() => setEditing(r)}>
                      Edit
                    </Button>
                    <Button
                      variant="quiet"
                      className={ROW_BTN}
                      disabled={remove.isPending}
                      onClick={() => remove.mutate(r.id, { onError: (e) => toastError('Could not remove', (e as Error).message) })}
                    >
                      Remove
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing ? <RecipientDialog client={client} recipient={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
      {importing ? <ImportDialog client={client} onClose={() => setImporting(false)} /> : null}
    </div>
  );
}

function RecipientDialog({ client, recipient, onClose }: { client: string; recipient: TdsRecipientDto | null; onClose: () => void }) {
  const save = useTdsSaveRecipient(client);
  const [v, setV] = useState({
    pan: recipient?.pan ?? '',
    name: recipient?.name ?? '',
    email: recipient?.email ?? '',
    kind: recipient?.kind ?? ('vendor' as TdsRecipientKindWire),
    autoShare: recipient?.autoShare ?? true,
  });
  const submit = () =>
    save.mutate({ id: recipient?.id, ...v }, { onSuccess: onClose, onError: (e) => toastError('Could not save', (e as Error).message) });
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={recipient ? 'Edit recipient' : 'Add recipient'}
      size="sm"
      footer={
        <Button onClick={submit} disabled={save.isPending || !v.pan.trim() || !v.name.trim() || !v.email.trim()}>
          Save
        </Button>
      }
    >
      <div className="flex flex-col gap-3 text-[13px] text-ink-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="tds-recipient-pan">PAN</label>
          <Input id="tds-recipient-pan" value={v.pan} maxLength={10} className="font-mono" onChange={(e) => setV({ ...v, pan: e.target.value.toUpperCase() })} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="tds-recipient-name">Name</label>
          <Input id="tds-recipient-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="tds-recipient-email">Email</label>
          <Input id="tds-recipient-email" type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="tds-recipient-kind">Kind</label>
          <FilterSelect
            id="tds-recipient-kind"
            size="md"
            value={v.kind}
            onChange={(e) => setV({ ...v, kind: e.target.value as TdsRecipientKindWire })}
            options={(Object.keys(KIND_LABEL) as TdsRecipientKindWire[]).map((k) => ({ value: k, label: KIND_LABEL[k] }))}
          />
        </div>
        <div className="flex items-center gap-2">
          <Checkbox id="tds-recipient-bulk" checked={v.autoShare} onCheckedChange={(c) => setV({ ...v, autoShare: c === true })} />
          <label htmlFor="tds-recipient-bulk">Include in &quot;Ask approval for all ready&quot;</label>
        </div>
      </div>
    </Modal>
  );
}

function ImportDialog({ client, onClose }: { client: string; onClose: () => void }) {
  const run = useTdsImportRecipients(client);
  const [text, setText] = useState('');
  const submit = () =>
    run.mutate(text, {
      onSuccess: (r) => {
        if (r.errors.length) toastError(`${r.saved} saved, ${r.errors.length} rows not read`, `Lines ${r.errors.slice(0, 8).map((e) => e.line).join(', ')}: check the PAN, name and email.`);
        else toastSuccess(`${r.saved} recipient${r.saved === 1 ? '' : 's'} saved`);
        onClose();
      },
      onError: (e) => toastError('Could not read the list', (e as Error).message),
    });
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title="Paste recipients"
      sub="One per line: PAN, name, email, and optionally employee / vendor / client"
      size="md"
      footer={
        <Button onClick={submit} disabled={run.isPending || !text.trim()}>
          Save list
        </Button>
      }
    >
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={10}
        placeholder={'ABCDE1234F\tAcme Supplies\taccounts@acme.example\tvendor'}
        className="w-full rounded-md border-1.5 border-line-strong bg-surface-raised p-2 font-mono text-[12.5px] text-ink"
      />
      <p className="mt-2 text-[12.5px] text-ink-muted">Copy the columns from Excel and paste here. A PAN already saved is updated with the new name and email.</p>
    </Modal>
  );
}
