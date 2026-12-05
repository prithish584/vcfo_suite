'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { CalendarCheck, Columns3, FileSpreadsheet, Upload } from 'lucide-react';
import { UploadTile } from '@/components/ui/upload-tile';
import type { UploadSlot } from '@/lib/labour-registers/parse';
import { cn } from '@/lib/utils';
import { maxUploadSizeLabel } from '@/lib/upload-limits';
import { lr } from './theme';
import { LrCard, LrCardHead, LrChip } from './primitives';

/**
 * The inputs a batch takes, each a drop box (the shared `UploadTile`, owner taste pass) in a grid.
 * It is deliberately plainer than the client-portal dialog: a register input is one file per slot,
 * replaced rather than accumulated, so there is no queue, no tray and no partial-batch case.
 *
 * What it shows after an upload is the thing that matters: which sheet the reader chose, which
 * row it took the headings from, and how many rows it found. A payroll workbook routinely has
 * thirteen sheets and a title row above the headings, so "it uploaded" is not the useful
 * signal — "it read the right sheet" is.
 */

export type SlotKey = UploadSlot;

export interface SlotState {
  fileName: string;
  rowCount: number;
  sheetName?: string;
  headerRow?: number;
  /** How many day columns the reader found, where it found a grid. */
  gridDays?: number;
}

export interface SlotSpec {
  key: SlotKey;
  label: string;
  /** What it is for, in a few words. */
  hint: string;
  /** True when a form in this period cannot be produced without it. */
  required?: boolean;
}

const REGISTER_SLOTS: SlotSpec[] = [
  {
    key: 'paysheet',
    label: 'Paysheet',
    hint: 'Earnings, deductions, days',
    required: true,
  },
  {
    key: 'attendance',
    label: 'Attendance',
    hint: 'Daily sheet for muster rolls',
  },
  {
    key: 'overtime',
    label: 'Overtime',
    hint: 'Only if overtime was worked',
  },
  {
    key: 'employees',
    label: 'Employee details',
    hint: 'Addresses, guardians, shifts',
  },
  {
    key: 'leave',
    label: 'Leave',
    hint: 'Days availed and balance',
  },
];

function describe(state: SlotState): string {
  const parts = [`${state.rowCount} rows`];
  if (state.sheetName) parts.push(`sheet "${state.sheetName}"`);
  if (state.headerRow && state.headerRow > 1) parts.push(`headings on row ${state.headerRow}`);
  if (state.gridDays) parts.push(`${state.gridDays} day columns`);
  return parts.join(' · ');
}

function Slot({
  spec,
  state,
  busy,
  error,
  disabled,
  mapHref,
  note,
  onPick,
}: {
  spec: SlotSpec;
  state?: SlotState;
  busy: boolean;
  error?: string;
  disabled: boolean;
  /** A warning about this input, shown under its box (the missing attendance sheet). */
  note?: ReactNode;
  /** Where the column reconciliation for this slot lives, once something is uploaded. */
  mapHref?: string;
  onPick: (file: File) => void;
}) {
  return (
    <li className="min-w-0">
      <UploadTile
        label={spec.label}
        required={spec.required}
        icon={FileSpreadsheet}
        hint={spec.hint}
        fileName={state?.fileName}
        detail={state ? describe(state) : undefined}
        busy={busy}
        disabled={disabled}
        error={error}
        accept=".xlsx,.xlsm,.csv"
        onPick={onPick}
        footer={
          <>
            {state && mapHref ? (
              <Link href={mapHref} className={cn(lr.quiet, 'h-8 self-center text-[12.5px]')}>
                <Columns3 className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                Columns
              </Link>
            ) : null}
            {note ? (
              <div className="flex items-start gap-2 rounded-[var(--lr-radius-control)] bg-[var(--lr-warn-soft)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--lr-warn)]" role="status">
                <CalendarCheck className="mt-0.5 size-3.5 flex-none" strokeWidth={1.8} aria-hidden="true" />
                <span className="min-w-0">{note}</span>
              </div>
            ) : null}
          </>
        }
      />
    </li>
  );
}

export function UploadCard({
  uploads,
  busySlot,
  errors,
  locked = false,
  mapHref,
  notes,
  onPick,
  className,
}: {
  uploads: Partial<Record<SlotKey, SlotState>>;
  /** Warnings shown on the input they are about, so the fix sits next to its Choose file. */
  notes?: Partial<Record<SlotKey, ReactNode>>;
  /** The slot currently uploading, if any. */
  busySlot?: SlotKey | null;
  errors?: Partial<Record<SlotKey, string>>;
  /** True once the period is closed: inputs stop accepting changes. */
  locked?: boolean;
  /** Where each slot's column reconciliation lives. */
  mapHref?: (slot: SlotKey) => string;
  onPick: (slot: SlotKey, file: File) => void;
  className?: string;
}) {
  const done = REGISTER_SLOTS.filter((s) => uploads[s.key]).length;

  return (
    <LrCard className={className}>
      <LrCardHead
        icon={Upload}
        tone="blue"
        label="Inputs"
        right={
          <LrChip tone={done === 0 ? 'bad' : 'neutral'}>
            {done} of {REGISTER_SLOTS.length}
          </LrChip>
        }
      />
      <ul className="m-0 grid list-none grid-cols-1 gap-3 p-4 sm:grid-cols-2 xl:grid-cols-5">
        {REGISTER_SLOTS.map((spec) => (
          <Slot
            key={spec.key}
            spec={spec}
            state={uploads[spec.key]}
            busy={busySlot === spec.key}
            error={errors?.[spec.key]}
            disabled={locked}
            mapHref={mapHref?.(spec.key)}
            note={notes?.[spec.key]}
            onPick={(file) => onPick(spec.key, file)}
          />
        ))}
      </ul>
      <p className={cn(lr.small, 'border-t border-[var(--lr-raised)] px-4 py-2.5')}>
        {locked
          ? 'The period is closed. Reopen the inputs to change them.'
          : `.xlsx, .xlsm or .csv · max ${maxUploadSizeLabel()}`}
      </p>
    </LrCard>
  );
}
