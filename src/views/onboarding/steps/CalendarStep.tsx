'use client';

import { Button } from '@/components/ui/button';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';
import { showDay } from '@/views/onboarding/format';
import { useProjectOnboarding } from '@/views/onboarding/use-project-onboarding';
import type { OnboardingStepProps } from '@/views/onboarding/types';

/**
 * Step 4, Build calendar: builds the compliance calendar now, from the track-from month, and
 * shows how many periods each obligation got. It runs inside the request because production has
 * no Inngest keys; building again is safe, because the generator only adds what is missing.
 */
export function CalendarStep({ engagementId, onboarding, canEdit }: OnboardingStepProps) {
  const { calendar, buildCalendar } = useProjectOnboarding(engagementId);
  const total = calendar.reduce((n, c) => n + c.total, 0);
  const filed = calendar.reduce((n, c) => n + c.filed, 0);
  const ready = Boolean(onboarding.incorporationDate);

  const build = () =>
    buildCalendar.mutate(undefined, {
      onSuccess: (data) => {
        const periods = data.calendar.reduce((n, c) => n + c.total, 0);
        toastSuccess('Calendar built', `${periods} periods across ${data.calendar.length} obligations.`);
      },
      onError: (err) => toastError('Could not build the calendar', errorMessage(err)),
    });

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-ink-muted">
        {onboarding.complianceStartOn
          ? `Monthly periods from ${showDay(onboarding.complianceStartOn)}; other filings due after that month.`
          : 'The calendar runs from the trigger dates; no track-from month is set.'}
      </p>
      {canEdit ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={build} disabled={buildCalendar.isPending || !ready}>
            {buildCalendar.isPending ? 'Building…' : calendar.length ? 'Build again' : 'Build calendar'}
          </Button>
          {!ready ? <span className="text-[12px] text-ink-muted">Set the date of incorporation first.</span> : null}
        </div>
      ) : null}

      {calendar.length ? (
        <table className="w-full text-[13px]">
          <caption className="pb-2 text-left text-[12.5px] text-ink-muted">
            {total} periods across {calendar.length} obligations, {filed} filed.
          </caption>
          <thead>
            <tr className="text-left text-[12px] text-ink-muted">
              <th className="pb-2 font-medium">Obligation</th>
              <th className="pb-2 text-right font-medium">Periods</th>
              <th className="pb-2 text-right font-medium">Filed</th>
              <th className="pb-2 pl-4 font-medium">First period</th>
              <th className="pb-2 font-medium">Last due</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {calendar.map((c) => (
              <tr key={c.obligationId}>
                <td className="py-2 text-ink">
                  {c.particular}
                  {c.frequency ? <span className="ml-2 text-[12px] text-ink-muted">{c.frequency}</span> : null}
                </td>
                <td className="py-2 text-right tabular-nums text-ink">{c.total}</td>
                <td className="py-2 text-right tabular-nums text-ink">{c.filed}</td>
                <td className="py-2 pl-4 text-ink-muted">{showDay(c.firstPeriod ?? c.firstDue)}</td>
                <td className="py-2 text-ink-muted">{showDay(c.lastDue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-[13px] text-ink-muted">The calendar has no periods yet.</p>
      )}
    </div>
  );
}
