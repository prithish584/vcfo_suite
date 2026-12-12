'use client';

import { Check, Loader2, ShieldAlert, X } from 'lucide-react';
import { DashSection } from '@/components/dash/DashSection';
import { EFilingGrid, type EFilingColumn } from '@/components/dash/EFilingGrid';
import { Button } from '@/components/ui/button';
import { useApp } from '@/context/AppContext';
import { useAccessChanges, useDecideAccessChange, type AccessChangeDto } from '@/hooks/use-access-admin';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';

/**
 * Roles plus (owner Q4): access changes a firm admin asked for, waiting for the super admin. The
 * super admin approves or rejects here; firm admins see what still waits. Hidden when none wait.
 */

function changeText(c: AccessChangeDto): string {
  const parts: string[] = [c.cloneFromName ? `Copy of ${c.cloneFromName}` : c.roleName];
  if (c.gained.length) parts.push(`+${c.gained.length}`);
  if (c.lost.length) parts.push(`−${c.lost.length}`);
  const clientsChanged = JSON.stringify(c.clientIds) !== JSON.stringify(c.clientsBefore);
  if (clientsChanged) parts.push(c.clientIds ? `${c.clientIds.length} clients` : 'all clients');
  return parts.join(' · ');
}

export function PendingAccessChanges() {
  const { user } = useApp();
  const changes = useAccessChanges();
  const decide = useDecideAccessChange();
  const isSuper = user?.role === 'super_admin';
  const rows = changes.data ?? [];
  if (rows.length === 0) return null;

  const act = async (c: AccessChangeDto, decision: 'approve' | 'reject') => {
    try {
      await decide.mutateAsync({ id: c.id, decision });
      toastSuccess(decision === 'approve' ? 'Approved' : 'Rejected', c.targetName);
    } catch (err) {
      toastError('Not saved', errorMessage(err));
    }
  };

  const columns: EFilingColumn<AccessChangeDto>[] = [
    { key: 'person', header: 'Person', render: (c) => <span className="font-medium text-ink">{c.targetName}</span> },
    { key: 'change', header: 'Change', render: (c) => <span className="text-ink-2">{changeText(c)}</span> },
    { key: 'by', header: 'Asked by', width: '160px', render: (c) => <span className="text-ink-2">{c.requestedByName}</span> },
    {
      key: 'actions',
      header: '',
      width: '170px',
      align: 'right',
      render: (c) =>
        isSuper && c.requestedBy !== user?.id ? (
          <span className="flex justify-end gap-1">
            <Button size="sm" variant="success" className="gap-1" disabled={decide.isPending} onClick={() => void act(c, 'approve')}>
              {decide.isPending && decide.variables?.id === c.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              Approve
            </Button>
            <Button size="sm" variant="quiet" aria-label={`Reject change for ${c.targetName}`} disabled={decide.isPending} onClick={() => void act(c, 'reject')}>
              <X className="h-3.5 w-3.5" />
            </Button>
          </span>
        ) : (
          <span className="text-[12.5px] text-ink-muted">Waiting</span>
        ),
    },
  ];

  return (
    <DashSection title="Waiting for approval" headIcon={{ icon: ShieldAlert, tone: 'amber' }} meta={String(rows.length)} flush>
      <EFilingGrid caption="Access changes waiting for approval" columns={columns} rows={rows} rowKey={(c) => c.id} minWidth={560} empty="Nothing waiting" />
    </DashSection>
  );
}
