'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { InlineConfirm } from '@/components/ui/inline-confirm';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';
import { showDay } from '@/views/onboarding/format';
import { useProjectOnboarding } from '@/views/onboarding/use-project-onboarding';
import type { OnboardingStepProps } from '@/views/onboarding/types';

/**
 * The last step, Mark live: onboarding is finished and the project runs as usual. Admins and
 * managers mark it; a project lead sees who may. Marking live asks first, in place.
 */
export function LiveStep({ engagementId, onboarding, canPublish }: OnboardingStepProps) {
  const { change } = useProjectOnboarding(engagementId);
  const [asking, setAsking] = useState(false);
  const row = onboarding.onboarding;

  if (!row) {
    return <p className="text-[13px] text-ink-muted">Apply the start point first.</p>;
  }
  if (row.status === 'live') {
    const by = row.steps.live?.by;
    return (
      <p className="text-[13px] text-ink">
        Live since {showDay(row.liveAt?.slice(0, 10) ?? null)}
        {by ? `, marked by ${by}` : ''}.
      </p>
    );
  }
  if (!canPublish) {
    return <p className="text-[13px] text-ink-muted">An admin or manager marks the project live when the steps above are done.</p>;
  }

  const markLive = () =>
    change.mutate(
      { action: 'live' },
      {
        onSuccess: () => {
          setAsking(false);
          toastSuccess('Project is live', `${onboarding.companyName} runs as usual from now.`);
        },
        onError: (err) => toastError('Could not mark the project live', errorMessage(err)),
      },
    );

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-ink-muted">Mark the project live when the calendar is right. Steps not done stay open on the project.</p>
      {asking ? (
        <InlineConfirm
          className="rounded-md border border-line-soft"
          question={`Mark ${onboarding.companyName} live?`}
          confirm="Mark live"
          onConfirm={markLive}
          onCancel={() => setAsking(false)}
          busy={change.isPending}
        />
      ) : (
        <Button onClick={() => setAsking(true)}>Mark live</Button>
      )}
    </div>
  );
}
