'use client';

import { DownloadDocumentsButton } from '@/components/document-downloads/DownloadDocumentsDialog';
import Link from 'next/link';
import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useApp } from '@/context/AppContext';
import { ProjectActionsMenu } from '@/components/admin/ProjectActionsMenu';
import { ExternalLink, FileSignature, ListPlus, MoreVertical, Repeat, TriangleAlert } from 'lucide-react';
import { PageTransition } from '@/components/shell/PageTransition';
import { SEO } from '@/components/SEO';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { AreaPill } from '@/components/ui/spectrum-chip';
import { SpectrumTabs } from '@/components/ui/spectrum-tabs';
import { EmptyState } from '@/components/ui/empty-state';
import { SuperProjectJourney } from '@/components/super/project/SuperProjectJourney';
import { SuperProjectDocuments } from '@/components/super/project/SuperProjectDocuments';
import { SuperProjectTimeline } from '@/components/super/project/SuperProjectTimeline';
import {
  SuperActivityPanel,
  SuperRegistrationsPanel,
} from '@/components/super/project/SuperProjectRail';
import { StaffClientFilings } from '@/components/client-portal/pages/compliances';
import {
  ClientTile,
  SuperPageError,
} from '@/components/super/parts/super-parts';
import { superStageWord } from '@/components/super/overview/super-overview-format';
import { AssignClientDialog } from '@/components/super/assign/AssignClientDialog';
import { AssignTaskDialog } from '@/components/super/assign/AssignTaskDialog';
import { useSuperStaff } from '@/components/super/assign/use-super-staff';
import { EscalationsPanel } from '@/components/super/escalations/EscalationsPanel';
import { EngagementNotesPanel } from '@/components/notes/EngagementNotesPanel';
import { StaffClientTeam } from '@/components/client-portal/pages/team';
import { RaiseEscalationButton } from '@/components/super/escalations/RaiseEscalationButton';
import { useSuperOverview, useSuperProject } from '@/hooks/use-super-overview';
import { SUPER_PROJECTS_HREF } from '@/lib/super/super-overview';

/**
 * SUPER ADMIN CLIENT RECORD (L2) — one engagement, end to end (prototype
 * `ClientRecordScreen`, C-0109).
 *
 * A plain head: the client tile, the name with the stage pill, the admin, manager
 * and lead, with Documents beside the name. Every other action sits in one menu
 * (`ProjectActionsMenu`, which adds the project changes after these): the read-only "inspect as" links into the role
 * shells, the board resolution editor (P-112), Assign task and Escalate (G-20).
 * Under it underline tabs (R-11): Incorporation opens on the Gantt timeline
 * (R-21) over the phase rows, then registrations, obligations, documents, escalations
 * (the real feature behind the Overview's "Open esc."), notes, team (the only full list
 * of who is on this client) and audit. Step work stays in the firm shell. Fees stay off the record (owner decision).
 */
type TabKey = 'steps' | 'registrations' | 'filings' | 'documents' | 'escalations' | 'notes' | 'team' | 'activity';

export default function SuperProjectDetail() {
  const params = useParams();
  const id = typeof params.id === 'string' ? params.id : (params.id?.[0] ?? '');
  const query = useSuperProject(id);
  const detail = query.data?.detail ?? null;
  const missing = query.data?.missing ?? false;
  const [tab, setTab] = useState<TabKey>('steps');
  const staff = useSuperStaff();
  // The firm-wide list gives the assign dialog every manager's book size; it is the Overview's
  // cached read, so opening a record from the list costs nothing extra.
  const firm = useSuperOverview();
  const [assignOpen, setAssignOpen] = useState(false);
  const { engagements } = useApp();
  const router = useRouter();
  const [taskOpen, setTaskOpen] = useState(false);
  const [escalateOpen, setEscalateOpen] = useState(false);

  const seo = (
    <SEO
      title={`${detail?.summary.companyName ?? 'Project'} — VCFO Suite`}
      description="One engagement, end to end: journey, documents, compliance and activity."
      path={`${SUPER_PROJECTS_HREF}/${id}`}
    />
  );

  if (query.isPending) {
    return (
      <PageTransition>
        {seo}
        <RecordSkeleton />
      </PageTransition>
    );
  }

  if (missing) {
    return (
      <PageTransition>
        {seo}
        <EmptyState
          title="That client is not here"
          action={
            <Button asChild variant="outline" size="sm">
              <Link href={SUPER_PROJECTS_HREF}>Back to all clients</Link>
            </Button>
          }
        />
      </PageTransition>
    );
  }

  if (query.isError || !detail) {
    return (
      <PageTransition>
        {seo}
        <SuperPageError title="This client could not load" error={query.error} onRetry={() => void query.refetch()} />
      </PageTransition>
    );
  }

  const { summary } = detail;
  const currentIndex = summary.currentStep
    ? detail.journey.findIndex((step) => step.id === summary.currentStep?.id)
    : -1;
  const regSteps = detail.journey.filter((step) => step.phaseId === 'registration-phase-4');
  const adminName = staff.adminNameOf(summary.managerId);
  const inc = !summary.incorporated;
  // Steps are counted by the part the client is in: incorporation, then with post-incorporation.
  const [partA = 0, partB = 0, partC = 0] = summary.phases.map((phase) => phase.total);
  const incTotal = partA + partB;
  const preRegTotal = incTotal + partC;
  const cur = currentIndex >= 0 && currentIndex < preRegTotal ? currentIndex + 1 : null;
  const incDone = (summary.phases[0]?.done ?? 0) + (summary.phases[1]?.done ?? 0) + (summary.phases[2]?.done ?? 0);
  const firmRows = firm.data?.engagements ?? [];
  const assignRows = firmRows.some((row) => row.id === summary.id) ? firmRows : [summary, ...firmRows];

  // The project menu needs the full engagement; the firm list in context holds it.
  const menuEngagement = engagements.find((e) => e.id === summary.id) ?? null;
  const superItems = (
    <>
      <DropdownMenuItem onSelect={() => setAssignOpen(true)}>
        <Repeat aria-hidden />
        Reassign
      </DropdownMenuItem>
      <DropdownMenuItem asChild>
        <Link href={detail.enterAs.firm}>
          <ExternalLink aria-hidden />
          Firm view
        </Link>
      </DropdownMenuItem>
      <DropdownMenuItem asChild>
        <Link href={detail.enterAs.client}>
          <ExternalLink aria-hidden />
          Client portal
        </Link>
      </DropdownMenuItem>
      {/* P-112: the super admin's board resolution editor for this client. */}
      <DropdownMenuItem asChild>
        <Link href={`${SUPER_PROJECTS_HREF}/${encodeURIComponent(summary.id)}/board-resolution`}>
          <FileSignature aria-hidden />
          Board resolution
        </Link>
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => setTaskOpen(true)}>
        <ListPlus aria-hidden />
        Assign task
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => setEscalateOpen(true)}>
        <TriangleAlert aria-hidden />
        Escalate
      </DropdownMenuItem>
    </>
  );

  const tabs = [
    { key: 'steps', label: 'Incorporation', count: inc && cur ? `${cur}/${incTotal}` : `${incDone}/${preRegTotal}` },
    { key: 'registrations', label: 'Registrations', count: regSteps.length },
    { key: 'filings', label: 'Obligations', count: detail.filings.length },
    { key: 'documents', label: 'Documents', count: detail.documents.length },
    { key: 'escalations', label: 'Escalations' },
    { key: 'notes', label: 'Notes' },
    { key: 'team', label: 'Team', count: detail.team.length },
    { key: 'activity', label: 'Audit' },
  ];

  return (
    <PageTransition>
      {seo}

      <div className="flex flex-col gap-5">
        <header className="flex flex-col gap-4" aria-label={summary.companyName}>
          <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
            <ClientTile id={summary.id} name={summary.companyName} className="mt-1 hidden h-9 w-9 text-[12.5px] sm:inline-grid" />
            <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-1">
              <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[22px] font-medium tracking-[-0.01em] text-ink md:text-[28px]">
                <span className="min-w-0">{summary.companyName}</span>
                <AreaPill area={superStageWord(summary)} reg={summary.incorporated ? undefined : 'mca'} />
              </h1>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] text-ink-muted">
                {adminName ? (
                  <>
                    <span>
                      Admin <b className="font-medium text-ink-2">{adminName}</b>
                    </span>
                    <span aria-hidden>·</span>
                  </>
                ) : null}
                <span>
                  Manager <b className="font-medium text-ink-2">{summary.managerName ?? 'Unassigned'}</b>
                </span>
                <span aria-hidden>·</span>
                <span>
                  Project lead <b className="font-medium text-ink-2">{summary.leadName ?? 'No lead assigned'}</b>
                </span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={() => setTab('documents')}>
                Documents {detail.documents.length}
              </Button>
              <DownloadDocumentsButton engagementId={summary.id} />
              <RaiseEscalationButton
                engagementId={summary.id}
                companyName={summary.companyName}
                admins={staff.firmAdmins}
                open={escalateOpen}
                onOpenChange={setEscalateOpen}
              />
              {/* One button for every action on this client: the inspect links and super-admin
                  tools first, then the project changes every firm admin has. */}
              {menuEngagement ? (
                <ProjectActionsMenu
                  engagement={menuEngagement}
                  trigger="button"
                  extraItems={superItems}
                  onDeleted={() => router.push(SUPER_PROJECTS_HREF)}
                />
              ) : (
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="icon" aria-label="More actions">
                      <MoreVertical aria-hidden />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-[180px]">
                    {superItems}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>

        </header>

        <SpectrumTabs variant="underline" label="Client record" items={tabs} value={tab} onChange={(key) => setTab(key as TabKey)} />

        {tab === 'steps' ? (
          <div className="flex flex-col gap-5">
            <SuperProjectTimeline detail={detail} />
            <SuperProjectJourney detail={detail} />
          </div>
        ) : null}
        {tab === 'registrations' ? <SuperRegistrationsPanel detail={detail} /> : null}
        {tab === 'filings' ? <StaffClientFilings engagementId={summary.id} projectHref={`${SUPER_PROJECTS_HREF}/${id}`} /> : null}
        {tab === 'documents' ? <SuperProjectDocuments detail={detail} /> : null}
        {tab === 'escalations' ? <EscalationsPanel engagementId={summary.id} canResolve /> : null}
        {tab === 'notes' ? <EngagementNotesPanel engagementId={summary.id} /> : null}
        {tab === 'team' ? <StaffClientTeam engagementId={summary.id} projectHref={`${SUPER_PROJECTS_HREF}/${id}`} /> : null}
        {tab === 'activity' ? <SuperActivityPanel detail={detail} /> : null}
      </div>

      <AssignClientDialog open={assignOpen} onOpenChange={setAssignOpen} engagementId={summary.id} engagements={assignRows} staff={staff} />
      <AssignTaskDialog open={taskOpen} onOpenChange={setTaskOpen} engagementId={summary.id} engagements={assignRows} staff={staff} />
    </PageTransition>
  );
}

/** R-48: the record keeps its shape while it loads: head, tabs and two cards. */
function RecordSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-label="Loading the client">
      <span className="block h-[60px] w-2/3 animate-pulse rounded-md bg-surface-sunken" />
      <span className="block h-9 w-1/2 animate-pulse rounded-md bg-surface-sunken" />
      <span className="block h-[220px] animate-pulse rounded-md bg-surface-sunken" />
      <span className="block h-[320px] animate-pulse rounded-md bg-surface-sunken" />
    </div>
  );
}
