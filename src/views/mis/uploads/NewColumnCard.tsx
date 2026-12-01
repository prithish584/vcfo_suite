'use client';

import { useState } from 'react';
import { DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import { useMisActions } from '@/hooks/use-mis';
import type { TimesheetColumnKind } from '@/lib/mis/model';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { INPUT } from '../ui';

/**
 * Client columns of the timesheet not set up yet. Each is a customer (two sites of one client can
 * share a customer name), internal time, or pre-sales. Set once; later uploads reuse it.
 */
export function NewColumnCard({ bookId, month, columns }: { bookId: string; month: string; columns: string[] }) {
  const actions = useMisActions(bookId, month);
  const [kind, setKind] = useState<Record<string, TimesheetColumnKind>>({});
  const [customer, setCustomer] = useState<Record<string, string>>({});
  const saveAll = async () => {
    try {
      for (const name of columns) {
        await actions.mapColumn.mutateAsync({ name, kind: kind[name] ?? 'customer', customerName: customer[name]?.trim() || null });
      }
      toastSuccess(`${columns.length} columns set up`);
    } catch (e) {
      toastError('Could not save the columns', e instanceof Error ? e.message : undefined);
    }
  };
  return (
    <DashSection title="New client columns" meta={`${columns.length} not set up`}>
      <ul className="flex flex-col gap-2">
        {columns.map((c) => (
          <li key={c} className="grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_10rem_minmax(0,1fr)]">
            <span className="truncate text-[13.5px] text-ink">{c}</span>
            <select aria-label={`What ${c} is`} className={INPUT} value={kind[c] ?? 'customer'} onChange={(e) => setKind({ ...kind, [c]: e.target.value as TimesheetColumnKind })}>
              <option value="customer">Customer</option>
              <option value="internal">Internal</option>
              <option value="presales">Pre-sales</option>
            </select>
            {(kind[c] ?? 'customer') === 'customer' ? (
              <input aria-label={`Customer name for ${c}`} className={INPUT} placeholder="Customer name (if it differs)" value={customer[c] ?? ''} onChange={(e) => setCustomer({ ...customer, [c]: e.target.value })} />
            ) : (
              <span className="text-[12.5px] text-ink-muted">Counted as overhead, not customer cost</span>
            )}
          </li>
        ))}
      </ul>
      <Button className="mt-3" disabled={actions.mapColumn.isPending} onClick={saveAll}>
        Save columns
      </Button>
    </DashSection>
  );
}
