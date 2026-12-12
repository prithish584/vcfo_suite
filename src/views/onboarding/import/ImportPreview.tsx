'use client';

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { InlineConfirm } from '@/components/ui/inline-confirm';
import { FilterSelect } from '@/components/ui/native-select';
import { Chip, type ChipTone } from '@/components/ui/spectrum-chip';
import { obligationById } from '@/lib/compliance/obligations-seed';
import { OUTCOME_LABEL } from '@/lib/onboarding/import/constants';
import type { ImportRowOutcome } from '@/lib/onboarding/tracker/types';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';
import { showDay } from '@/views/onboarding/format';
import type { TrackerImportRowView, TrackerImportView } from '@/db/repositories/compliance-imports';
import { AliasMapper } from './AliasMapper';
import { SuggestProfile } from './SuggestProfile';
import { useTrackerImport } from './use-tracker-import';

const OUTCOME_TONE: Record<ImportRowOutcome, ChipTone> = {
  matched: 'prog',
  filed: 'ok',
  already_filed: 'ok',
  conflict: 'bad',
  unmapped: 'warn',
  ignored: 'idle',
  before_start: 'idle',
  history: 'ok',
  invalid_date: 'warn',
  duplicate: 'idle',
  error: 'bad',
};

/** The order outcomes are listed in: what needs a person first. */
const OUTCOME_ORDER: ImportRowOutcome[] = ['conflict', 'error', 'invalid_date', 'unmapped', 'matched', 'filed', 'already_filed', 'duplicate', 'ignored', 'history', 'before_start'];

const STATUS_WORD: Record<TrackerImportView['status'], string> = {
  preview: 'Preview',
  publishing: 'Publishing',
  published: 'Published',
  failed: 'Stopped',
};
const STATUS_TONE: Record<TrackerImportView['status'], ChipTone> = { preview: 'prog', publishing: 'prog', published: 'ok', failed: 'bad' };

/** Rows shown at once; the rest come with "Show more". */
const PAGE = 150;

/** What a row is mapped to, in words: the filing's name, an activity, or nothing. */
function targetOf(r: TrackerImportRowView): string {
  if (r.obligationId) return obligationById(r.obligationId)?.particular ?? r.obligationId;
  if (r.activityKey) return `Activity ${r.activityKey}`;
  return '—';
}

/** A matched row with a filed date: what a publish marks filed. */
const toFile = (r: TrackerImportRowView) => r.outcome === 'matched' && Boolean(r.publishFiledOn) && Boolean(r.obligationId);

function PublishBar({ view, canPublish, engagementId }: { view: TrackerImportView; canPublish: boolean; engagementId: string }) {
  const { publish } = useTrackerImport(engagementId, view.id);
  const [asking, setAsking] = useState(false);
  const pending = view.rows.filter(toFile).length;
  const progress = view.summary?.publish;

  const start = (mode: 'publish' | 'resume') =>
    publish.mutate(
      { id: view.id, mode },
      {
        onSuccess: () => {
          setAsking(false);
          toastSuccess(mode === 'publish' ? 'Publishing' : 'Resumed', 'The calendar is built first, then each filing is marked filed. This page follows it.');
        },
        onError: (err) => toastError(mode === 'publish' ? 'Could not publish' : 'Could not resume', errorMessage(err)),
      },
    );

  if (view.status === 'publishing') {
    const done = progress?.processed ?? 0;
    const total = Math.max(progress?.total ?? 0, done);
    return (
      <div className="space-y-1.5">
        <p className="text-[13px] text-ink">
          {progress?.calendarBuilt ? `Publishing: ${done} of ${total} rows done.` : 'Building the calendar before publishing…'}
        </p>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-ink/[.06]" role="progressbar" aria-valuemin={0} aria-valuemax={total || 1} aria-valuenow={done}>
          <div className="h-full bg-brand transition-[width]" style={{ width: `${total ? Math.round((done / total) * 100) : 5}%` }} />
        </div>
        {view.canResume ? (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-[12.5px] text-ink-muted">The publish has not moved for ten minutes.</span>
            <Button size="sm" variant="outline" onClick={() => start('resume')} disabled={publish.isPending}>
              Resume
            </Button>
          </div>
        ) : null}
      </div>
    );
  }
  if (view.status === 'failed') {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-[13px] text-danger">The publish stopped{view.error ? `: ${view.error}` : '.'}</p>
        {view.canResume ? (
          <Button size="sm" onClick={() => start('resume')} disabled={publish.isPending}>
            {publish.isPending ? 'Resuming…' : 'Resume'}
          </Button>
        ) : null}
      </div>
    );
  }
  if (view.status === 'published') {
    const c = view.totals ?? { rows: 0, withFiledDate: 0 };
    return (
      <p className="text-[13px] text-ink">
        Published {showDay(view.publishedAt?.slice(0, 10) ?? null)}
        {view.publishedByName ? ` by ${view.publishedByName}` : ''}: {c.filed ?? 0} marked filed, {c.already_filed ?? 0} already filed, {c.conflict ?? 0} conflicts.
      </p>
    );
  }
  if (!canPublish) {
    return <p className="text-[13px] text-ink-muted">A manager or admin publishes the preview. {pending} filings would be marked filed.</p>;
  }
  return asking ? (
    <InlineConfirm
      className="rounded-md border border-line-soft"
      question={`Mark ${pending} filing${pending === 1 ? '' : 's'} filed on the tracker's dates? Filings already filed are never changed.`}
      confirm="Publish"
      onConfirm={() => start('publish')}
      onCancel={() => setAsking(false)}
      busy={publish.isPending}
    />
  ) : (
    <div className="flex flex-wrap items-center gap-3">
      <Button onClick={() => setAsking(true)}>Publish</Button>
      <span className="text-[12.5px] text-ink-muted">
        {pending} filing{pending === 1 ? '' : 's'} with a filed date. Rows without one stay open.
      </span>
    </div>
  );
}

/**
 * One import: what the tracker holds and what a publish does with each row. Rows that need a
 * person (conflicts, bad dates, rows no mapping covers) are listed first; the filter narrows the
 * table to one outcome.
 */
export function ImportPreview({ view, canPublish, canMap }: { view: TrackerImportView; canPublish: boolean; canMap: boolean }) {
  const { refresh } = useTrackerImport(view.engagementId, view.id);
  const [filter, setFilter] = useState<string>('attention');
  const [shown, setShown] = useState(PAGE);

  const counts = useMemo(() => {
    const out = new Map<ImportRowOutcome, number>();
    for (const r of view.rows) out.set(r.outcome, (out.get(r.outcome) ?? 0) + 1);
    return out;
  }, [view.rows]);
  const attention = (r: TrackerImportRowView) => ['conflict', 'error', 'invalid_date', 'unmapped'].includes(r.outcome);
  const rows = useMemo(() => {
    if (filter === 'all') return view.rows;
    if (filter === 'attention') return view.rows.filter(attention);
    if (filter === 'to_file') return view.rows.filter(toFile);
    return view.rows.filter((r) => r.outcome === filter);
  }, [filter, view.rows]);

  const filterOptions = [
    { value: 'attention', label: `Needs a look (${view.rows.filter(attention).length})` },
    { value: 'to_file', label: `To mark filed (${view.rows.filter(toFile).length})` },
    { value: 'all', label: `All rows (${view.rows.length})` },
    ...OUTCOME_ORDER.filter((o) => counts.get(o)).map((o) => ({ value: o, label: `${OUTCOME_LABEL[o]} (${counts.get(o)})` })),
  ];
  const warnings = view.summary?.warnings ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Chip tone={STATUS_TONE[view.status]} raw>
          {STATUS_WORD[view.status]}
        </Chip>
        <span className="text-[13px] font-medium text-ink">{view.fileName}</span>
        <span className="text-[12px] text-ink-muted">
          {view.source === 'sharepoint' ? 'from SharePoint' : 'uploaded'}
          {view.createdByName ? ` by ${view.createdByName}` : ''}, {showDay(view.createdAt.slice(0, 10))}
          {view.trackFrom ? ` · tracking from ${showDay(view.trackFrom)}` : ''}
        </span>
        {view.status === 'preview' ? (
          <Button
            size="sm"
            variant="quiet"
            onClick={() => refresh.mutate(view.id, { onError: (err) => toastError('Could not check the import again', errorMessage(err)) })}
            disabled={refresh.isPending}
          >
            {refresh.isPending ? 'Checking…' : 'Check again'}
          </Button>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {OUTCOME_ORDER.filter((o) => counts.get(o)).map((o) => (
          <Chip key={o} tone={OUTCOME_TONE[o]} raw className="min-w-0">
            {`${OUTCOME_LABEL[o]} ${counts.get(o)}`}
          </Chip>
        ))}
      </div>

      {view.summary?.sheets?.length ? (
        <p className="text-[12.5px] text-ink-muted">
          Sheets:{' '}
          {view.summary.sheets
            .filter((s) => s.status !== 'hidden')
            .map((s) => `${s.sheet.trim()} (${s.status === 'read' ? `${s.rows} rows, ${s.withFiledDate} to file` : s.status.replace('_', ' ')})`)
            .join(' · ')}
        </p>
      ) : null}

      <AliasMapper view={view} canMap={canMap} />
      {canPublish && view.status === 'preview' ? <SuggestProfile view={view} engagementId={view.engagementId} /> : null}
      <PublishBar view={view} canPublish={canPublish} engagementId={view.engagementId} />

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-[13px] font-medium text-ink">Rows</h4>
          <FilterSelect
            aria-label="Show rows"
            options={filterOptions}
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setShown(PAGE);
            }}
          />
        </div>
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-[12px] text-ink-muted">
                  <th className="pb-2 pr-3 font-medium">Sheet · row</th>
                  <th className="pb-2 pr-3 font-medium">Act · form</th>
                  <th className="pb-2 pr-3 font-medium">Filing</th>
                  <th className="pb-2 pr-3 font-medium">Filed</th>
                  <th className="pb-2 pr-3 font-medium">Outcome</th>
                  <th className="pb-2 font-medium">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {rows.slice(0, shown).map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="whitespace-nowrap py-2 pr-3 text-ink-muted">
                      {r.sheet.trim()} · {r.rowNumber}
                    </td>
                    <td className="py-2 pr-3 text-ink">
                      {r.act || '—'}
                      {r.form ? <span className="text-ink-muted"> · {r.form}</span> : null}
                    </td>
                    <td className="py-2 pr-3 text-ink">{targetOf(r)}</td>
                    <td className="whitespace-nowrap py-2 pr-3 text-ink">
                      {r.publishFiledOn ? showDay(r.publishFiledOn) : r.filedRaw ? <span className="text-ink-muted">{r.filedRaw}</span> : '—'}
                    </td>
                    <td className="py-2 pr-3">
                      <Chip tone={OUTCOME_TONE[r.outcome]} raw fixed>
                        {OUTCOME_LABEL[r.outcome] ?? r.outcome}
                      </Chip>
                    </td>
                    <td className="py-2 text-[12.5px] text-ink-muted">{r.message ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > shown ? (
              <Button size="sm" variant="quiet" onClick={() => setShown((n) => n + PAGE)}>
                Show {Math.min(PAGE, rows.length - shown)} more of {rows.length - shown}
              </Button>
            ) : null}
          </div>
        ) : (
          <p className="text-[13px] text-ink-muted">{filter === 'attention' ? 'No row needs a look.' : 'No rows.'}</p>
        )}
      </div>

      {warnings.length ? (
        <details className="text-[12.5px] text-ink-muted">
          <summary className="cursor-pointer">
            {warnings.length} note{warnings.length === 1 ? '' : 's'} from reading the file
          </summary>
          <ul className="mt-1.5 space-y-1">
            {warnings.map((w, i) => (
              <li key={i}>
                {w.sheet ? `${w.sheet.trim()}${w.row ? ` row ${w.row}` : ''}: ` : ''}
                {w.message}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
