'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Crown, LogOut } from 'lucide-react';
import { DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/spectrum-chip';
import { EmptyState, SkeletonRows } from '@/components/ui/empty-state';
import { DangerConfirm } from '@/components/ui/danger-confirm';
import { useSuperStaff } from '@/components/super/assign/use-super-staff';
import { useApp } from '@/context/AppContext';
import type { OwnerPower } from '@/lib/access/owner';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';

/**
 * Firm settings > Roles > Owner powers (docs/specs/access-control/ONE-APP.md). Only the super
 * admin sees it. It lists what only the owner can do, the current super admins, and the two
 * owner actions: make a firm admin a super admin, and step down to firm admin.
 */

interface OwnerData {
  superAdmins: { userId: string; name: string; email: string }[];
  powers: OwnerPower[];
}

const OWNER_QUERY_KEY = ['access-owner'] as const;

async function readJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? 'request_failed');
  return data;
}

const SELECT =
  'h-control-md w-full rounded-md border-1.5 border-line-strong bg-surface-raised px-3 text-[14px] text-ink focus-visible:border-brand focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus-ring/25';

export function OwnerPowersSection() {
  const { user } = useApp();
  const qc = useQueryClient();
  const router = useRouter();
  const staff = useSuperStaff();
  const owner = useQuery({
    queryKey: OWNER_QUERY_KEY,
    queryFn: async () => readJson<OwnerData>(await fetch('/api/access/owner')),
  });
  const [pick, setPick] = useState('');
  const [confirmPromote, setConfirmPromote] = useState(false);
  const [confirmStepDown, setConfirmStepDown] = useState(false);

  const act = useMutation({
    mutationFn: async (body: { action: 'promote'; userId: string } | { action: 'step_down' }) =>
      readJson<{ ok: true }>(
        await fetch('/api/access/owner', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: OWNER_QUERY_KEY });
      void qc.invalidateQueries({ queryKey: ['admin-people'] });
    },
  });

  // Only an active firm admin can become a super admin.
  const admins = staff.firmAdmins.filter((a) => a.role === 'admin');
  const picked = admins.find((a) => a.id === pick);
  const others = (owner.data?.superAdmins ?? []).filter((s) => s.userId !== user?.id);

  return (
    <DashSection title="Owner powers" headIcon={{ icon: Crown, tone: 'violet' }} meta={owner.data ? String(owner.data.superAdmins.length) : undefined}>
      {owner.isPending ? (
        <SkeletonRows rows={3} />
      ) : owner.isError ? (
        <EmptyState
          title={errorMessage(owner.error, 'Owner powers could not load')}
          action={
            <Button size="sm" variant="outline" onClick={() => void owner.refetch()}>
              Try again
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          <p className="text-[13px] text-ink-muted">Only a super admin can do these things. Nobody can be given them with access boxes.</p>
          <ul className="space-y-1.5">
            {owner.data.powers.map((p) => (
              <li key={p.id} className="flex items-start justify-between gap-3 text-[13px]">
                <span>
                  <span className="font-medium text-ink">{p.label}</span>
                  <span className="block text-ink-muted">{p.reason}</span>
                </span>
                <Chip raw fixed tone={p.enforced ? 'ok' : 'idle'}>
                  {p.enforced ? 'On' : 'Not built yet'}
                </Chip>
              </li>
            ))}
          </ul>

          <div>
            <div className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-ink-muted">Super admins</div>
            <ul className="text-[13px] text-ink">
              {owner.data.superAdmins.map((s) => (
                <li key={s.userId}>
                  {s.name} <span className="text-ink-muted">· {s.email}</span>
                  {s.userId === user?.id ? <span className="text-ink-muted"> · you</span> : null}
                </li>
              ))}
            </ul>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-[220px] flex-1 text-[13px]">
              <span className="mb-1 block text-ink-muted">Make a firm admin a super admin</span>
              <select className={SELECT} value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Firm admin to make super admin">
                <option value="">Pick a firm admin</option>
                {admins.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <Button size="sm" disabled={!picked || act.isPending} onClick={() => setConfirmPromote(true)}>
              <Crown className="h-3.5 w-3.5" aria-hidden />
              Make super admin
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={others.length === 0 || act.isPending}
              title={others.length === 0 ? 'Make another super admin first. The firm always keeps one.' : undefined}
              onClick={() => setConfirmStepDown(true)}
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden />
              Step down to admin
            </Button>
          </div>
        </div>
      )}
      <DangerConfirm
        open={confirmPromote}
        onOpenChange={setConfirmPromote}
        icon={Crown}
        title={picked ? `Make ${picked.name} a super admin?` : 'Make super admin?'}
        body="They get every power in the app, including these owner powers. You stay a super admin."
        word="OWNER"
        confirm="Make super admin"
        onConfirm={async () => {
          if (!picked) return;
          try {
            await act.mutateAsync({ action: 'promote', userId: picked.id });
            toastSuccess('Super admin added', picked.name);
            setPick('');
            setConfirmPromote(false);
          } catch (err) {
            toastError('Not changed', errorMessage(err));
          }
        }}
      />
      <DangerConfirm
        open={confirmStepDown}
        onOpenChange={setConfirmStepDown}
        icon={LogOut}
        title="Step down to firm admin?"
        body="You lose the owner powers. Another super admin must make you a super admin again."
        word="STEP DOWN"
        confirm="Step down"
        onConfirm={async () => {
          try {
            await act.mutateAsync({ action: 'step_down' });
            toastSuccess('You are now a firm admin');
            setConfirmStepDown(false);
            // The pages and menu depend on the role, so go home and reload the page data.
            router.replace('/');
            router.refresh();
          } catch (err) {
            toastError('Not changed', errorMessage(err));
          }
        }}
      />
    </DashSection>
  );
}
