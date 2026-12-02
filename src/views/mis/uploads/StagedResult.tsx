'use client';

import { FileText } from 'lucide-react';
import { DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import type { StagedUploadDto } from '@/lib/mis/wire';
import { exact, monthLabel, rupees } from '../format';
import { draftHoursWarning } from '../salaries/flags';

/** What an upload is, in words: the card's title. */
const KIND_TITLE: Record<StagedUploadDto['upload']['kind'], string> = { tb: 'Trial balance', sales: 'Client sales', timesheet: 'Salaries and hours' };

/**
 * What the app found in one upload just read (docs/specs/mis/WIREFRAMES.md, section 2): the counts
 * and totals, anything new, and Discard or Apply. The card is titled with what the upload is, so
 * several from one import can be told apart; the head tile stays the file tile for all of them.
 * A file for another month says so and offers to open that month.
 */
export function StagedResult({
  staged,
  month,
  busy,
  onApply,
  onDiscard,
  onOpenMonth,
}: {
  staged: StagedUploadDto;
  month: string;
  busy: boolean;
  onApply: (id: string) => void;
  onDiscard: (id: string) => void;
  onOpenMonth: (month: string) => void;
}) {
  const u = staged.upload;
  const other = staged.month !== month;
  const lines: string[] = [];
  if (u.kind === 'tb') {
    lines.push(`${u.stats.rows} ledgers · ${u.stats.periodText ?? 'no period line'}`);
    lines.push(Math.abs((u.stats.debit ?? 0) - (u.stats.credit ?? 0)) < 1 ? 'Debit equals credit' : `Debit ${rupees(u.stats.debit)} vs credit ${rupees(u.stats.credit)}`);
    if (staged.unmappedLedgers?.length) lines.push(`${staged.unmappedLedgers.length} new ledgers to map after Apply`);
  } else if (u.kind === 'sales') {
    const parties = u.stats.parties ?? [];
    lines.push(
      `${u.stats.partyCosts ? `Zoho Books P&L by cost centre · ${parties.length} clients · ${u.stats.rows} files` : `${u.fileName.startsWith('Zoho Books invoices') ? `Zoho Books invoices (synced) · ${parties.length} clients · ${u.stats.rows} invoices` : `${u.stats.revenueSource === 'zoho' ? 'Zoho Books sales export' : 'Tally sales register'} · ${parties.length} clients · ${u.stats.rows} rows`}`}${u.stats.periodText ? ` · ${u.stats.periodText}` : ''}`,
    );
    lines.push(`${exact(u.stats.total)} revenue before GST`);
    if (parties.length)
      lines.push(
        `Largest: ${parties
          .slice(0, 3)
          .map((p) => `${p.name} ${exact(p.revenue)}`)
          .join(' · ')}`,
      );
    for (const w of u.stats.warnings ?? []) lines.push(w);
  } else {
    lines.push(`${u.stats.rows} employees · ${u.stats.columns ?? 0} client columns · ${u.stats.files?.length ? u.stats.files.join(' + ') : `sheet ${u.sheetName ?? ''}`}`);
    lines.push(`${rupees(u.stats.gross)} gross · ${u.stats.hours ?? 0} hours`);
    if (staged.newEmployees?.length) lines.push(`${staged.newEmployees.length} new: ${staged.newEmployees.map((e) => e.rawName).join(', ')}`);
    if (staged.ambiguous?.length) lines.push(`${staged.ambiguous.length} names fit two people: ${staged.ambiguous.map((e) => e.rawName).join(', ')}`);
    if (staged.newColumns?.length) lines.push(`${staged.newColumns.length} new client columns: ${staged.newColumns.join(', ')}`);
  }
  const draftWarning = u.kind === 'timesheet' ? draftHoursWarning(u.stats) : null;
  return (
    <DashSection
      title={KIND_TITLE[u.kind]}
      headIcon={{ icon: FileText, tone: 'amber' }}
      meta={u.fileName}
      right={
        <>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => onDiscard(u.id)}>
            Discard
          </Button>
          <Button size="sm" disabled={busy} onClick={() => onApply(u.id)}>
            Apply to {monthLabel(staged.month)}
          </Button>
        </>
      }
    >
      <ul className="flex flex-col gap-0.5 text-[13px] text-ink">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {draftWarning ? (
        <p role="status" className="mt-2 text-[13px] text-warning">
          {draftWarning}
        </p>
      ) : null}
      {other ? (
        <p className="mt-2 text-[13px] text-warning">
          This file is for {monthLabel(staged.month)}.{' '}
          <button type="button" className="font-medium text-brand-text underline" onClick={() => onOpenMonth(staged.month)}>
            Open {monthLabel(staged.month)}
          </button>
        </p>
      ) : null}
    </DashSection>
  );
}
