'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useMisTeam } from '@/hooks/use-mis';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { INPUT, LABEL } from '../ui';

/**
 * The MIS team (firm-wide admins only): staff who manage every MIS book, with salaries, Export and
 * Send email, whatever their app role. A person needs a staff login first (Firm people).
 */
export function TeamDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const team = useMisTeam(open);
  const [email, setEmail] = useState('');
  const add = () =>
    team.add.mutate(email, {
      onSuccess: () => {
        toastSuccess('Added to the MIS team');
        setEmail('');
      },
      onError: (e) => toastError('Could not add', e.message),
    });
  const members = team.list.data ?? [];
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="MIS team" sub="They manage every client's MIS: salaries, Export and Send email, whatever their role.">
      <div className="flex flex-col gap-3 text-[13px]">
        <div className="flex items-end gap-2">
          <label className={`${LABEL} flex-1`}>
            Email
            <input className={INPUT} type="email" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && email.trim() && add()} />
          </label>
          <Button onClick={add} disabled={!email.trim() || team.add.isPending}>
            Add
          </Button>
        </div>
        {members.length ? (
          <ul className="flex flex-col divide-y divide-line-soft rounded-md border border-line">
            {members.map((m) => (
              <li key={m.userId} className="flex items-center gap-2 px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-ink">
                  {m.name ?? m.email} <span className="text-ink-muted">{m.email}</span>
                </span>
                <span className="text-[12px] text-ink-muted">{m.role}</span>
                <Button size="sm" variant="quiet" onClick={() => team.remove.mutate(m.userId, { onError: (e) => toastError('Could not remove', e.message) })}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        ) : team.list.isLoading ? null : (
          <p className="text-ink-muted">No one yet. Admins already manage every MIS.</p>
        )}
      </div>
    </Modal>
  );
}
