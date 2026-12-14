'use client';

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { InlineConfirm } from '@/components/ui/inline-confirm';
import { FilterSelect } from '@/components/ui/native-select';
import { Chip } from '@/components/ui/spectrum-chip';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';
import type { EvidenceFileView, EvidenceRunView } from '@/db/repositories/compliance-evidence';
import type { EvidenceOutcome } from '@/lib/onboarding/evidence/types';
import { showDay } from '@/views/onboarding/format';
import {
  EVIDENCE_OUTCOME_LABEL,
  EVIDENCE_OUTCOME_ORDER,
  EVIDENCE_OUTCOME_TONE,
  factsLine,
  fileSize,
  folderOf,
  runStatusWord,
} from './labels';
import { ReconnectNote } from './ReconnectNote';
import { useEvidence } from './use-evidence';

/** Files shown at once; the rest come with "Show more". */
const PAGE = 150;

const needsLook = (f: EvidenceFileView) => ['conflict', 'error', 'held', 'unmapped', 'too_large'].includes(f.outcome);
const toAttach = (f: EvidenceFileView) => f.outcome === 'proposed' && !f.excluded;

/** Progress of a crawl or an apply that is running, with Resume when it has gone quiet. */
function Progress({ run, engagementId, reconnectHref }: { run: EvidenceRunView; engagementId: string; reconnectHref: string }) {
  // The server resumes the part that stopped: the crawl, or (for a manager or admin) the apply.
  const { crawl } = useEvidence(engagementId, run.id);
  const resume = () =>
    crawl.mutate(run.id, {
      onSuccess: () => toastSuccess('Resumed', 'The run carries on where it stopped. This page follows it.'),
      onError: (err) => toastError('Could not resume', errorMessage(err)),
    });

  if (run.status === 'failed') {
    return (
      <div className="space-y-2">
        {run.reconnect ? (
          <ReconnectNote href={reconnectHref}>Reconnect Microsoft 365, then resume. The run reads SharePoint as the person who started it.</ReconnectNote>
        ) : (
          <p className="text-[13px] text-danger">The run stopped{run.error ? `: ${run.error}` : '.'}</p>
        )}
        {run.canResume ? (
          <Button size="sm" onClick={resume} disabled={crawl.isPending}>
            {crawl.isPending ? 'Resuming…' : 'Resume'}
          </Button>
        ) : null}
      </div>
    );
  }

  let line: string;
  let done = 0;
  let total = 0;
  if (run.status === 'publishing') {
    done = run.apply?.processed ?? 0;
    total = Math.max(run.apply?.total ?? 0, done);
    line = run.apply?.calendarBuilt ? `Attaching: ${done} of ${total} files done.` : 'Building the calendar before attaching…';
  } else if (run.phase === 'listing') {
    line = 'Listing the SharePoint folders…';
  } else {
    done = run.reading?.done ?? 0;
    total = Math.max(run.reading?.total ?? 0, done);
    line = `${run.crawl?.files ?? 0} files found. Reading the PDFs for their numbers: ${done} of ${total}.`;
  }
  return (
    <div className="space-y-1.5">
      <p className="text-[13px] text-ink">{line}</p>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-ink/[.06]" role="progressbar" aria-valuemin={0} aria-valuemax={total || 1} aria-valuenow={done}>
        <div className="h-full bg-brand transition-[width]" style={{ width: `${total ? Math.round((done / total) * 100) : 5}%` }} />
      </div>
      {run.canResume ? (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-[12.5px] text-ink-muted">The run has not moved for ten minutes.</span>
          <Button size="sm" variant="outline" onClick={resume} disabled={crawl.isPending}>
            Resume
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Approve and apply, for a manager or admin, once the crawl waits for review. */
function ApplyBar({ run, engagementId, canPublish }: { run: EvidenceRunView; engagementId: string; canPublish: boolean }) {
  const { review, apply } = useEvidence(engagementId, run.id);
  const [asking, setAsking] = useState(false);
  const pending = run.files.filter(toAttach).length;
  const dates = run.files.filter((f) => toAttach(f) && f.proposedFiledOn && f.instanceStatus !== 'filed').length;

  if (run.status === 'published') {
    const c = run.counts;
    const attached = (c.attached ?? 0) + (c.filed_date_set ?? 0) + (c.conflict ?? 0);
    return (
      <p className="text-[13px] text-ink">
        Applied {showDay(run.publishedAt?.slice(0, 10) ?? null)}
        {run.publishedByName ? ` by ${run.publishedByName}` : ''}: {attached} proofs attached, {c.filed_date_set ?? 0} filed dates set, {c.conflict ?? 0} conflicts.
      </p>
    );
  }
  if (run.status !== 'preview' || run.phase !== 'review') return null;
  if (!canPublish) {
    return <p className="text-[13px] text-ink-muted">A manager or admin approves the list and attaches it. {pending} files would be attached.</p>;
  }

  const approveAndApply = () =>
    review.mutate(
      { runId: run.id, approve: true },
      {
        onSuccess: () =>
          apply.mutate(
            { runId: run.id },
            {
              onSuccess: () => {
                setAsking(false);
                toastSuccess('Attaching', 'The calendar is built first, then each file is attached. This page follows it.');
              },
              onError: (err) => toastError('Could not start', errorMessage(err)),
            },
          ),
        onError: (err) => toastError('Could not approve', errorMessage(err)),
      },
    );

  return asking ? (
    <InlineConfirm
      className="rounded-md border border-line-soft"
      question={`Attach ${pending} file${pending === 1 ? '' : 's'} and set ${dates} filed date${dates === 1 ? '' : 's'}? A filed date already in the app is never changed.`}
      confirm="Approve and attach"
      onConfirm={approveAndApply}
      onCancel={() => setAsking(false)}
      busy={review.isPending || apply.isPending}
    />
  ) : (
    <div className="flex flex-wrap items-center gap-3">
      <Button onClick={() => setAsking(true)} disabled={!pending}>
        Approve and attach
      </Button>
      <span className="text-[12.5px] text-ink-muted">
        {pending} file{pending === 1 ? '' : 's'} to attach; {dates} would set a filed date. Untick a file to leave it out.
      </span>
    </div>
  );
}

/**
 * One evidence run: what the crawl found in SharePoint and what attaching does with each file.
 * Files that need a person (conflicts, errors, files no rule places, files too large) are listed
 * first. While the list waits for review, a manager or admin unticks files to leave them out,
 * then approves and attaches the rest.
 */
export function EvidenceReview({
  run,
  engagementId,
  canPublish,
  reconnectHref,
}: {
  run: EvidenceRunView;
  engagementId: string;
  canPublish: boolean;
  reconnectHref: string;
}) {
  const { review } = useEvidence(engagementId, run.id);
  const [filter, setFilter] = useState<string>('all');
  const [shown, setShown] = useState(PAGE);
  const status = runStatusWord(run);
  const reviewing = canPublish && run.status === 'preview' && run.phase === 'review';

  const counts = useMemo(() => {
    const out = new Map<EvidenceOutcome, number>();
    for (const f of run.files) out.set(f.outcome, (out.get(f.outcome) ?? 0) + 1);
    return out;
  }, [run.files]);
  const files = useMemo(() => {
    if (filter === 'all') return run.files;
    if (filter === 'attention') return run.files.filter(needsLook);
    if (filter === 'to_attach') return run.files.filter(toAttach);
    if (filter === 'left_out') return run.files.filter((f) => f.excluded);
    return run.files.filter((f) => f.outcome === filter);
  }, [filter, run.files]);

  const filterOptions = [
    { value: 'all', label: `All files (${run.files.length})` },
    { value: 'attention', label: `Needs a look (${run.files.filter(needsLook).length})` },
    { value: 'to_attach', label: `To attach (${run.files.filter(toAttach).length})` },
    { value: 'left_out', label: `Left out (${run.files.filter((f) => f.excluded).length})` },
    ...EVIDENCE_OUTCOME_ORDER.filter((o) => counts.get(o)).map((o) => ({ value: o, label: `${EVIDENCE_OUTCOME_LABEL[o]} (${counts.get(o)})` })),
  ];

  const toggle = (file: EvidenceFileView, keep: boolean) =>
    review.mutate(
      { runId: run.id, ...(keep ? { include: [file.id] } : { exclude: [file.id] }) },
      { onError: (err) => toastError('Could not change the list', errorMessage(err)) },
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Chip tone={status.tone} raw>
          {status.word}
        </Chip>
        <span className="text-[13px] font-medium text-ink">{run.rootPath ?? 'Evidence folder'}</span>
        <span className="text-[12px] text-ink-muted">
          {run.createdByName ? `by ${run.createdByName}, ` : ''}
          {showDay(run.createdAt.slice(0, 10))}
          {run.trackFrom ? ` · from ${showDay(run.trackFrom)}` : ''}
        </span>
      </div>

      {run.status === 'failed' || run.status === 'publishing' || run.phase === 'listing' || run.phase === 'reading' ? (
        <Progress run={run} engagementId={engagementId} reconnectHref={reconnectHref} />
      ) : null}

      {run.crawl ? (
        <p className="text-[12.5px] text-ink-muted">
          {run.crawl.folders} folders read, {run.crawl.files} files listed, {run.crawl.skippedCount} left out (before the track-from month, undated or not files)
          {run.crawl.truncated ? '. The crawl hit its limit; set a narrower evidence folder.' : '.'}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-1.5">
        {EVIDENCE_OUTCOME_ORDER.filter((o) => counts.get(o)).map((o) => (
          <Chip key={o} tone={EVIDENCE_OUTCOME_TONE[o]} raw className="min-w-0">
            {`${EVIDENCE_OUTCOME_LABEL[o]} ${counts.get(o)}`}
          </Chip>
        ))}
      </div>

      <ApplyBar run={run} engagementId={engagementId} canPublish={canPublish} />

      {run.files.length ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-[13px] font-medium text-ink">Files</h4>
            <FilterSelect
              aria-label="Show files"
              options={filterOptions}
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setShown(PAGE);
              }}
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-[12px] text-ink-muted">
                  {reviewing ? <th className="w-8 pb-2 pr-2 font-medium">Keep</th> : null}
                  <th className="pb-2 pr-3 font-medium">File</th>
                  <th className="pb-2 pr-3 font-medium">Filing</th>
                  <th className="pb-2 pr-3 font-medium">Read from the file</th>
                  <th className="pb-2 pr-3 font-medium">Outcome</th>
                  <th className="pb-2 font-medium">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {files.slice(0, shown).map((f) => (
                  <tr key={f.id} className={f.excluded ? 'align-top opacity-60' : 'align-top'}>
                    {reviewing ? (
                      <td className="py-2 pr-2">
                        {f.outcome === 'proposed' ? (
                          <Checkbox
                            aria-label={`Keep ${f.name}`}
                            checked={!f.excluded}
                            disabled={review.isPending}
                            onCheckedChange={(checked) => toggle(f, checked === true)}
                          />
                        ) : null}
                      </td>
                    ) : null}
                    <td className="py-2 pr-3">
                      {f.webUrl ? (
                        <a href={f.webUrl} target="_blank" rel="noreferrer" className="text-brand-text underline-offset-4 hover:underline">
                          {f.name}
                        </a>
                      ) : (
                        <span className="text-ink">{f.name}</span>
                      )}
                      <div className="text-[12px] text-ink-muted">
                        {folderOf(f.path)}
                        {f.size ? ` · ${fileSize(f.size)}` : ''}
                        {f.kind ? ` · ${f.kind}` : ''}
                      </div>
                    </td>
                    <td className="py-2 pr-3 text-ink">
                      {f.obligationName ?? '—'}
                      {f.periodLabel ? <span className="text-ink-muted"> · {f.periodLabel}</span> : null}
                    </td>
                    <td className="py-2 pr-3 text-[12.5px] text-ink">{factsLine(f) || <span className="text-ink-muted">—</span>}</td>
                    <td className="py-2 pr-3">
                      <Chip tone={f.excluded ? 'idle' : EVIDENCE_OUTCOME_TONE[f.outcome]} raw fixed>
                        {f.excluded ? 'Left out' : EVIDENCE_OUTCOME_LABEL[f.outcome] ?? f.outcome}
                      </Chip>
                    </td>
                    <td className="py-2 text-[12.5px] text-ink-muted">{f.message ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {files.length > shown ? (
            <Button size="sm" variant="quiet" onClick={() => setShown((n) => n + PAGE)}>
              Show more ({files.length - shown} left)
            </Button>
          ) : null}
          {!files.length ? <p className="text-[13px] text-ink-muted">No files match this filter.</p> : null}
        </div>
      ) : run.phase === 'review' || run.status === 'published' ? (
        <p className="text-[13px] text-ink-muted">The crawl found no files on or after the track-from month.</p>
      ) : null}
    </div>
  );
}
