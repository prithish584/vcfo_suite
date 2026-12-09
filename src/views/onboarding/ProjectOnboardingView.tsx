'use client';

import { useMemo } from 'react';
import { useParams, usePathname } from 'next/navigation';

import { DashSection } from '@/components/dash/DashSection';
import { HexgridLoader } from '@/components/common/HexgridLoader';
import { EmptyStateIllustrated } from '@/components/noir';
import { PageTransition } from '@/components/shell/PageTransition';
import { SEO } from '@/components/SEO';
import { Chip, type ChipTone } from '@/components/ui/spectrum-chip';
import { StepMark, type StepState } from '@/components/ui/step-track';
import { useApp } from '@/context/AppContext';
import { START_POINT_LABEL } from '@/lib/projects/start-point';
import { engagementRouteParamFromParams, resolveEngagementFromRouteParam } from '@/lib/slug';
import { errorMessage } from '@/lib/toast-errors';
import { showDay } from '@/views/onboarding/format';
import { ONBOARDING_STEPS } from '@/views/onboarding/steps';
import type { OnboardingState, OnboardingStepKey } from '@/views/onboarding/types';
import { useProjectOnboarding } from '@/views/onboarding/use-project-onboarding';

type StepView = { state: StepState; word: string; tone: ChipTone };

/** Done, skipped or to do for each step; the first open step is the one to work on now. */
function stepViews(onboarding: OnboardingState): Record<OnboardingStepKey, StepView> {
  const row = onboarding.onboarding;
  const out = {} as Record<OnboardingStepKey, StepView>;
  let nowGiven = false;
  for (const { key } of ONBOARDING_STEPS) {
    const status = key === 'live' && row?.status === 'live' ? 'done' : row?.steps[key]?.status ?? 'todo';
    if (status === 'done') out[key] = { state: 'done', word: 'Done', tone: 'ok' };
    else if (status === 'skipped') out[key] = { state: 'done', word: 'Skipped', tone: 'idle' };
    else if (!nowGiven) {
      nowGiven = true;
      out[key] = { state: 'now', word: 'To do', tone: 'prog' };
    } else out[key] = { state: 'next', word: 'To do', tone: 'idle' };
  }
  return out;
}

function headStatus(onboarding: OnboardingState): { word: string; tone: ChipTone } {
  const row = onboarding.onboarding;
  if (!row) return { word: 'Not started', tone: 'idle' };
  return row.status === 'live' ? { word: 'Live', tone: 'ok' } : { word: 'In progress', tone: 'prog' };
}

/**
 * The onboarding page of one project, for admins, managers and project leads (one page for every
 * role; the API decides what each may change). It walks an existing client in: where SBC's work
 * starts, the registrations already held, the compliance calendar, and the step that marks the
 * project live. The steps come from the registry in `steps/index.ts`.
 */
export default function ProjectOnboardingView() {
  const params = useParams();
  const pathname = usePathname();
  const { engagements, engagementsSettled } = useApp();
  const engagementParam = engagementRouteParamFromParams(params as Record<string, string | string[] | undefined>);
  const eng = useMemo(() => resolveEngagementFromRouteParam(engagements, engagementParam), [engagements, engagementParam]);
  const { onboarding, isLoading, error, refresh } = useProjectOnboarding(eng?.id);

  if (!eng || (!onboarding && !error)) {
    const settled = eng ? !isLoading : engagementsSettled;
    return (
      <PageTransition>
        {settled ? (
          <EmptyStateIllustrated title="Project not found" description="This project is not in your list, or the link is out of date." art="empty" />
        ) : (
          <div className="flex justify-center py-16">
            <HexgridLoader size="sm" />
          </div>
        )}
      </PageTransition>
    );
  }

  if (!onboarding) {
    return (
      <PageTransition>
        <EmptyStateIllustrated title="Could not load the onboarding" description={errorMessage(error)} art="empty" />
      </PageTransition>
    );
  }

  const views = stepViews(onboarding);
  const status = headStatus(onboarding);
  // A save returns a new `updatedAt`; keying the steps on it resets their local form state.
  const version = onboarding.onboarding?.updatedAt ?? 'none';

  return (
    <PageTransition>
      <SEO title={`Onboarding — ${onboarding.companyName}`} description="Bring an existing client onto VCFO." path={pathname} />

      <header className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-[1_1_260px]">
          <h1 className="text-[28px] font-medium leading-9 tracking-[-0.01em] text-ink">Onboarding</h1>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1 text-[13.5px] text-ink-muted">
            <span className="font-medium text-ink">{onboarding.companyName}</span>
            <span aria-hidden>·</span>
            <span>Starts at {START_POINT_LABEL[onboarding.startPoint]}</span>
            {onboarding.incorporationDate ? (
              <>
                <span aria-hidden>·</span>
                <span>Incorporated {showDay(onboarding.incorporationDate)}</span>
              </>
            ) : null}
          </p>
        </div>
        <Chip tone={status.tone}>{status.word}</Chip>
      </header>

      <div className="space-y-4">
        {ONBOARDING_STEPS.map(({ key, title, Component }, i) => {
          const view = views[key];
          return (
            <DashSection
              key={key}
              id={`onboarding-${key}`}
              title={`${i + 1}. ${title}`}
              titleLead={<StepMark state={view.state} tone="prog" size={20} label={`${title}: ${view.word}`} />}
              right={<Chip tone={view.tone}>{view.word}</Chip>}
            >
              <Component
                key={version}
                engagementId={onboarding.engagementId}
                onboarding={onboarding}
                canEdit={onboarding.canEdit}
                canPublish={onboarding.canPublish}
                refresh={refresh}
              />
            </DashSection>
          );
        })}
      </div>
    </PageTransition>
  );
}
