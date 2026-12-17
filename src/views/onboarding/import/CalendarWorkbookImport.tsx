'use client';

import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Chip, type ChipTone } from '@/components/ui/spectrum-chip';
import { apiFetch } from '@/lib/projects/engagements-db';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';
import type { ClientCalendarOutcome } from '@/lib/client-calendar/resolve';
import { showDay } from '@/views/onboarding/format';
import type { ClientCalendarApplied, ClientCalendarCheck } from '@/db/repositories/client-calendar-import';

/** Where the blank workbook is served from (public/templates). */
export const CLIENT_CALENDAR_TEMPLATE = '/templates/client-calendar-input.xlsx';

const OUTCOME: Record<ClientCalendarOutcome, { word: string; tone: ChipTone }> = {
  on_calendar: { word: 'On calendar', tone: 'ok' },
  date_differs: { word: 'Date differs', tone: 'warn' },
  not_on_calendar: { word: 'Missing', tone: 'prog' },
  no_branch: { word: 'No branch', tone: 'bad' },
  not_tracked: { word: 'Not tracked', tone: 'idle' },
  duplicate: { word: 'Duplicate', tone: 'idle' },
};

/** What needs a person first. */
const ORDER: ClientCalendarOutcome[] = ['no_branch', 'date_differs', 'not_on_calendar', 'on_calendar', 'duplicate', 'not_tracked'];

/** Rows shown at once. */
const PAGE = 120;

const MATCH_TONE: Record<ClientCalendarCheck['clientMatch'], ChipTone> = { cin: 'ok', pan: 'ok', name: 'warn', mismatch: 'bad', none: 'warn' };

function send(engagementId: string, file: File, apply: boolean) {
  const body = new FormData();
  body.set('file', file);
  if (apply) body.set('apply', '1');
  return apiFetch<ClientCalendarCheck | ClientCalendarApplied>(`/api/engagements/${encodeURIComponent(engagementId)}/calendar-workbook`, {
    method: 'POST',
    body,
    fallbackError: 'Could not read the calendar workbook.',
  });
}

/**
 * Import one client's calendar input workbook (the Calendar sheet of the template below). Reading
 * it compares each row with this project's calendar and changes nothing. Applying, by an admin or
 * manager, switches on the filings the calendar is missing (the calendar is then rebuilt) and sets
 * the owner the workbook names on periods that have none. Due dates are never moved here: a row
 * whose date differs is shown so the firm calendar or the filing can be checked.
 */
export function CalendarWorkbookImport({ engagementId, canPublish, refresh }: { engagementId: string; canPublish: boolean; refresh: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ClientCalendarCheck | ClientCalendarApplied | null>(null);
  const [shown, setShown] = useState(PAGE);

  const check = useMutation({ mutationFn: (f: File) => send(engagementId, f, false) });
  const apply = useMutation({ mutationFn: (f: File) => send(engagementId, f, true) });
  const busy = check.isPending || apply.isPending;

  const choose = (f: File | undefined) => {
    if (!f) return;
    if (!/\.xlsx$/i.test(f.name)) return toastError('Upload the calendar workbook as an .xlsx file.');
    setFile(f);
    setShown(PAGE);
    check.mutate(f, {
      onSuccess: (data) => setResult(data),
      onError: (err) => {
        setResult(null);
        toastError('Could not read the calendar workbook', errorMessage(err));
      },
    });
  };

  const applyNow = () => {
    if (!file) return;
    apply.mutate(file, {
      onSuccess: (data) => {
        setResult(data);
        const a = 'applied' in data ? data.applied : null;
        toastSuccess(
          'Calendar workbook applied',
          a ? `${a.switchedOn.length} filing(s) switched on, ${a.ownersSet} owner(s) set.` : undefined,
        );
        refresh();
      },
      onError: (err) => toastError('Could not apply the calendar workbook', errorMessage(err)),
    });
  };

  const rows = result ? [...result.rows].sort((a, b) => ORDER.indexOf(a.outcome) - ORDER.indexOf(b.outcome) || a.rowNumber - b.rowNumber) : [];
  const applied = result && 'applied' in result ? result.applied : null;
  const fileIssues = result ? [...result.errors, ...result.warnings.filter((w) => w.row === 0)] : [];
  const rowWarnings = result ? result.warnings.filter((w) => w.row !== 0) : [];

  return (
    <section className="space-y-3 rounded-md border border-line-soft p-3">
      <div className="space-y-1">
        <h3 className="text-[14px] font-semibold text-ink">Client calendar workbook</h3>
        <p className="text-[13px] text-ink-muted">
          Compare this client&apos;s calendar input workbook with the calendar. Reading it changes nothing. Applying switches on the filings the
          calendar is missing and sets owners where none is set; due dates are not moved.{' '}
          <a className="text-accent underline" href={CLIENT_CALENDAR_TEMPLATE} download>
            Download the template
          </a>
          .
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={input}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          onChange={(e) => {
            choose(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <Button variant="outline" onClick={() => input.current?.click()} disabled={busy}>
          {check.isPending ? 'Reading…' : 'Import calendar workbook'}
        </Button>
        {result && canPublish && result.canApply && !applied ? (
          <Button onClick={applyNow} disabled={busy}>
            {apply.isPending ? 'Applying…' : 'Apply to calendar'}
          </Button>
        ) : null}
      </div>

      {result ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <span className="font-medium text-ink">{result.client?.name ?? result.fileName}</span>
            <Chip tone={MATCH_TONE[result.clientMatch]} raw>
              {result.clientMatch === 'mismatch' ? 'Other client' : result.clientMatch === 'none' ? 'Not matched' : `Matched by ${result.clientMatch.toUpperCase()}`}
            </Chip>
            <span className="text-ink-muted">{result.clientNote}</span>
          </div>

          {fileIssues.map((w, i) => (
            <p key={i} role="alert" className="rounded-md bg-warning-soft px-3 py-2 text-[13px] font-medium text-ink">
              {w.row ? `Row ${w.row}: ` : ''}
              {w.message}
            </p>
          ))}

          {applied ? (
            <p className="rounded-md bg-positive-soft px-3 py-2 text-[13px] text-ink">
              Applied: {applied.switchedOn.length} filing(s) switched on, {applied.ownersSet} owner(s) set.
              {applied.keptManual.length ? ` ${applied.keptManual.length} kept as set by hand.` : ''}
              {applied.stillMissing.length ? ` Still missing after the rebuild: ${applied.stillMissing.join(', ')}.` : ''}
            </p>
          ) : null}

          {result.summary ? (
            <div className="flex flex-wrap gap-2 text-[12.5px]">
              {ORDER.filter((o) => result.summary?.counts[o]).map((o) => (
                <Chip key={o} tone={OUTCOME[o].tone} raw>
                  {`${OUTCOME[o].word} ${result.summary?.counts[o]}`}
                </Chip>
              ))}
              {result.summary.ownersToSet ? <Chip tone="prog" raw>{`Owners to set ${result.summary.ownersToSet}`}</Chip> : null}
            </div>
          ) : null}

          {result.summary?.missingObligations.length ? (
            <p className="text-[13px] text-ink">
              Filings to switch on: {result.summary.missingObligations.map((m) => `${m.name} (${m.rows})`).join(', ')}.
            </p>
          ) : null}

          {rowWarnings.length ? (
            <details className="text-[12.5px] text-ink-muted">
              <summary>{rowWarnings.length} row warning(s)</summary>
              <ul className="mt-1 list-disc pl-5">
                {rowWarnings.slice(0, 50).map((w, i) => (
                  <li key={i}>{`Row ${w.row}: ${w.message}`}</li>
                ))}
              </ul>
            </details>
          ) : null}

          {rows.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead className="text-ink-muted">
                  <tr>
                    <th className="py-1 pr-3 font-medium">Row</th>
                    <th className="py-1 pr-3 font-medium">Due</th>
                    <th className="py-1 pr-3 font-medium">Compliance</th>
                    <th className="py-1 pr-3 font-medium">Where</th>
                    <th className="py-1 pr-3 font-medium">Owner / Reviewer</th>
                    <th className="py-1 pr-3 font-medium">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {rows.slice(0, shown).map((r) => (
                    <tr key={`${r.rowNumber}`}>
                      <td className="py-1 pr-3 tabular-nums text-ink-muted">{r.rowNumber}</td>
                      <td className="py-1 pr-3 tabular-nums">
                        {showDay(r.dueOn)}
                        {r.calendarDue ? <span className="block text-ink-muted">App: {showDay(r.calendarDue)}</span> : null}
                      </td>
                      <td className="py-1 pr-3">
                        {r.title}
                        {r.obligationName && r.obligationName !== r.title ? <span className="block text-ink-muted">{r.obligationName}</span> : null}
                      </td>
                      <td className="py-1 pr-3">{r.place}</td>
                      <td className="py-1 pr-3">
                        {r.owner?.name ?? r.ownerRole ?? '—'}
                        {r.setsOwner ? <span className="text-accent"> (set)</span> : null}
                        <span className="block text-ink-muted">{r.reviewer?.name ?? r.reviewerRole ?? ''}</span>
                      </td>
                      <td className="py-1 pr-3">
                        <Chip tone={OUTCOME[r.outcome].tone} raw>
                          {OUTCOME[r.outcome].word}
                        </Chip>
                        {r.message ? <span className="block text-ink-muted">{r.message}</span> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.length > shown ? (
                <Button variant="link" onClick={() => setShown((n) => n + PAGE)}>
                  Show more ({rows.length - shown} left)
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
