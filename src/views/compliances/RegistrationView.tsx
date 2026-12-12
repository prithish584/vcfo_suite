'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ArrowUpRight, BookOpen } from 'lucide-react';
import { PageTransition } from '@/components/shell/PageTransition';
import { SEO } from '@/components/SEO';
import { DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import { AvatarStack } from '@/components/ui/avatar-stack';
import type { StepState } from '@/components/ui/step-track';
import { EmptyState } from '@/components/ui/empty-state';
import { useApp } from '@/context/AppContext';
import { getChecklistStepTimelineLabel, getRegistrationPhases } from '@/data/checklist';
import { adminProjectPath, adminProjectStepPath, internEngagementPath, internEngagementStepPath } from '@/lib/projects/project-step-path';
import { registrationRule } from '@/data/registration-rules';
import { cn } from '@/lib/utils';
import type { ComplianceScope } from '@/views/compliances/compliance-scope';
import { daysUntil, isIdentifier } from '@/lib/compliance/spectrum-status';
import { HeadRing, WordChip } from '@/views/compliances/spectrum-parts';
import { KV } from '@/views/compliances/detail/detail-parts';
import { OwnerChip, type Owner } from '@/components/ui/spectrum-chip';
import { SpectrumTabs } from '@/components/ui/spectrum-tabs';
import { portalFor } from '@/components/client-portal/pages/incorporation/portals';
import { useComplianceStarts } from '@/components/compliances/use-compliance-records';
import { RecordNeedsCard } from '@/views/compliances/record-work';
import { RunOnPortalCard } from '@/views/compliances/RunOnPortalCard';
import { BeforeFilingCard } from '@/views/compliances/record-cards';
import { AssistCard } from '@/components/compliances/AssistParts';
import { AppliesLine, StaffSbcFieldsCard, StartsList } from '@/views/compliances/input-cards';
import { registrationChecklist } from '@/data/before-filing';
import { CertificateButton, RegistrationDatesDialog, renewalLine } from '@/views/compliances/registration-renewal';
import { useRegistrationFacts } from '@/hooks/use-registration-facts';
import { RegistrationDocuments } from '@/components/documents/record-documents';
import { useCardAgent } from '@/hooks/use-card-agent';
import { InfoButton } from '@/components/ui/info-button';
import { canRecordRegistrationTracker } from '@/lib/registrations/tracker-access';
import { GstRegistrationTracker, GstScheduleDates } from '@/components/compliances/GstRegistrationTracker';
import { GstApplicationCard } from '@/components/assist-profile/GstApplicationCard';
import { GST_STEP_ID, gstSchedule } from '@/lib/registrations/gst-tracker';
import { LUT_STEP_ID } from '@/lib/registrations/lut-tracker';
import { isIncorporated } from '@/lib/compliance/incorporation-state';
import { LutRegistrationTracker, LutScheduleDate } from '@/components/compliances/LutRegistrationTracker';
import { getItem } from '@/data/checklist';
import { todayIST } from '@/lib/compliance/filings';
import {
  parseRegistrationKey,
  regDateLabel,
  registrationRows,
  type RegistrationRow,
} from '@/views/compliances/registration-rows';

/** Three workflow stages (Client, SBC, authority) as ST5 marks. */
function stageMarks(row: RegistrationRow): StepState[] {
  if (row.word === 'Done') return ['done', 'done', 'done'];
  if (row.stage === 'approval') return ['done', 'done', 'now'];
  if (row.stage === 'filing') return ['done', 'now', 'next'];
  if (row.stage === 'collection' || row.word === 'Waiting') return ['now', 'next', 'next'];
  if (row.word === 'In progress') return ['done', 'now', 'next'];
  return ['next', 'next', 'next'];
}

/** The "Next:" line of the head: who moves next and what they do. */
function nextLine(row: RegistrationRow): { owner: Owner; label: string; text: string } | null {
  if (!row.owner) return null;
  if (row.owner === 'client') return { owner: 'client', label: 'Client', text: 'sends the documents' };
  if (row.owner === 'sbc') return { owner: 'sbc', label: 'SBC', text: 'checks the documents and files the application' };
  return { owner: row.owner, label: row.authority, text: 'reviews the application' };
}

/** Numbered steps of a registration with no tracker of its own: who, the step, and where it stands. */
function RegistrationSteps({ row, marks }: { row: RegistrationRow; marks: StepState[] }) {
  const granted: StepState = row.word === 'Done' ? 'done' : 'next';
  const steps: Array<{ title: string; who: string; mark: StepState }> = [
    { title: 'Send the documents', who: 'Client', mark: marks[0]! },
    { title: 'Check the documents and file the application', who: 'SBC', mark: marks[1]! },
    { title: 'Review the application', who: row.authority, mark: marks[2]! },
    { title: 'Grant the registration and issue the certificate', who: row.authority, mark: granted },
  ];
  const done = steps.filter((s) => s.mark === 'done').length;
  return (
    <DashSection title="Steps" meta={`${done} of ${steps.length} done`} bodyClassName="p-0">
      <ol>
        {steps.map((s, i) => {
          const late = s.mark === 'now' && row.word === 'Overdue';
          return (
            <li key={s.title} className="flex items-center gap-3 border-t border-line-soft px-4 py-2.5 first:border-t-0 md:px-5" data-step-state={s.mark}>
              <span
                className={cn(
                  'grid h-6 w-6 flex-none place-items-center rounded-full text-[12px] font-medium',
                  s.mark === 'done' ? 'bg-positive-soft text-positive' : s.mark === 'now' ? (late ? 'bg-warning-soft text-warning' : 'bg-brand-soft text-brand-text') : 'border-1.5 border-line-strong text-ink-muted',
                )}
                aria-hidden
              >
                {i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <b className={cn('block truncate text-[13.5px] font-medium', s.mark === 'next' ? 'text-ink-2' : 'text-ink')}>{s.title}</b>
                <span className="block truncate text-[12.5px] text-ink-muted">{s.who}</span>
              </span>
              <span className={cn('flex-none text-[12.5px] font-medium', s.mark === 'done' ? 'text-positive' : late ? 'text-warning' : s.mark === 'now' ? 'text-brand-text' : 'text-ink-faint')}>
                {s.mark === 'done' ? 'Done' : s.mark === 'now' ? (late ? 'Late' : 'Now') : 'Next'}
              </span>
            </li>
          );
        })}
      </ol>
    </DashSection>
  );
}

/**
 * REGISTRATION RECORD — one registration-phase step for one client (owner redesign, Dec 2026).
 *
 * The head carries the progress ring, the form, the authority, the status, the due line and the
 * "Next:" line (who moves next). Two tabs under it:
 *  - Work: "What is needed" (every document and detail, have and missing, with the one Ask client
 *    button at its end), the Steps (the GST and LUT trackers, or four numbered steps), the checks
 *    before filing, VCFO Assist and the values SBC records.
 *  - Files: every document of the registration, each file and version.
 * The rail is one About card: number, dates, renewal, why it applies, what it starts, the people
 * and the links (SOP, official portal). No number is ever made up.
 *
 * The number, the date of registration, the certificate and the renewal dates come from the
 * scoped `GET /api/registrations?engagementId=` read (G-05), which reads only the workbook's
 * non-secret cells. Staff set the issue date, expiry and renewal period in the Renewal dates
 * dialog (audited).
 */
export function RegistrationView({
  shellBase,
  scope,
  recordKey,
}: {
  shellBase: string;
  scope: ComplianceScope;
  recordKey: string;
}) {
  const now = useMemo(() => new Date(), []);
  const { getStateForEngagement, refreshEngagementChecklist, internOptions, teamMembers, role } = useApp();
  // The GST and LUT trackers: the project lead records, the manager and the admins read.
  const recordsTracker = canRecordRegistrationTracker(role);
  const parsed = parseRegistrationKey(recordKey);
  const engagement = parsed ? scope.engagements.find((e) => e.id === parsed.engagementId) : undefined;
  const item = parsed ? getRegistrationPhases().flatMap((p) => p.items).find((i) => i.id === parsed.itemId) : undefined;
  const engagementId = engagement?.id;

  // The list reads the slim checklist index; the record loads the full answers once.
  useEffect(() => {
    if (engagementId) void refreshEngagementChecklist(engagementId);
  }, [engagementId, refreshEngagementChecklist]);

  const rows = useMemo(
    () => (engagement ? registrationRows([engagement], getStateForEngagement, now) : []),
    [engagement, getStateForEngagement, now],
  );
  const row = item ? rows.find((r) => r.item.id === item.id) : undefined;
  const factsQ = useRegistrationFacts({ engagementId, enabled: Boolean(engagementId) });
  const facts = engagementId && item ? factsQ.data?.[engagementId]?.[item.id] : undefined;
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState<'work' | 'files'>('work');
  const pathname = usePathname();
  // Inside a client's record the way back is that client's Registrations tab, never the firm list.
  const backHref = scope.lockedClient ? `${pathname}?tab=registrations` : `${shellBase}/registrations`;
  // The card robot beside Ask VCFO (staff shell only; nothing for a registration that is not needed).
  useCardAgent({ engagementId, stepId: row && row.word !== 'Not needed' ? item?.id : null });

  if (!engagement || !item || !row) {
    return (
      <EmptyState
        title="This registration is not in your clients"
        action={
          <Button size="sm" variant="secondary" asChild>
            <Link href={backHref}>Open registrations</Link>
          </Button>
        }
      />
    );
  }

  const people = [...teamMembers, ...internOptions];
  const nameOf = (id: string | undefined) => (id ? people.find((p) => p.id === id)?.name : undefined);
  const lead = nameOf(engagement.internId);
  const number = facts?.number ?? row.number ?? null;
  const renewal = renewalLine(facts, now);
  const date = regDateLabel(row, now);
  const stepHref =
    shellBase === '/app/lead'
      ? internEngagementStepPath(engagement, item)
      : adminProjectStepPath(engagement, item, shellBase === '/app/manager' ? '/app/manager' : '/app/admin');
  const marks = stageMarks(row);
  // GST registration runs on its own tracker: dates from the firm calendar, milestones from the portal.
  const isGst = item.id === GST_STEP_ID && row.word !== 'Not needed';
  // Before the Certificate of Incorporation the GST day is never shown as scheduled or due.
  const incorporated = isIncorporated(engagement, getStateForEngagement(engagement) ?? null);
  const gstDates = isGst ? gstSchedule({ schedule: engagement.schedule, incorporationDate: engagement.incorporationDate, rule: item.deadline, incorporated }) : null;
  // The LUT runs on its own tracker and is filed on the GST registration day.
  const isLut = item.id === LUT_STEP_ID && row.word !== 'Not needed';
  const lutDay = isLut ? gstSchedule({ schedule: engagement.schedule, incorporationDate: engagement.incorporationDate, rule: getItem(GST_STEP_ID)!.deadline, incorporated }) : null;
  const stagesDone = marks.filter((m) => m === 'done').length;
  const lateDays = row.word === 'Overdue' && row.dueDate ? -(daysUntil(row.dueDate, now) ?? 0) : 0;
  const kbHref = `${shellBase}/knowledge-bank?q=${encodeURIComponent(row.name)}`;
  // The project's Questionnaire tab, opened on the first question that decides this registration.
  const firstQuestion = registrationRule(item.id)?.questions?.[0];
  const questionnaireHref = `${
    shellBase === '/app/lead'
      ? internEngagementPath(engagement)
      : adminProjectPath(engagement, shellBase === '/app/manager' ? '/app/manager' : '/app/admin')
  }?tab=questionnaire${firstQuestion ? `&q=${encodeURIComponent(firstQuestion)}` : ''}`;
  const contact = engagement.clientDisplayName?.trim();
  const manager = engagement.managerId ? nameOf(engagement.managerId) : undefined;
  const onIt = [contact, lead, manager].filter(Boolean) as string[];
  const next = nextLine(row);
  const notNeeded = row.word === 'Not needed';
  const portal = portalFor(item);
  const needsSubject = { kind: 'registration' as const, stepId: item.id, infoRequired: item.infoRequired };

  return (
    <PageTransition>
      <SEO title={`${row.name} · ${engagement.companyName} — VCFO Suite`} description={`${row.name} for ${engagement.companyName}.`} path={`${shellBase}/registrations/${recordKey}`} />
      <div className="reg-soft grid grid-cols-[minmax(0,1fr)] gap-4">
        {/* The head: ring, form and authority, status, due line, people, and who moves next. */}
        <header className="grid gap-2.5" aria-label="Registration">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <div className="flex min-w-0 flex-[1_1_320px] items-center gap-3.5">
              {notNeeded ? null : (
                <HeadRing done={stagesDone} total={marks.length} lateDays={lateDays} label={`${stagesDone} of ${marks.length} stages done`} />
              )}
              <div className="min-w-0">
                <h1 className="sr-only">
                  {row.name} · {engagement.companyName}
                </h1>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] text-ink-muted">
                  {row.form ? <span className="font-mono text-[13px] text-ink-2">{row.form}</span> : null}
                  {row.form ? <span aria-hidden>·</span> : null}
                  <span>
                    {row.authority} · {row.category}
                  </span>
                  {row.word === 'Not needed' ? <span className="font-normal">· Not needed</span> : <WordChip word={row.word} />}
                </p>
                {notNeeded ? null : (
                  <p className={cn('mt-0.5 text-[13px]', date.className ?? 'text-ink-muted')}>
                    {row.word === 'Done' ? `Done on ${date.text}` : `Due ${date.text}`}
                  </p>
                )}
              </div>
            </div>
            {gstDates ? <GstScheduleDates schedule={gstDates} /> : null}
            {lutDay ? <LutScheduleDate gstDay={lutDay} /> : null}
            {onIt.length ? <AvatarStack people={onIt} size={30} label={`People on it: ${onIt.join(', ')}`} /> : null}
            <CertificateButton facts={facts} engagementId={engagement.id} size="default" />
            <Button variant="outline" asChild>
              <Link href={stepHref}>
                Open step
                <ArrowRight aria-hidden />
              </Link>
            </Button>
          </div>
          {next ? (
            <p className="flex flex-wrap items-center gap-2 text-[13.5px] text-ink-2" data-next-line>
              <span className="text-ink-muted">Next:</span>
              <OwnerChip owner={next.owner} label={next.label} />
              <span>{next.text}</span>
            </p>
          ) : null}
        </header>

        <SpectrumTabs
          variant="underline"
          label="Registration views"
          items={[
            { key: 'work', label: 'Work' },
            { key: 'files', label: 'Files' },
          ]}
          value={tab}
          onChange={(k) => setTab(k === 'files' ? 'files' : 'work')}
        />

        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="grid min-w-0 gap-4">
            {tab === 'files' ? (
              /* Every document of the registration: certificate, each file and version, the client's files. */
              <RegistrationDocuments stepId={item.id} engagementId={engagement.id} />
            ) : (
              <>
                {/* 1. What is needed: documents and details, have and missing, and the one Ask client button. */}
                {notNeeded ? null : (
                  <RecordNeedsCard engagementId={engagement.id} subject={needsSubject} subjectName={row.name} clientName={engagement.companyName} />
                )}

                {/* Plan A (Dec 2026): the Firm OS agent fills the real portal in the live browser; a person does
                    the sign-in, captcha, OTP, Aadhaar, signing, payment and Submit. Shows only where Firm OS has an agent. */}
                {notNeeded || row.word === 'Done' ? null : (
                  <RunOnPortalCard engagementId={engagement.id} subject={{ kind: 'registration', stepId: item.id }} />
                )}

                {/* 2. Steps: the GST and LUT trackers keep their own milestones; the rest show four steps. */}
                {gstDates ? (
                  <GstRegistrationTracker
                    engagementId={engagement.id}
                    schedule={gstDates}
                    canEdit={recordsTracker}
                    audience="firm"
                    today={todayIST()}
                    certificate={<CertificateButton facts={facts} engagementId={engagement.id} size="sm" />}
                  />
                ) : lutDay ? (
                  <LutRegistrationTracker engagementId={engagement.id} gstDay={lutDay} canEdit={recordsTracker} audience="firm" today={todayIST()} />
                ) : notNeeded ? null : (
                  <RegistrationSteps row={row} marks={marks} />
                )}

                {notNeeded ? null : (
                  <BeforeFilingCard engagementId={engagement.id} kind="registration" subjectKey={item.id} lines={registrationChecklist(row.category)} />
                )}

                {/* S-809: VCFO Assist on the registration's portal form. Not on GST: firm policy SBC-STD-AI-02
                    keeps agents off statutory portals (browser block-list); a person files in their own session. */}
                {notNeeded || isGst || isLut ? null : (
                  <AssistCard
                    engagementId={engagement.id}
                    kind="registration"
                    subjectKey={item.id}
                    portal={`${row.authority}`}
                    form={row.form || item.forms[0] || null}
                    mayStart={row.word !== 'Done'}
                  />
                )}

                {/* GST REG-01 through VCFO Assist (owner brief, 25 Nov 2026): the tool is filled first, then the
                    extension fills the portal; the person signs in, types the OTPs and submits (SBC-STD-AI-02). */}
                {isGst ? <GstApplicationCard engagementId={engagement.id} /> : null}

                {/* S-811: the values SBC records on the registration. */}
                {isGst || isLut ? null : <StaffSbcFieldsCard engagementId={engagement.id} kind="registration" subjectKey={item.id} />}
              </>
            )}
          </div>

          {/* The rail: one About card. */}
          <DashSection
            title="About"
            right={
              <InfoButton title={`About ${row.name}`} label={`About ${row.name}: explanation`}>
                {item.notes ? <p>{item.notes}</p> : null}
                <p className="text-ink-muted">{getChecklistStepTimelineLabel(item)}</p>
                {item.forms.length ? <p className="text-ink-muted">Forms: {item.forms.join(', ')}</p> : null}
              </InfoButton>
            }
            flush
          >
            <KV k="Number">
              <span className={cn(number && isIdentifier(number) ? 'font-mono text-[13.5px]' : !number && 'text-ink-faint')}>{number ?? '-'}</span>
            </KV>
            <KV k={row.word === 'Done' ? 'Done on' : 'Expected'}>
              <span className={date.className}>{date.text}</span>
            </KV>
            <KV
              k="Renewal"
              sub={
                <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
                  Edit
                </Button>
              }
            >
              <span className={cn(!renewal && 'text-ink-faint')}>{renewal ?? 'No expiry recorded'}</span>
            </KV>
            <KV k={notNeeded ? 'Not needed' : 'Applies because'}>
              <AppliesLine engagementId={engagement.id} stepId={item.id} companyName={engagement.companyName} notNeeded={notNeeded} questionnaireHref={questionnaireHref} />
            </KV>
            <StartsRow
              engagementId={engagement.id}
              stepId={item.id}
              obligationsBase={`${shellBase}/compliances/obligations`}
              hrefOf={scope.lockedClient ? () => `${pathname}?tab=compliances` : undefined}
            />
            {lead || manager ? (
              <KV k="People">
                <span className="text-[13.5px] text-ink-2">{[lead ? `${lead} (lead)` : null, manager ? `${manager} (manager)` : null].filter(Boolean).join(' · ')}</span>
              </KV>
            ) : null}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line-soft px-4 py-3 md:px-5">
              <Link href={kbHref} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-brand-text hover:underline">
                <BookOpen className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden />
                SOP in the knowledge bank
              </Link>
              {portal ? (
                <a
                  href={portal.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-text hover:underline"
                  title={`Official portal · ${portal.form}`}
                >
                  Official portal
                  <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden />
                </a>
              ) : null}
            </div>
          </DashSection>
        </div>
      </div>
      <RegistrationDatesDialog
        open={editing}
        onOpenChange={setEditing}
        engagementId={engagement.id}
        stepId={item.id}
        title={`${row.name} · ${engagement.companyName}`}
        facts={facts}
      />
    </PageTransition>
  );
}

/** "What it starts" as one row of the About card; nothing when the registration starts nothing. */
function StartsRow(props: { engagementId: string; stepId: string; obligationsBase: string; hrefOf?: (obligationId: string) => string }) {
  const q = useComplianceStarts(props.engagementId);
  if (!q.data?.byStep[props.stepId]?.starts.length) return null;
  return (
    <KV k="What it starts">
      <StartsList {...props} />
    </KV>
  );
}
