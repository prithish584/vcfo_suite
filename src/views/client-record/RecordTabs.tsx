'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { SpectrumTabs } from '@/components/ui/spectrum-tabs';
import { EngagementNotesPanel } from '@/components/notes/EngagementNotesPanel';
import { useEngagementNotes } from '@/components/notes/use-engagement-notes';
import { useApp } from '@/context/AppContext';
import type { Engagement } from '@/data/engagements';
import { ComplianceCalendarView } from '@/views/compliances/ComplianceCalendarView';
import { ObligationsView } from '@/views/compliances/ObligationsView';
import { PlannedCompliances } from '@/views/compliances/PlannedCompliances';
import { RegistrationsView } from '@/views/compliances/RegistrationsView';
import { RegistrationView } from '@/views/compliances/RegistrationView';
import { TaskDetailView } from '@/views/compliances/TaskDetailView';
import { MeetingPage } from '@/views/board-meetings/MeetingPage';
import { useRegister } from '@/views/compliances/use-register';
import { lockedClientOf, preIncorporationIdsOf, RECORD_ITEM_PARAMS, type ComplianceScope } from '@/views/compliances/compliance-scope';
import { registrationRows } from '@/views/compliances/registration-rows';
import { PlannedDirectors, PlannedDocuments, PlannedRegistrations } from '@/views/client-record/PlannedTabs';
import { useRecordDocuments } from '@/views/client-record/RecordDocuments';
import { RecordVaultExplorer } from '@/views/vault/DocumentVaultPage';
import { DirectorsPanel } from '@/views/board-meetings/DirectorsPanel';
import { StaffClientTeam } from '@/components/client-portal/pages/team';
import { StaffClientFilings } from '@/components/client-portal/pages/compliances';
import { StatDetailView } from '@/views/compliances/StatDetailView';
import { SharepointFolderControl } from '@/components/incorporation/SharepointFolderControl';
import { ProgressEmailCcSection } from '@/components/incorporation/ProgressEmailCcSection';
import { RecordBranches } from '@/views/client-record/RecordBranches';
import { RecordScope } from '@/views/client-record/RecordScope';
import { questionnaireProgress, type QuestionnaireAnswers } from '@/data/compliance-questionnaire';

/**
 * CLIENT RECORD TABS (G-19, owner taste pass 4 Dec 2026): the staff record of one client switches
 * in place between its incorporation steps (the first tab), Registrations, Compliances, Scope (what
 * applies to the client: the compliance questionnaire and a switch for every registration and
 * compliance, `RecordScope.tsx`), Filings
 * (the client's own Filings page, `StaffClientFilings`), Calendar, Directors, Documents, Team,
 * Notes and Settings (SharePoint folder and progress email CC). The record holds these, so the
 * sidebar does not repeat them.
 *
 * The open tab is `?tab=`; with no parameter the record opens on the last tab this person used.
 */

export type RecordTabKey =
  | 'overview'
  | 'registrations'
  | 'compliances'
  | 'scope'
  | 'branches'
  | 'filings'
  | 'calendar'
  | 'directors'
  | 'documents'
  | 'team'
  | 'notes'
  | 'settings';
const TABS: RecordTabKey[] = ['overview', 'registrations', 'compliances', 'scope', 'branches', 'filings', 'calendar', 'directors', 'documents', 'team', 'notes', 'settings'];
/** Older links: `?tab=obligations` opens Compliances and `?tab=questionnaire` opens Scope. */
const TAB_ALIAS: Record<string, RecordTabKey> = { obligations: 'compliances', questionnaire: 'scope' };

function parseTab(raw: string | null | undefined): RecordTabKey | null {
  if (!raw) return null;
  const key = TAB_ALIAS[raw] ?? raw;
  return TABS.includes(key as RecordTabKey) ? (key as RecordTabKey) : null;
}

/** A copy of the record's query with the open item (`item`, `task`, `meeting`, `mtab`) removed. */
function withoutRecordItem(params: { toString(): string }): URLSearchParams {
  const next = new URLSearchParams(params.toString());
  for (const key of RECORD_ITEM_PARAMS) next.delete(key);
  return next;
}

/** Browser key for the last record tab a person opened (owner taste pass: remember where I was). */
function lastTabKey(userId: string | undefined): string {
  return `vcfo.recordTab.${userId ?? 'anon'}`;
}

/**
 * The open record tab: `?tab=` when the link names one, else the last tab this person opened on
 * any record (kept in the browser), else the first tab.
 */
export function useRecordTab(): [RecordTabKey, (key: RecordTabKey) => void] {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useApp();
  const fromUrl = parseTab(params.get('tab'));
  const [remembered, setRemembered] = useState<RecordTabKey | null>(null);
  useEffect(() => {
    try {
      setRemembered(parseTab(window.localStorage.getItem(lastTabKey(user?.id))));
    } catch {
      setRemembered(null);
    }
  }, [user?.id]);
  const tab: RecordTabKey = fromUrl ?? (params.has('tab') ? 'overview' : remembered ?? 'overview');
  const setTab = useCallback(
    (key: RecordTabKey) => {
      try {
        window.localStorage.setItem(lastTabKey(user?.id), key);
      } catch {
        /* Private mode: the tab is simply not remembered. */
      }
      setRemembered(key);
      const next = withoutRecordItem(params);
      if (key === 'overview') next.delete('tab');
      else next.set('tab', key);
      // `?q=` marks one questionnaire question; it only means something on the Scope tab.
      if (key !== 'scope') next.delete('q');
      const q = next.toString();
      router.replace(`${pathname}${q ? `?${q}` : ''}`, { scroll: false });
    },
    [params, pathname, router, user?.id],
  );
  return [tab, setTab];
}

export function RecordTabBar({
  engagement,
  value,
  onChange,
  overviewLabel = 'Incorporation',
  overviewCount,
  className,
}: {
  engagement: Engagement;
  value: RecordTabKey;
  onChange: (key: RecordTabKey) => void;
  overviewLabel?: string;
  overviewCount?: string | number;
  className?: string;
}) {
  const { user, getStateForEngagement } = useApp();
  const notes = useEngagementNotes(engagement.id);
  const docs = useRecordDocuments(engagement.id);
  const register = useRegister(useMemo(() => new Date(), []));
  const obligationCount = register.rows.filter((r) => r.engagementId === engagement.id).length;
  // A lead counts only their own and the shared registrations, as the tab lists them.
  const role = user?.role;
  const myInternId = user?.internId;
  const myUserId = user?.id;
  const regCount = useMemo(() => {
    const lead = role === 'intern' ? { internId: myInternId, userId: myUserId } : null;
    const rows = registrationRows([engagement], getStateForEngagement, new Date(), lead);
    return rows.filter((r) => r.word !== 'Not needed').length;
  }, [engagement, getStateForEngagement, role, myInternId, myUserId]);

  const questionnaire = questionnaireProgress((engagement.complianceQuestionnaire ?? {}) as QuestionnaireAnswers);
  // Unanswered questions while the questionnaire is open; otherwise how many items are turned off.
  const scopeOff =
    (engagement.scopeOff?.registrations.length ?? 0) + (engagement.scopeOff?.steps?.length ?? 0) + (engagement.scopeOff?.services.length ?? 0);
  const scopeCount = questionnaire.answered < questionnaire.total ? `${questionnaire.answered}/${questionnaire.total}` : scopeOff ? `${scopeOff} off` : undefined;

  return (
    <SpectrumTabs
      variant="underline"
      label="Record views"
      className={className}
      items={[
        { key: 'overview', label: overviewLabel, count: overviewCount },
        { key: 'registrations', label: 'Registrations', count: regCount || undefined },
        { key: 'compliances', label: 'Compliances', count: obligationCount || undefined },
        { key: 'scope', label: 'Scope', count: scopeCount },
        { key: 'branches', label: 'Branches' },
        { key: 'filings', label: 'Filings' },
        { key: 'calendar', label: 'Calendar' },
        { key: 'directors', label: 'Directors' },
        { key: 'documents', label: 'Documents', count: docs.data?.length || undefined },
        { key: 'team', label: 'Team' },
        { key: 'notes', label: 'Notes', count: notes.data?.length || undefined },
        { key: 'settings', label: 'Settings' },
      ]}
      value={value}
      onChange={(k) => onChange(k as RecordTabKey)}
    />
  );
}

/** The body of a non-overview tab. `shellBase` is `/app/admin`, `/app/manager` or `/app/lead`. */
export function RecordTabPanel({ tab, engagement, shellBase }: { tab: Exclude<RecordTabKey, 'overview'>; engagement: Engagement; shellBase: string }) {
  const { getStateForEngagement } = useApp();
  const pathname = usePathname();
  const scope = useMemo<ComplianceScope>(
    () => ({ audience: 'staff', lockedClient: lockedClientOf(engagement), engagements: [engagement], preIncorporationIds: preIncorporationIdsOf([engagement], getStateForEngagement) }),
    [engagement, getStateForEngagement],
  );
  if (tab === 'registrations') return <RecordRegistrations engagement={engagement} shellBase={shellBase} scope={scope} />;
  if (tab === 'compliances') return <RecordCompliances engagement={engagement} shellBase={shellBase} scope={scope} />;
  if (tab === 'scope') return <RecordScope engagement={engagement} />;
  if (tab === 'branches') return <RecordBranches engagement={engagement} />;
  if (tab === 'filings') return <StaffClientFilings engagementId={engagement.id} projectHref={pathname} />;
  if (tab === 'calendar') return <ComplianceCalendarView basePath={`${shellBase}/compliances`} scope={scope} embedded />;
  const planned = scope.preIncorporationIds.has(engagement.id);
  if (tab === 'directors' && planned) return <PlannedDirectors engagement={engagement} />;
  if (tab === 'documents' && planned) return <PlannedDocuments engagement={engagement} />;
  if (tab === 'directors') return <DirectorsPanel engagementId={engagement.id} compliancesBase={`${shellBase === '/app/super' ? '/app/admin' : shellBase}/compliances`} />;
  if (tab === 'documents') return <RecordVaultExplorer engagementId={engagement.id} />;
  if (tab === 'team') return <StaffClientTeam engagementId={engagement.id} projectHref={pathname} />;
  if (tab === 'settings') return <RecordSettings engagementId={engagement.id} />;
  return <EngagementNotesPanel engagementId={engagement.id} />;
}

/** "Back to the list" for an item opened in place inside the record; drops every item parameter. */
function RecordBack({ label }: { label: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const back = () => {
    const next = withoutRecordItem(params);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };
  return (
    <button type="button" onClick={back} className="inline-flex w-fit items-center gap-1 text-[13px] text-ink-muted hover:text-ink">
      <ChevronLeft className="h-4 w-4" aria-hidden />
      {label}
    </button>
  );
}

/**
 * The Registrations tab for this client. `?item=<engagementId>~<stepId>` (from a box, a row or a
 * grid cell) opens that one registration in place, with a way back to the list.
 */
function RecordRegistrations({ engagement, shellBase, scope }: { engagement: Engagement; shellBase: string; scope: ComplianceScope }) {
  const recordKey = useSearchParams().get('item');
  if (!recordKey && scope.preIncorporationIds.has(engagement.id)) return <PlannedRegistrations engagement={engagement} />;
  if (!recordKey) return <RegistrationsView shellBase={shellBase} scope={scope} embedded />;
  return (
    <div className="grid gap-3">
      <RecordBack label={`All registrations of ${engagement.companyName}`} />
      <RegistrationView shellBase={shellBase} scope={scope} recordKey={recordKey} />
    </div>
  );
}

/**
 * The staff Compliances list for this client; before incorporation, the planned filings.
 * `?item=<obligationId>~<instanceId>` (from the calendar's hover card or a row) opens that one filing in
 * place, `?task=<id>` opens one non-statutory task and `?meeting=<id>` one board meeting (its own tab in
 * `?mtab=`), each with a way back to the list.
 */
function RecordCompliances({ engagement, shellBase, scope }: { engagement: Engagement; shellBase: string; scope: ComplianceScope }) {
  const params = useSearchParams();
  const basePath = `${shellBase === '/app/super' ? '/app/admin' : shellBase}/compliances`;
  const [obligationId, instanceId] = (params.get('item') ?? '').split('~');
  const taskId = params.get('task');
  const meetingId = params.get('meeting');
  if (meetingId) {
    return (
      <div className="grid gap-3">
        <RecordBack label={`All compliances of ${engagement.companyName}`} />
        <MeetingPage basePath={basePath} meetingId={meetingId} scope={scope} />
      </div>
    );
  }
  if (taskId) {
    return (
      <div className="grid gap-3">
        <RecordBack label={`All compliances of ${engagement.companyName}`} />
        <TaskDetailView basePath={basePath} taskId={taskId} scope={scope} />
      </div>
    );
  }
  if (obligationId && instanceId) {
    return (
      <div className="grid gap-3">
        <RecordBack label={`All compliances of ${engagement.companyName}`} />
        <StatDetailView basePath={basePath} obligationId={obligationId} instanceId={instanceId} scope={scope} />
      </div>
    );
  }
  // Before the certificate the tab lists the filings the company will owe, not an empty register.
  if (scope.preIncorporationIds.has(engagement.id)) return <PlannedCompliances engagement={engagement} />;
  return <ObligationsView basePath={`${shellBase}/compliances`} scope={scope} embedded />;
}

/** Record settings: the SharePoint folder and the progress email CC, moved out of the record head. */
function RecordSettings({ engagementId }: { engagementId: string }) {
  return (
    <div className="grid max-w-2xl gap-4">
      <section className="surface grid gap-2 p-4">
        <h2 className="text-[14px] font-medium text-ink">SharePoint folder</h2>
        <SharepointFolderControl engagementId={engagementId} />
      </section>
      <section className="surface grid gap-2 p-4">
        <h2 className="text-[14px] font-medium text-ink">Progress email CC</h2>
        <ProgressEmailCcSection engagementId={engagementId} variant="inline" />
      </section>
    </div>
  );
}
