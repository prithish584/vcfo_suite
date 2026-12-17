'use client';

import { DashSection } from '@/components/dash/DashSection';
import { EFilingGrid, GRID_SUB, type EFilingColumn } from '@/components/dash/EFilingGrid';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/spectrum-chip';
import { SkeletonRows } from '@/components/ui/empty-state';
import { plainDay } from '@/lib/date-format';
import { istSlotLabel } from '@/lib/growth/demo-slots';
import type { DemoRequest } from '@/lib/growth/demo-request';
import { cn } from '@/lib/utils';

/**
 * "Book a demo" requests from the public site (G-30), newest first. "Add as prospect" turns
 * one into a lead in the pipeline; a request already added shows that instead. "Demo time" shows
 * the booked slot in IST, with Change (or Set) and Cancel (17 Dec 2026).
 */
export function DemoRequestsCard({
  requests,
  loading,
  error,
  addingId,
  onAdd,
  onChangeSlot,
  onCancelSlot,
  slotBusyId,
}: {
  requests: DemoRequest[];
  loading: boolean;
  error: string | null;
  addingId: string | null;
  onAdd: (r: DemoRequest) => void;
  /** Opens the slot picker for a request. */
  onChangeSlot: (r: DemoRequest) => void;
  /** Clears a request's slot. */
  onCancelSlot: (r: DemoRequest) => void;
  /** The request whose slot is being saved. */
  slotBusyId: string | null;
}) {
  const open = requests.filter((r) => !r.prospectId).length;
  const columns: EFilingColumn<DemoRequest>[] = [
    {
      key: 'who',
      header: 'From',
      render: (r) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium text-ink">{r.company || r.name}</span>
          <span className={cn(GRID_SUB, 'truncate text-[12px] text-ink-muted')}>
            {r.company ? `${r.name} · ` : ''}
            <a className="text-brand-text hover:underline" href={`mailto:${r.email}`} onClick={(e) => e.stopPropagation()}>
              {r.email}
            </a>
          </span>
        </span>
      ),
    },
    {
      key: 'phone',
      header: 'Phone',
      width: '140px',
      render: (r) => <span className="tabular-nums text-[13px] text-ink-2">{r.phone || '–'}</span>,
    },
    {
      key: 'slot',
      header: 'Demo time (IST)',
      width: '210px',
      render: (r) => (
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className={cn('text-[13px]', r.slotStart ? 'font-medium text-ink' : 'text-ink-muted')}>{r.slotStart ? istSlotLabel(r.slotStart).replace(' IST', '') : 'Not picked'}</span>
          <span className="flex gap-3 text-[12px]">
            <button type="button" className="text-brand-text hover:underline disabled:opacity-50" disabled={slotBusyId === r.id} onClick={() => onChangeSlot(r)}>
              {r.slotStart ? 'Change' : 'Set time'}
            </button>
            {r.slotStart ? (
              <button type="button" className="text-danger hover:underline disabled:opacity-50" disabled={slotBusyId === r.id} onClick={() => onCancelSlot(r)}>
                Cancel
              </button>
            ) : null}
          </span>
        </span>
      ),
    },
    {
      key: 'message',
      header: 'Message',
      wrap: true,
      render: (r) => <span className="line-clamp-2 text-[13px] text-ink-2">{r.message || '–'}</span>,
    },
    { key: 'date', header: 'Received', width: '96px', render: (r) => plainDay(r.createdAt) },
    {
      key: 'act',
      header: '',
      width: '150px',
      align: 'right',
      render: (r) =>
        r.prospectId ? (
          <Chip raw tone="ok">Prospect added</Chip>
        ) : (
          <Button size="sm" variant="outline" disabled={addingId === r.id} onClick={() => onAdd(r)}>
            Add as prospect
          </Button>
        ),
    },
  ];
  return (
    <DashSection title="Demo requests" meta={loading ? undefined : `${open} new · ${requests.length} in all`} flush>
      {loading ? (
        <SkeletonRows rows={3} className="p-4" />
      ) : error ? (
        <p className="p-4 text-[13.5px] text-danger">{error}</p>
      ) : (
        <EFilingGrid caption="Demo requests" columns={columns} rows={requests} rowKey={(r) => r.id} empty="No demo request yet" minWidth={1020} pageSize={10} />
      )}
    </DashSection>
  );
}
