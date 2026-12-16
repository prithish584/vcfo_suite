"use client";

import { useEffect, useMemo } from 'react';
import { useParams, useRouter, redirect } from 'next/navigation';
import { RedirectTo } from '@/components/routing/RedirectTo';
import { useApp } from '@/context/AppContext';
import { PageTransition } from '@/components/shell/PageTransition';
import { SEO } from '@/components/SEO';
import { TimelineRequestsPanel } from '@/components/incorporation/TimelineRequestsPanel';
import { WorkItemsPanel } from '@/components/incorporation/WorkItemsPanel';
import { HexgridLoader } from '@/components/common/HexgridLoader';
import type { ChecklistItem } from '@/data/checklist';
import { adminProjectPath, adminProjectStepPath } from '@/lib/projects/project-step-path';
import { gateActiveCatalog } from '@/lib/checklist/checklist-step-gate';
import { shownStepGates } from '@/lib/incorporation/shown-step-gates';
import { resolveEngagementFromRouteParam } from '@/lib/slug';
import { useStaffBasePath } from '@/hooks/use-staff-base-path';
import { canSetScheduleWindows } from '@/lib/projects/schedule-windows';
import { RecordTabBar, RecordTabPanel, useRecordTab } from '@/views/client-record/RecordTabs';
import { RecordStepsCard } from '@/views/client-record/RecordStepsCard';
import { RecordMetaLine, recordOverviewCount } from '@/views/client-record/RecordHeadParts';
import { RecordTimelineCard } from '@/components/timeline';
import { ProjectActionsMenu } from '@/components/admin/ProjectActionsMenu';
import { scopeHiddenSteps } from '@/lib/scope/client-scope';

/**
 * STAFF CLIENT RECORD (admin + manager; prototype `ClientRecordScreen`).
 *
 * The head holds only the manager and project lead line and one actions button
 * (`ProjectActionsMenu`); the client's name is in the top bar. The Incorporation tab holds the Timeline card (the shared Gantt,
 * with "Edit the timeline" for the roles that set dates) and the Steps card with the ST5 phase
 * track and the step list. Gates run with the `client` viewer, so nothing on the step list is
 * editable here; staff read the steps as the client does.
 *
 * Underline tabs under the head switch the record in place (G-19): Incorporation, then
 * Registrations, Obligations, Documents and Notes (`src/views/client-record/RecordTabs.tsx`).
 */
export default function ProjectDetail() {
  const params = useParams();
  const slugParam = params.slug as string;
  const {
    engagements,
    engagementsSettled,
    getStateForEngagement,
    refreshEngagementChecklist,
    teamMembers,
    user,
  } = useApp();
  const staffBase = useStaffBasePath();
  const router = useRouter();
  // G-19: the record's tabs (Incorporation, Registrations, Obligations, Notes), `?tab=`.
  const [recordTab, setRecordTab] = useRecordTab();

  const eng = useMemo(
    () => resolveEngagementFromRouteParam(engagements, slugParam),
    [engagements, slugParam],
  );
  useEffect(() => {
    if (!eng?.id) return;
    void refreshEngagementChecklist(eng.id);
  }, [eng?.id, refreshEngagementChecklist]);

  const state = useMemo(
    () => (eng ? getStateForEngagement(eng) : {}),
    [eng, getStateForEngagement],
  );
  // Client viewer on purpose: read-only gating, identical to the client portal.
  // The marks and counts follow each step's own Done, as the step page's head does.
  const gates = useMemo(() => shownStepGates(gateActiveCatalog(state, 'client'), state), [state]);

  // `engagementsLoading` is false while the session hydrates (the query is still idle), so a
  // fresh page load would bounce; wait until the engagements query has settled.
  if (!eng && !engagementsSettled) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <HexgridLoader />
      </div>
    );
  }

  if (eng?.slug && slugParam !== eng.slug) {
    redirect(adminProjectPath(eng, staffBase));
  }

  if (!eng) return <RedirectTo href={`${staffBase}/projects`} />;

  const stepHref = (item: ChecklistItem) => adminProjectStepPath(eng, item, staffBase);
  const leadName = teamMembers.find((m) => m.id === eng.internId)?.name ?? null;

  return (
    <PageTransition>
      <SEO
        title={`${eng.companyName} — VCFO Suite`}
        description="Pre- and post-incorporation milestones for this India entity setup."
        path={adminProjectPath(eng, staffBase)}
      />

      {/* Owner decision: no identity or numbers strip on the record; the name is in the top bar. */}
      <header className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2">
        <h1 className="sr-only">{eng.companyName}</h1>
        <div className="min-w-0">
          <RecordMetaLine engagement={eng} />
        </div>
        <div className="ml-auto flex flex-none items-center gap-2">
          {/* One button for every project change: details, manager, leads, client, delete. */}
          <ProjectActionsMenu engagement={eng} trigger="button" onDeleted={() => router.push(`${staffBase}/projects`)} />
        </div>
      </header>

      <RecordTabBar
        engagement={eng}
        value={recordTab}
        onChange={setRecordTab}
        overviewCount={recordOverviewCount(gates, scopeHiddenSteps(eng.scopeOff))}
        className="mb-5"
      />
      {recordTab === 'overview' ? (
        <div className="grid gap-5">
          <TimelineRequestsPanel engagementId={eng.id} canDecide={canSetScheduleWindows(user?.role)} />
          {/* R-21: the Gantt; "Edit" sets the incorporation window and the expected COI. */}
          <RecordTimelineCard engagement={eng} state={state} role={user?.role} />
          <RecordStepsCard
            engagement={eng}
            state={state}
            gates={gates}
            hrefFor={stepHref}
            onOpen={(item) => router.push(stepHref(item))}
            leadName={leadName}
          />
          <WorkItemsPanel engagementId={eng.id} />
        </div>
      ) : (
        <RecordTabPanel tab={recordTab} engagement={eng} shellBase={staffBase} />
      )}
    </PageTransition>
  );
}
