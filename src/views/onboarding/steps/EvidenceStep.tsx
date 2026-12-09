'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { FilterSelect } from '@/components/ui/native-select';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';
import { EvidenceReview } from '@/views/onboarding/evidence/EvidenceReview';
import { EvidenceRootPicker } from '@/views/onboarding/evidence/EvidenceRootPicker';
import { MarkRestFiled } from '@/views/onboarding/evidence/MarkRestFiled';
import { isReconnectError, runStatusWord } from '@/views/onboarding/evidence/labels';
import { ReconnectNote } from '@/views/onboarding/evidence/ReconnectNote';
import { isMoving, useEvidence } from '@/views/onboarding/evidence/use-evidence';
import { showDay } from '@/views/onboarding/format';
import type { OnboardingStepProps } from '@/views/onboarding/types';

/**
 * Step 6, Attach evidence: the client's proof files in SharePoint ("Statutory Payments & Filings":
 * challans, acknowledgements, returns) are read from the track-from month on. The crawl lists and
 * reads them and proposes, per filing, the proofs to attach and the filed date they give (this
 * fills April and May for WebPT, where the tracker has no dates). A manager or admin reviews the
 * list, leaves files out, and attaches the rest: each file is copied into the app with its
 * SharePoint link, and a filing is marked filed only where it is not filed yet. A different date
 * already in the app is a conflict and is never overwritten. SharePoint is read as the person who
 * starts the run; when their Microsoft 365 connection cannot refresh, the step asks them to reconnect.
 */
export function EvidenceStep({ engagementId, onboarding, canEdit, canPublish, refresh }: OnboardingStepProps) {
  const [chosen, setChosen] = useState<string | null>(null);
  const { data, loading, error, crawl } = useEvidence(engagementId, chosen);
  const run = data?.run ?? null;
  const ready = Boolean(onboarding.onboarding);
  const root = data?.root ?? null;
  const reconnectHref = data?.reconnectHref ?? '';

  // When a run stops moving (an apply finished, a crawl reached review), the onboarding step and
  // the calendar counts may have changed: reload them.
  const wasMoving = useRef(false);
  useEffect(() => {
    const moving = isMoving(run);
    if (wasMoving.current && !moving) refresh();
    wasMoving.current = moving;
  }, [run, refresh]);

  const start = () =>
    crawl.mutate(undefined, {
      onSuccess: (res) => {
        setChosen(null);
        toastSuccess('Reading SharePoint', `${res.run.rootPath ?? 'The evidence folder'} is being read. This page follows it.`);
      },
      onError: (err) => toastError('Could not start the crawl', errorMessage(err)),
    });

  if (!ready) return <p className="text-[13px] text-ink-muted">Apply the start point first.</p>;

  return (
    <div className="space-y-4">
      <p className="text-[13px] text-ink-muted">
        {data?.trackFrom ? `Proofs for periods from ${showDay(data.trackFrom)} are read. ` : ''}
        Crawling only reads SharePoint; nothing changes on the calendar until a manager or admin attaches the list.
      </p>

      {canEdit ? (
        <EvidenceRootPicker engagementId={engagementId} current={root?.path ?? (root ? 'Picked folder' : null)} reconnectHref={reconnectHref} />
      ) : null}

      {loading ? <p className="text-[13px] text-ink-muted">Loading the evidence…</p> : null}
      {error ? <p className="text-[13px] text-danger">{errorMessage(error)}</p> : null}
      {crawl.error && isReconnectError(crawl.error) ? <ReconnectNote href={reconnectHref} /> : null}

      {canEdit && root ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={start} disabled={crawl.isPending || isMoving(run)} variant={run ? 'outline' : 'default'}>
            {crawl.isPending ? 'Starting…' : run ? 'Crawl again' : 'Crawl the evidence folder'}
          </Button>
          {run && !isMoving(run) ? (
            <span className="text-[12.5px] text-ink-muted">A new crawl keeps files already attached and reads only what changed.</span>
          ) : null}
        </div>
      ) : null}

      {(data?.runs.length ?? 0) > 1 ? (
        <FilterSelect
          aria-label="Run shown"
          value={chosen ?? data?.runs[0]?.id ?? ''}
          onChange={(e) => setChosen(e.target.value === data?.runs[0]?.id ? null : e.target.value)}
          options={(data?.runs ?? []).map((r) => ({ value: r.id, label: `${showDay(r.createdAt.slice(0, 10))} · ${runStatusWord(r).word}` }))}
        />
      ) : null}

      {run ? <EvidenceReview run={run} engagementId={engagementId} canPublish={canPublish && Boolean(data?.canPublish)} reconnectHref={reconnectHref} /> : null}
      {!loading && data && !run && root ? <p className="text-[13px] text-ink-muted">The evidence folder has not been read yet.</p> : null}

      {canPublish && data?.canPublish ? <MarkRestFiled engagementId={engagementId} trackFrom={data.trackFrom} /> : null}
    </div>
  );
}
