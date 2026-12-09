'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/projects/engagements-db';
import type { HeldRegistration, StartPoint } from '@/lib/projects/start-point';
import type { OnboardingCalendarCount, OnboardingState, OnboardingStepKey } from '@/views/onboarding/types';

type OnboardingPayload = { onboarding: OnboardingState; calendar: OnboardingCalendarCount[] };

/** The one change a PUT makes (`app/api/engagements/[id]/onboarding/route.ts`). */
export type OnboardingChange =
  | {
      action: 'start';
      startPoint: StartPoint;
      incorporationDate?: string;
      trackFrom?: string;
      registrations?: HeldRegistration[];
      cin?: string;
      pan?: string;
    }
  | { action: 'step'; key: Exclude<OnboardingStepKey, 'live'>; status: 'todo' | 'done' | 'skipped'; note?: string }
  | { action: 'evidenceRoot'; root: { driveId: string; itemId: string; path: string | null } | null }
  | { action: 'live' };

export function onboardingQueryKey(engagementId: string): readonly [string, string] {
  return ['project-onboarding', engagementId] as const;
}

const apiPath = (engagementId: string) => `/api/engagements/${encodeURIComponent(engagementId)}/onboarding`;

/**
 * The onboarding of one project and its calendar counts, with the two writes the page makes: a
 * change (start point, step, evidence root, live) and the calendar build. A start-point change
 * also moves the project's stage, so the app's project list is refreshed after it.
 */
export function useProjectOnboarding(engagementId: string | null | undefined) {
  const queryClient = useQueryClient();
  const key = onboardingQueryKey(engagementId ?? '');

  const query = useQuery({
    queryKey: key,
    queryFn: () => apiFetch<OnboardingPayload>(apiPath(engagementId as string), { fallbackError: 'Could not load the onboarding.' }),
    enabled: Boolean(engagementId),
    staleTime: 10_000,
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: key });
  };

  const change = useMutation({
    mutationFn: (body: OnboardingChange) =>
      apiFetch<{ onboarding: OnboardingState }>(apiPath(engagementId as string), {
        method: 'PUT',
        body: JSON.stringify(body),
        fallbackError: 'Could not save the onboarding.',
      }),
    onSuccess: (data, body) => {
      queryClient.setQueryData<OnboardingPayload>(key, (prev) => ({ calendar: prev?.calendar ?? [], onboarding: data.onboarding }));
      refresh();
      if (body.action === 'start') void queryClient.invalidateQueries({ queryKey: ['engagements'] });
    },
  });

  const buildCalendar = useMutation({
    mutationFn: () =>
      apiFetch<OnboardingPayload>(`${apiPath(engagementId as string)}/build-calendar`, {
        method: 'POST',
        fallbackError: 'Could not build the calendar.',
      }),
    onSuccess: (data) => {
      queryClient.setQueryData<OnboardingPayload>(key, data);
    },
  });

  return {
    onboarding: query.data?.onboarding ?? null,
    calendar: query.data?.calendar ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refresh,
    change,
    buildCalendar,
  };
}
