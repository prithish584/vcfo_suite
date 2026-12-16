'use client';

/**
 * Shared data hooks for client portal pages.
 *
 *  - `useMyEngagement()` — the signed-in client's engagement + its (already
 *    client-redacted) checklist state from `useApp()`, or for staff the
 *    engagement `StaffPortalProvider` names.
 *  - `usePortalIncorporation()` — the step model (`buildIncorporationModel`)
 *    for that engagement: every page that shows steps reads this.
 */
import { useMemo } from 'react';
import { useApp } from '@/context/AppContext';
import { usePortalOptional } from '@/components/client-portal/PortalProvider';
import { findEngagementForClientUser } from '@/lib/checklist/checklist-state-key';
import { todayIST } from '@/lib/compliance/filings';
import { buildIncorporationModel, type PortalIncorporationModel } from '@/lib/client-portal/step-model';
import { scopeOffStepIds } from '@/lib/scope/client-scope';
import type { Engagement } from '@/data/engagements';
import type { ChecklistItemState } from '@/context/AppContext';

function useMyEngagement(): {
  engagement: Engagement | undefined;
  state: Record<string, ChecklistItemState>;
  loading: boolean;
} {
  const { user, engagements, engagementsSettled, getStateForEngagement } = useApp();
  // Staff viewing one client's page name the engagement; a client always gets its own.
  const viewing = usePortalOptional()?.engagementId;
  const engagement = useMemo(() => {
    if (viewing) return engagements.find((e) => e.id === viewing);
    return user ? findEngagementForClientUser(engagements, user) ?? engagements[0] : undefined;
  }, [viewing, user, engagements]);
  const state = engagement ? getStateForEngagement(engagement) : {};
  return { engagement, state, loading: !engagementsSettled };
}

/** Today in India (yyyy-mm-dd); the one helper lives in `filings.ts`. */
export { todayIST };

export function usePortalIncorporation(): {
  model: PortalIncorporationModel;
  engagement: Engagement | undefined;
  loading: boolean;
} {
  const { engagement, state, loading } = useMyEngagement();
  // Registrations and post-incorporation steps switched off on the client's Scope tab are not shown
  // to the client at all.
  const offKey = scopeOffStepIds(engagement?.scopeOff).join(',');
  const model = useMemo(
    () => buildIncorporationModel(state as never, engagement?.schedule ?? null, todayIST(), offKey ? new Set(offKey.split(',')) : null),
    [state, engagement?.schedule, offKey],
  );
  return { model, engagement, loading };
}
