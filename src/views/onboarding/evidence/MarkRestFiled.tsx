'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { InlineConfirm } from '@/components/ui/inline-confirm';
import { Input } from '@/components/ui/input';
import type { MarkRestResult } from '@/db/repositories/compliance-evidence';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';
import { showDay } from '@/views/onboarding/format';
import { useEvidence } from './use-evidence';

/** "2026-04" plus `n` months. */
function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/** Rows of the list shown before the person confirms. */
const SHOWN = 12;

/**
 * Owner answer 6, for a manager or admin: the open filings of a month range that have no tracker
 * date and no proof are marked filed on their due date, with a note that says no proof was found.
 * With the box ticked, filings whose proof showed no filed date are marked too, with their own note.
 * The person lists them first; a filing not due yet stays open, and a filed one is never touched.
 */
export function MarkRestFiled({ engagementId, trackFrom }: { engagementId: string; trackFrom: string }) {
  const first = trackFrom.slice(0, 7);
  const [from, setFrom] = useState(first);
  const [to, setTo] = useState(addMonths(first, 1));
  const [list, setList] = useState<MarkRestResult | null>(null);
  const [asking, setAsking] = useState(false);
  const [withProof, setWithProof] = useState(false);
  const { markRest } = useEvidence(engagementId, null);

  const valid = /^\d{4}-\d{2}$/.test(from) && /^\d{4}-\d{2}$/.test(to) && from <= to;
  const look = () =>
    markRest.mutate(
      { from, to, dryRun: true, includeWithProof: withProof },
      { onSuccess: (data) => setList(data), onError: (err) => toastError('Could not list the filings', errorMessage(err)) },
    );
  const mark = () =>
    markRest.mutate(
      { from, to, includeWithProof: withProof },
      {
        onSuccess: (data) => {
          setAsking(false);
          setList(null);
          toastSuccess('Marked filed', `${data.marked} filing${data.marked === 1 ? '' : 's'} marked filed on the due date.`);
        },
        onError: (err) => toastError('Could not mark the filings', errorMessage(err)),
      },
    );

  return (
    <div className="space-y-2 rounded-md border border-line-soft p-3">
      <p className="text-[13px] text-ink">Mark the rest filed on their due date</p>
      <p className="text-[12.5px] text-ink-muted">
        For open filings with no tracker date and no proof. Monthly filings count by their month; other filings by the month they are due. Each gets the note
        &ldquo;Assumed filed on the due date at onboarding; no proof found.&rdquo;
      </p>
      <label htmlFor="evidence-mark-rest-with-proof" className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
        <input
          id="evidence-mark-rest-with-proof"
          type="checkbox"
          checked={withProof}
          onChange={(e) => {
            setWithProof(e.target.checked);
            setList(null);
          }}
        />
        Also filings with a proof that shows no filed date (they get their own note)
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="evidence-mark-rest-from" className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
          From
          <Input
            id="evidence-mark-rest-from"
            type="month"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setList(null);
            }}
            className="h-control-sm w-40"
          />
        </label>
        <label htmlFor="evidence-mark-rest-to" className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
          To
          <Input
            id="evidence-mark-rest-to"
            type="month"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setList(null);
            }}
            className="h-control-sm w-40"
          />
        </label>
        <Button size="sm" variant="outline" onClick={look} disabled={!valid || markRest.isPending}>
          {markRest.isPending && !asking ? 'Listing…' : 'List them'}
        </Button>
      </div>

      {list ? (
        <div className="space-y-2">
          <p className="text-[12.5px] text-ink">
            {list.items.length} open filing{list.items.length === 1 ? '' : 's'} with no filed date
            {list.notDueYet ? `; ${list.notDueYet} more are not due yet and stay open` : ''}.
          </p>
          {list.items.length ? (
            <ul className="space-y-0.5 text-[12.5px] text-ink-muted">
              {list.items.slice(0, SHOWN).map((item) => (
                <li key={item.instanceId}>
                  {item.name}
                  {item.periodLabel ? ` · ${item.periodLabel}` : ''} · due {showDay(item.dueDate)}
                  {item.withProof ? ' · proof attached' : ''}
                </li>
              ))}
              {list.items.length > SHOWN ? <li>and {list.items.length - SHOWN} more</li> : null}
            </ul>
          ) : null}
          {list.items.length ? (
            asking ? (
              <InlineConfirm
                className="rounded-md border border-line-soft"
                question={`Mark ${list.items.length} filing${list.items.length === 1 ? '' : 's'} filed on their due date?`}
                confirm="Mark filed"
                onConfirm={mark}
                onCancel={() => setAsking(false)}
                busy={markRest.isPending}
              />
            ) : (
              <Button size="sm" onClick={() => setAsking(true)}>
                Mark {list.items.length} filed on the due date
              </Button>
            )
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
