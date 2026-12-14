'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { SegmentedPicker } from '@/components/admin/SegmentedPicker';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';
import { START_POINTS, START_POINT_LABEL, defaultTrackFrom, type StartPoint } from '@/lib/projects/start-point';
import { showDay, todayIst } from '@/views/onboarding/format';
import { useProjectOnboarding } from '@/views/onboarding/use-project-onboarding';
import type { OnboardingStepProps } from '@/views/onboarding/types';

const WHAT_IT_DOES: Record<StartPoint, string> = {
  incorporation: 'Today’s flow: every step stays open, and steps closed by onboarding reopen.',
  registrations: 'Incorporation and post-incorporation steps close as done before onboarding. Registration steps stay open.',
  compliances: 'Incorporation, post-incorporation and registration steps close. Registrations held are recorded as done.',
};

/**
 * Step 1, Start point: where SBC's work starts, the date of incorporation and the month the
 * compliance calendar tracks from. Applying it sets the stage ("Now at") and closes the checklist
 * steps done before onboarding; a step someone already worked on is never changed.
 */
export function StartPointStep({ engagementId, onboarding, canEdit }: OnboardingStepProps) {
  const { change } = useProjectOnboarding(engagementId);
  const [startPoint, setStartPoint] = useState<StartPoint>(onboarding.startPoint);
  const [incorporationDate, setIncorporationDate] = useState(onboarding.incorporationDate ?? '');
  const [trackMonth, setTrackMonth] = useState((onboarding.complianceStartOn ?? defaultTrackFrom(todayIst())).slice(0, 7));
  const [cin, setCin] = useState(onboarding.cin ?? '');
  const [pan, setPan] = useState(onboarding.pan ?? '');
  const later = startPoint !== 'incorporation';
  const missingDate = later && !incorporationDate;

  if (!canEdit) {
    return (
      <dl className="grid gap-x-6 gap-y-2 text-[13.5px] sm:grid-cols-[180px_minmax(0,1fr)]">
        <dt className="text-ink-muted">Work starts at</dt>
        <dd className="text-ink">{START_POINT_LABEL[onboarding.startPoint]}</dd>
        <dt className="text-ink-muted">Date of incorporation</dt>
        <dd className="text-ink">{showDay(onboarding.incorporationDate)}</dd>
        <dt className="text-ink-muted">Go-live month</dt>
        <dd className="text-ink">{showDay(onboarding.complianceStartOn)}</dd>
      </dl>
    );
  }

  const apply = () => {
    change.mutate(
      {
        action: 'start',
        startPoint,
        ...(later ? { incorporationDate, trackFrom: `${trackMonth}-01` } : {}),
        ...(cin.trim() ? { cin: cin.trim().toUpperCase() } : {}),
        ...(pan.trim() ? { pan: pan.trim().toUpperCase() } : {}),
      },
      {
        onSuccess: () => toastSuccess('Start point saved', `Work starts at ${START_POINT_LABEL[startPoint]}.`),
        onError: (err) => toastError('Could not save the start point', errorMessage(err)),
      },
    );
  };

  // Why Apply is off, in form order; each reason moves to its field.
  const blocker = firstBlocker([
    { when: missingDate, reason: 'Enter the date of incorporation', to: 'onboarding-incorporation-date' },
    { when: later && !trackMonth, reason: 'Pick the go-live month', to: 'onboarding-track-from' },
  ]);

  return (
    <div className="space-y-4">
      <div>
        <span id="onboarding-start-label" className="text-[12.5px] font-medium text-ink-muted">
          Where does SBC’s work start?
        </span>
        <SegmentedPicker<StartPoint>
          value={startPoint}
          options={START_POINTS.map((p) => ({ value: p, label: START_POINT_LABEL[p] }))}
          onChange={setStartPoint}
          labelledBy="onboarding-start-label"
          className="mt-2 max-w-md"
        />
        <p className="mt-1.5 text-[12px] text-ink-muted">{WHAT_IT_DOES[startPoint]}</p>
      </div>

      {later ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="onboarding-incorporation-date" className="text-[12.5px] text-ink-muted">
              Date of incorporation <span className="text-danger">*</span>
            </Label>
            <Input
              id="onboarding-incorporation-date"
              type="date"
              value={incorporationDate}
              max={todayIst()}
              onChange={(e) => setIncorporationDate(e.target.value)}
              className="mt-2"
              aria-invalid={missingDate}
            />
          </div>
          <div>
            <Label htmlFor="onboarding-track-from" className="text-[12.5px] text-ink-muted">
              Go-live month
            </Label>
            <Input
              id="onboarding-track-from"
              type="month"
              value={trackMonth}
              onChange={(e) => setTrackMonth(e.target.value)}
              className="mt-2"
            />
            <p className="mt-1 text-[11.5px] text-ink-muted">Work before this month goes in Past filings as history. It makes no tasks.</p>
          </div>
          <div>
            <Label htmlFor="onboarding-cin" className="text-[12.5px] text-ink-muted">
              CIN
            </Label>
            <Input id="onboarding-cin" value={cin} onChange={(e) => setCin(e.target.value)} className="mt-2 font-mono" maxLength={21} />
          </div>
          <div>
            <Label htmlFor="onboarding-pan" className="text-[12.5px] text-ink-muted">
              PAN
            </Label>
            <Input id="onboarding-pan" value={pan} onChange={(e) => setPan(e.target.value)} className="mt-2 font-mono" maxLength={10} />
          </div>
        </div>
      ) : null}

      <div className="flex items-center gap-3">
        <Button onClick={apply} disabled={Boolean(blocker) || change.isPending} aria-describedby={blocker ? 'onboarding-start-why' : undefined}>
          {change.isPending ? 'Saving…' : 'Apply start point'}
        </Button>
        <SubmitBlockNote id="onboarding-start-why" blocker={blocker} />
      </div>
    </div>
  );
}
