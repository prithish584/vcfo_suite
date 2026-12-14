'use client';

import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FilterSelect } from '@/components/ui/native-select';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { toastSaved } from '@/components/ui/toast-saved';
import { toastError } from '@/lib/toast-errors';
import { SettingsRow } from './settings-layout';

/**
 * Delegate on leave (owner answer Q6): From, To, Delegate and a note, then Save. While the leave
 * is on, the person's projects and approvals go to the delegate; cancelling returns them at once.
 * The Profile's Leave section shows it for the signed-in person; Firm people opens it for someone
 * else (`profileId`), which only a firm admin may do.
 */

interface LeaveView {
  id: string;
  delegateId: string;
  delegateName: string;
  startsOn: string;
  endsOn: string;
  note: string | null;
  active: boolean;
  label: string;
}

interface DelegateOption {
  id: string;
  name: string;
}

function query(profileId?: string): string {
  return profileId ? `?profileId=${encodeURIComponent(profileId)}` : '';
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function LeaveEditor({ profileId, onSaved }: { profileId?: string; onSaved?: () => void }) {
  const [loading, setLoading] = useState(true);
  const [leave, setLeave] = useState<LeaveView | null>(null);
  const [delegates, setDelegates] = useState<DelegateOption[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [delegateId, setDelegateId] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  // Ids for the reason link; Firm people can show this editor for someone else.
  const uid = useId();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [l, d] = await Promise.all([fetch(`/api/leave${query(profileId)}`), fetch(`/api/leave/delegates${query(profileId)}`)]);
      const lj = await readJson(l);
      const dj = await readJson(d);
      const current = (lj.leave as LeaveView | null) ?? null;
      setLeave(current);
      setDelegates((dj.delegates as DelegateOption[] | undefined) ?? []);
      setFrom(current?.startsOn ?? '');
      setTo(current?.endsOn ?? '');
      setDelegateId(current?.delegateId ?? '');
      setNote(current?.note ?? '');
    } catch {
      toastError('Could not load leave');
    } finally {
      setLoading(false);
    }
  }, [profileId]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/leave', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileId, delegateId, startsOn: from, endsOn: to, note }),
      });
      const json = await readJson(res);
      if (!res.ok) {
        toastError('Leave not saved', typeof json.error === 'string' ? json.error : undefined);
        return;
      }
      toastSaved('Leave saved', { sub: 'The delegate has been told.' });
      await load();
      onSaved?.();
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/leave${query(profileId)}`, { method: 'DELETE' });
      if (!res.ok) {
        const json = await readJson(res);
        toastError('Leave not cancelled', typeof json.error === 'string' ? json.error : undefined);
        return;
      }
      toastSaved('Leave cancelled');
      await load();
      onSaved?.();
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <p className="px-4 py-4 text-[13px] text-ink-muted md:px-5">Loading…</p>;
  }

  const options = [{ value: '', label: delegates.length ? 'Pick a delegate' : 'No one with the same role' }, ...delegates.map((d) => ({ value: d.id, label: d.name }))];

  // Why Save is off, in form order; each reason moves to its field.
  const blocker = firstBlocker([
    { when: !from, reason: 'Pick the first day', to: `${uid}-from` },
    { when: !to, reason: 'Pick the last day', to: `${uid}-to` },
    { when: !delegateId, reason: delegates.length ? 'Pick a delegate' : 'No one with the same role', to: delegates.length ? `${uid}-delegate` : undefined },
  ]);

  return (
    <form onSubmit={save}>
      {leave ? (
        <SettingsRow label={leave.active ? 'On leave now' : 'Leave booked'} hint={leave.label}>
          <span className="flex flex-wrap items-center gap-2">
            <span>Delegate: {leave.delegateName}</span>
            <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={cancel}>
              Cancel leave
            </Button>
          </span>
        </SettingsRow>
      ) : null}
      <SettingsRow label="From">
        <Input id={`${uid}-from`} type="date" aria-label="From" value={from} onChange={(e) => setFrom(e.target.value)} required />
      </SettingsRow>
      <SettingsRow label="To">
        <Input id={`${uid}-to`} type="date" aria-label="To" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} required />
      </SettingsRow>
      <SettingsRow label="Delegate" hint="Gets your projects and approvals">
        <FilterSelect id={`${uid}-delegate`} size="md" aria-label="Delegate" options={options} value={delegateId} onChange={(e) => setDelegateId(e.target.value)} required />
      </SettingsRow>
      <SettingsRow label="Note" hint="Optional">
        <Input aria-label="Note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      </SettingsRow>
      <div className="flex items-center justify-end gap-3 border-t border-line-soft px-4 py-3 md:px-5">
        <SubmitBlockNote id={`${uid}-why`} blocker={blocker} className="mr-auto" />
        <Button type="submit" size="sm" disabled={busy || Boolean(blocker)} aria-describedby={blocker ? `${uid}-why` : undefined}>
          Save
        </Button>
      </div>
    </form>
  );
}
