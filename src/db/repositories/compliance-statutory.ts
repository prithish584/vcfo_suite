import 'server-only';
import { and, desc, eq, lt } from 'drizzle-orm';
import { db } from '@/db/client';
import {
  complianceInstanceDetails,
  complianceClientApprovalRules,
  complianceInstanceWorkflow,
  complianceInstances,
  complianceObligations,
} from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { isFirmWideAdmin } from '@/lib/auth';
import { appEngagementId } from '@/lib/projects/legacy-engagement-ids';
import { assertEngagementAccess } from '@/db/repositories/engagements';
import type { EngagementDbRow } from '@/db/repositories/engagements';
import { confirmPending, getActivityRow, systemEnsureActivitiesSeeded, toActivityDto, type ActivityDto } from '@/db/repositories/compliance-activities';
import { getSubjectInputs, type SubjectInputsDto } from '@/db/repositories/compliance-inputs';
import { listFilingProofs, upsertFilingDetails, type FilingProof } from '@/db/repositories/client-compliances';
import { listFilingEvents, recordFilingEvent } from '@/db/repositories/filing-events';
import { listChecklistTicks, type ChecklistTick } from '@/db/repositories/compliance-checklist-checks';
import { listAssistRuns } from '@/db/repositories/assist-runs';
import { createNotificationsForUsers } from '@/db/repositories/notifications';
import { remindersFor } from '@/db/repositories/compliance-tasks/reminder-state';
import {
  ComplianceTaskError,
  READERS,
  STAFF,
  UUID,
  canManage,
  engagementReviewerId,
  forbidden,
  isActiveStaff,
  notFound,
  peopleById,
  personOf,
  statutoryHref,
  today,
  type Person,
} from '@/db/repositories/compliance-tasks/shared';
import {
  NOTIFY_DAYS_BY_FREQUENCY,
} from '@/data/compliance-activities';
import {
  SENT_BACK_EVENT_LABEL,
  STAGE_LABEL,
  daysBetweenIso,
  isInternalSendBackLabel,
  isStage,
  reminderBlockers,
  stageFromRegister,
  stageForViewer,
  statusWord,
  statutoryStageLabel,
  statutorySteps,
  type ReminderRowOut,
  type Stage,
  type StatusWord,
  type StepOut,
} from '@/lib/compliance-tasks/model';
import { titleWithPeriod } from '@/lib/compliance/period-title';
import {
  approveTransition,
  chainLabel,
  chainLevel,
  chainStateOf,
  currentStep,
  isAdminRoute,
  mayDecide,
  maySendFiling,
  maySubmit,
  nextActorLabel,
  sendBackTransition,
  submitStep,
  type AdminRoute,
  type ChainState,
  type ReviewStep,
} from '@/lib/compliance-tasks/approval-chain';
import { resolveEngagementRecipients } from '@/db/repositories/engagement-recipients';
import { FilingStatusError, markFilingFiled, sendFilingForCheck } from '@/db/repositories/filing-status';

/**
 * COMPLIANCE STATUTORY — the statutory detail page (D-1 to D-4) and its workflow.
 *
 * One statutory item is one `compliance_instances` row. Its stage and reviewer live in the side
 * table `compliance_instance_workflow`; everything else on the page is read from the parts that
 * already exist (inputs, details, proofs, filing events, Before filing ticks, Assist runs).
 *
 * >>> ACCESS CONTROL (Path A) <<<
 *   read  — staff on engagements `assertEngagementAccess` allows; the client on its own
 *           engagement. A client never gets the reviewer, the review note, the `confirm` point,
 *           escalation reminders, the Before filing ticks or Assist runs (D-4).
 *   write — the approval chain (owner, 16 Dec 2026; `src/lib/compliance-tasks/approval-chain.ts`):
 *           Lead submits → Manager review → Admin approval (file direct, or send to the client)
 *           → Client approval → Lead files and sends the filing details → filing check → Filed.
 *           Who may act at each step is `mayDecide`. Nobody approves their own work, and a
 *           manager who passed step 2 cannot also pass step 3. Submit needs at least one proof.
 *           The client acts only at the client step (`clientReviewStatutory`). Assign and
 *           Not applicable: admin, super admin and manager. Filing itself stays on
 *           PATCH /api/filings/:id/status, which follows the same chain.
 *   An instance of another tenant reads as not found.
 */

type InstanceRow = typeof complianceInstances.$inferSelect;
type ObligationRow = typeof complianceObligations.$inferSelect;
type WorkflowRow = typeof complianceInstanceWorkflow.$inferSelect;

const iso = (d: Date | string | null | undefined): string | null => (d ? (d instanceof Date ? d.toISOString() : String(d)) : null);

const FREQ_TITLE: Record<string, string> = {
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  'half-yearly': 'Half-yearly',
  annual: 'Yearly',
  'one-time': 'One-time',
};

export interface StatutoryDetailDto {
  id: string;
  engagementId: string;
  companyName: string;
  obligationId: string;
  name: string;
  periodLabel: string | null;
  fyLabel: string | null;
  title: string;
  area: string;
  authority: string;
  frequency: string;
  periodStart: string | null;
  periodEnd: string | null;
  dueDate: string;
  filedOn: string | null;
  window: { from: string; to: string } | null;
  visibility: 'both';
  stage: Stage;
  stageLabel: string;
  word: StatusWord;
  daysToDue: number;
  owner: Person;
  reviewer: Person;
  primaryAction: 'submit' | 'approve' | 'upload' | 'client-approve' | 'send-filing' | null;
  /** Where the filing stands in the approval chain. A client gets only `label` and `step` when it is theirs. */
  chain: StatutoryChainDto;
  activity: ActivityDto | null;
  clientInputs: SubjectInputsDto | null;
  filledBySbc: {
    fields: Array<{ key: string; label: string; value: string | null }>;
    acknowledgementNo: string | null;
    amountPaid: string | null;
    filedBy: string | null;
    dataReceivedOn: string | null;
    preparingSince: string | null;
    approvedOn: string | null;
    locked: boolean;
  };
  proofs: FilingProof[];
  reminders: ReminderRowOut[];
  remindersBlockedBy: string[];
  rule: { dueRule: string; applies: string; penalty: string; note: string | null; confirm: string | null };
  history: Array<{ at: string; who: string | null; what: string; side: 'client' | 'sbc' }>;
  steps: StepOut[];
  checklist: ChecklistTick[];
  assistRuns: Array<{ id: string; form: string | null; state: string; reference: string | null; startedAt: string; finishedAt: string | null }>;
  previous: Array<{ id: string; periodLabel: string | null; dueDate: string; filedOn: string | null; late: boolean | null }>;
  reviewNote: string | null;
  can: {
    submit: boolean;
    approve: boolean;
    sendBack: boolean;
    assign: boolean;
    editReminders: boolean;
    upload: boolean;
    /** At the admin step: the admin picks file direct or send to the client. */
    chooseRoute: boolean;
    /** At the client step, for the client: approve or raise a query. */
    clientApprove: boolean;
    /** Approved: send the filing details (date and proof) for the filing check. */
    sendFiling: boolean;
  };
}

export interface StatutoryChainDto {
  step: 'prepare' | ReviewStep | 'to-file' | 'filed';
  /** The step in words ("Manager review"), or null outside a review step. */
  label: string | null;
  /** Who acts next ("Manager"), staff only. */
  nextActor: string | null;
  /** The admin's choice for this filing, once made. Staff only. */
  adminRoute: AdminRoute | null;
  /** The saved choice for this client and compliance (Q3), else `direct`. Staff only. */
  defaultRoute: AdminRoute;
  /** At the filing check: the filed date the lead gave. */
  filingOn: string | null;
  /** At the filing check: who sent the details. Staff only. */
  filingSentBy: string | null;
  /** The client's last query, for staff. */
  clientNote: string | null;
}

/** The instance, its obligation and engagement, if and only if the caller may read it. */
export async function scopedStatutory(
  ctx: AuthContext,
  instanceId: string,
): Promise<{ inst: InstanceRow; obligation: ObligationRow; engagement: EngagementDbRow; workflow: WorkflowRow | null }> {
  if (!READERS.has(ctx.role) || !UUID.test(instanceId)) throw notFound();
  const [row] = await db
    .select({ inst: complianceInstances, obligation: complianceObligations })
    .from(complianceInstances)
    .innerJoin(complianceObligations, eq(complianceObligations.id, complianceInstances.obligationId))
    .where(eq(complianceInstances.id, instanceId))
    .limit(1);
  if (!row) throw notFound();
  const access = await assertEngagementAccess(ctx, row.inst.engagementId);
  if (!access.ok) throw notFound();
  const [workflow] = await db.select().from(complianceInstanceWorkflow).where(eq(complianceInstanceWorkflow.instanceId, row.inst.id)).limit(1);
  return { inst: row.inst, obligation: row.obligation, engagement: access.row, workflow: workflow ?? null };
}

/** The stage: filed is always completed; else the workflow row; else from the register status. */
export function statutoryStage(inst: Pick<InstanceRow, 'status' | 'filedOn'>, workflow: Pick<WorkflowRow, 'stage'> | null): Stage {
  if (inst.filedOn || inst.status === 'filed') return 'completed';
  if (workflow && isStage(workflow.stage)) return workflow.stage;
  return stageFromRegister(inst.status, inst.filedOn);
}

/** The reminder lead time: the occurrence's own, else the activity's, else the frequency default. */
export function statutoryNotifyDays(
  workflow: Pick<WorkflowRow, 'notifyDays'> | null,
  activity: { notifyDays: number } | null,
  obligationFrequency: string,
): number {
  if (workflow?.notifyDays != null) return workflow.notifyDays;
  if (activity) return activity.notifyDays;
  const title = FREQ_TITLE[obligationFrequency] ?? 'One-time';
  return NOTIFY_DAYS_BY_FREQUENCY[title as keyof typeof NOTIFY_DAYS_BY_FREQUENCY] ?? 5;
}

/** DR-22 preparation date of a statutory item: the working window start, else the period end. */
export function statutoryPrepDate(inst: Pick<InstanceRow, 'windowFrom' | 'periodEnd'>): string | null {
  return inst.windowFrom ?? inst.periodEnd ?? null;
}

export async function getStatutoryDetail(ctx: AuthContext, instanceId: string): Promise<StatutoryDetailDto> {
  await systemEnsureActivitiesSeeded();
  const { inst, obligation, engagement, workflow } = await scopedStatutory(ctx, instanceId);
  return buildDetail(ctx, inst, obligation, engagement, workflow);
}

async function buildDetail(
  ctx: AuthContext,
  inst: InstanceRow,
  obligation: ObligationRow,
  engagement: EngagementDbRow,
  workflow: WorkflowRow | null,
): Promise<StatutoryDetailDto> {
  const day = today();
  const forClient = ctx.role === 'client';
  const staff = STAFF.has(ctx.role);
  const activityRow = obligation.activityId ? await getActivityRow(obligation.activityId) : null;
  const stage = statutoryStage(inst, workflow);
  const notifyDays = statutoryNotifyDays(workflow, activityRow, obligation.frequency);
  const reviewerId = workflow?.reviewerId ?? engagementReviewerId(engagement);

  const [details, inputs, proofs, events, ticks, runs, previousRows] = await Promise.all([
    db.select().from(complianceInstanceDetails).where(eq(complianceInstanceDetails.instanceId, inst.id)).limit(1),
    getSubjectInputs(ctx, { engagementId: inst.engagementId, kind: 'obligation', key: inst.id }).catch(() => null),
    listFilingProofs(ctx, inst.id).catch(() => [] as FilingProof[]),
    listFilingEvents(ctx, [inst.id]),
    staff ? listChecklistTicks(ctx, { engagementId: inst.engagementId, subjectKind: 'obligation', subjectKey: inst.id }).catch(() => []) : Promise.resolve([]),
    staff ? listAssistRuns(ctx, { engagementId: inst.engagementId, subjectKind: 'filing', subjectKey: inst.id }).catch(() => null) : Promise.resolve(null),
    db
      .select({ id: complianceInstances.id, periodLabel: complianceInstances.periodLabel, dueDate: complianceInstances.dueDate, filedOn: complianceInstances.filedOn })
      .from(complianceInstances)
      .where(
        and(
          eq(complianceInstances.engagementId, inst.engagementId),
          eq(complianceInstances.obligationId, inst.obligationId),
          lt(complianceInstances.dueDate, inst.dueDate),
        ),
      )
      .orderBy(desc(complianceInstances.dueDate))
      .limit(6),
  ]);
  const det = details[0] ?? null;
  const people = await peopleById([inst.ownerId, reviewerId, det?.filedBy, workflow?.submittedBy, workflow?.filingSentBy]);
  const nameOf = (id: string | null | undefined) => (id ? (people.get(id)?.name ?? null) : null);

  const blockedBy = reminderBlockers({
    engagementId: inst.engagementId,
    stage,
    ownerId: inst.ownerId,
    prepDate: statutoryPrepDate(inst),
    dueDate: inst.dueDate,
    confirmPending: confirmPending(activityRow),
  });
  const reminders = await remindersFor('statutory', inst.id, {
    dueDate: inst.dueDate,
    notifyDays,
    done: stage === 'completed',
    blocked: blockedBy.length > 0,
    forClient,
  });

  const docs = inputs?.docs ?? [];
  const ackProof = proofs.find((p) => p.kind === 'acknowledgement')?.fileName ?? null;
  const challanProof = proofs.find((p) => p.kind === 'challan')?.fileName ?? null;
  const steps = statutorySteps({
    stage,
    clientShort: engagement.companyName,
    owner: nameOf(inst.ownerId),
    reviewer: forClient ? null : nameOf(reviewerId),
    authority: obligation.authority,
    docsAsked: docs.length,
    docsAccepted: docs.filter((d) => d.status === 'Accepted').length,
    dataReceivedOn: det?.dataReceivedOn ?? null,
    preparingSince: det?.preparingSince ?? null,
    submittedAt: iso(workflow?.submittedAt),
    submittedBy: nameOf(workflow?.submittedBy),
    approvedOn: det?.approvedOn ?? null,
    filedOn: inst.filedOn ?? null,
    filedBy: nameOf(det?.filedBy),
    challan: challanProof,
    acknowledgementNo: det?.acknowledgementNo ?? null,
    ackProof,
  });

  const filed = Boolean(inst.filedOn) || stage === 'completed';
  const chain = chainStateOf({
    stage,
    workflow,
    approvedOn: det?.approvedOn ?? null,
    filed,
    reviewerId,
    filingSentByRole: workflow?.filingSentBy ? (people.get(workflow.filingSentBy)?.role ?? null) : null,
  });
  const at = currentStep(chain);
  const actor = { userId: ctx.userId, role: ctx.role };
  const mayReview = staff && (at === 'manager' || at === 'admin' || at === 'filing') && mayDecide(chain, actor);
  const mayClient = forClient && at === 'client';
  const maySend = staff && maySendFiling(chain, actor);
  const mayUp = staff && maySubmit(chain, actor) && stage !== 'not-applicable';
  const defaultRoute = staff && at === 'admin' ? await savedRoute(inst.engagementId, inst.obligationId) : 'direct';
  let primaryAction: StatutoryDetailDto['primaryAction'] = null;
  if (forClient) primaryAction = filed ? null : mayClient ? 'client-approve' : 'upload';
  else if (mayReview) primaryAction = 'approve';
  else if (maySend) primaryAction = 'send-filing';
  else if (staff && !filed && at !== 'manager' && at !== 'admin' && at !== 'filing' && at !== 'client') primaryAction = 'submit';
  const chainText = chainLabel(chain, forClient);

  const period = inst.periodLabel?.trim() || null;
  return {
    id: inst.id,
    engagementId: appEngagementId(inst.engagementId),
    companyName: engagement.companyName,
    obligationId: obligation.id,
    name: obligation.particular,
    periodLabel: period,
    fyLabel: inst.fyLabel ?? null,
    title: titleWithPeriod(obligation.particular, period),
    area: obligation.complianceArea,
    authority: obligation.authority,
    frequency: obligation.frequency,
    periodStart: inst.periodStart ?? null,
    periodEnd: inst.periodEnd ?? null,
    dueDate: inst.dueDate,
    filedOn: inst.filedOn ?? null,
    window: inst.windowFrom && inst.windowTo ? { from: inst.windowFrom, to: inst.windowTo } : null,
    visibility: 'both',
    // Q11: a client never sees that the filing was sent back inside the firm.
    stage: stageForViewer(stage, forClient),
    // A chain step reads as its step ("Admin approval"); after approval and before filing,
    // the label reads "Awaiting signatory" (PR #146).
    stageLabel: chainText ?? statutoryStageLabel(stageForViewer(stage, forClient), det?.approvedOn, filed),
    word: statusWord(stageForViewer(stage, forClient), inst.dueDate, notifyDays, day),
    daysToDue: daysBetweenIso(day, inst.dueDate),
    owner: personOf(people, inst.ownerId),
    reviewer: forClient ? null : personOf(people, reviewerId),
    primaryAction,
    chain: {
      step: forClient && at !== 'client' && at !== 'filed' ? 'prepare' : at,
      label: chainText,
      nextActor: forClient ? null : nextActorLabel(chain),
      adminRoute: forClient ? null : isAdminRoute(workflow?.adminRoute) ? workflow.adminRoute : null,
      defaultRoute,
      filingOn: at === 'filing' ? (workflow?.filingOn ?? null) : null,
      filingSentBy: forClient ? null : nameOf(workflow?.filingSentBy),
      clientNote: forClient ? null : (workflow?.clientNote ?? null),
    },
    activity: activityRow ? toActivityDto(activityRow, ctx.role) : null,
    clientInputs: inputs,
    filledBySbc: {
      fields: (inputs?.sbc ?? []).map((f) => ({ key: f.key, label: f.label, value: f.value ?? null })),
      acknowledgementNo: det?.acknowledgementNo ?? null,
      amountPaid: det?.amountPaid ?? null,
      filedBy: nameOf(det?.filedBy),
      dataReceivedOn: det?.dataReceivedOn ?? null,
      preparingSince: det?.preparingSince ?? null,
      approvedOn: det?.approvedOn ?? null,
      locked: Boolean(inst.filedOn),
    },
    proofs,
    reminders,
    remindersBlockedBy: forClient ? [] : blockedBy,
    rule: {
      dueRule: activityRow?.dueRule || dueRuleText(obligation),
      applies: activityRow?.applies || '',
      penalty: activityRow?.penalty || '',
      note: obligation.applicabilityNote ?? null,
      confirm: isFirmWideAdmin(ctx.role) && activityRow?.confirm && !activityRow.confirmedAt ? activityRow.confirm : null,
    },
    history: events
      .filter((e) => !forClient || !isInternalSendBackLabel(e.label))
      .map((e) => ({ at: e.at, who: e.actorName, what: e.label, side: e.side }))
      .sort((a, b) => (a.at < b.at ? 1 : -1)),
    steps,
    checklist: ticks,
    assistRuns: (runs ?? []).slice(0, 5).map((r) => ({ id: r.id, form: r.form, state: r.state, reference: r.reference, startedAt: r.startedAt, finishedAt: r.finishedAt })),
    previous: previousRows.map((p) => ({
      id: p.id,
      periodLabel: p.periodLabel?.trim() || null,
      dueDate: p.dueDate,
      filedOn: p.filedOn ?? null,
      late: p.filedOn ? p.filedOn > p.dueDate : null,
    })),
    reviewNote: forClient ? null : (workflow?.reviewNote ?? null),
    can: {
      submit: mayUp,
      approve: mayReview,
      sendBack: mayReview,
      assign: canManage(ctx.role),
      editReminders: canManage(ctx.role),
      upload: READERS.has(ctx.role) && stage !== 'completed',
      chooseRoute: mayReview && at === 'admin',
      clientApprove: mayClient,
      sendFiling: maySend,
    },
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The obligation's own rule as words, when it has no activity (GSTR-9, LLP Form 11 and Form 8). */
function dueRuleText(o: Pick<ObligationRow, 'dueRule' | 'applicabilityNote'>): string {
  const r = (o.dueRule ?? {}) as { kind?: string; day?: number; month?: number; days?: number };
  switch (r.kind) {
    case 'fixed-calendar-date':
      return typeof r.day === 'number' && typeof r.month === 'number' ? `${r.day} ${MONTHS[r.month] ?? ''}`.trim() : '';
    case 'nth-day-next-month':
      return typeof r.day === 'number' ? `Day ${r.day} of the next month` : '';
    case 'days-after-fy-end':
      return typeof r.days === 'number' ? `Within ${r.days} days of the year end` : '';
    case 'days-after-agm':
      return typeof r.days === 'number' ? `Within ${r.days} days of the AGM` : '';
    case 'days-after-event':
      return typeof r.days === 'number' ? `Within ${r.days} days of the event` : '';
    default:
      return o.applicabilityNote ?? '';
  }
}

export type StatutoryAction =
  | { action: 'stage'; stage: Stage }
  | { action: 'submit' }
  /** `route` and `remember` only at the admin step: file direct or send to the client (Q3). */
  | { action: 'approve'; route?: AdminRoute; remember?: boolean }
  | { action: 'send-back'; note: string }
  /** Approved and filed on the portal: the filing details go for the filing check. */
  | { action: 'send-filing'; filedOn?: string }
  | { action: 'assign'; ownerId?: string | null; reviewerId?: string | null };

async function upsertWorkflow(inst: InstanceRow, ctx: AuthContext, set: Partial<typeof complianceInstanceWorkflow.$inferInsert>) {
  const values = { ...set, updatedBy: ctx.userId, updatedAt: new Date() };
  await db
    .insert(complianceInstanceWorkflow)
    .values({ instanceId: inst.id, engagementId: inst.engagementId, ...values })
    .onConflictDoUpdate({ target: complianceInstanceWorkflow.instanceId, set: values });
}

/** Q3: the admin's saved choice for this client and compliance, else file direct. */
async function savedRoute(engagementId: string, obligationId: string): Promise<AdminRoute> {
  const [row] = await db
    .select({ route: complianceClientApprovalRules.route })
    .from(complianceClientApprovalRules)
    .where(and(eq(complianceClientApprovalRules.engagementId, engagementId), eq(complianceClientApprovalRules.obligationId, obligationId)))
    .limit(1);
  return isAdminRoute(row?.route) ? row.route : 'direct';
}

async function saveRoute(ctx: AuthContext, inst: InstanceRow, route: AdminRoute): Promise<void> {
  const values = { route, updatedBy: ctx.userId, updatedAt: new Date() };
  await db
    .insert(complianceClientApprovalRules)
    .values({ engagementId: inst.engagementId, obligationId: inst.obligationId, ...values })
    .onConflictDoUpdate({ target: [complianceClientApprovalRules.engagementId, complianceClientApprovalRules.obligationId], set: values });
}

async function notifyStatutory(
  ctx: AuthContext,
  input: {
    inst: InstanceRow;
    obligation: ObligationRow;
    companyName: string;
    title: string;
    body: string;
    recipientIds: Array<string | null | undefined>;
    /** Only the client step bells a client. */
    includeClients?: boolean;
  },
) {
  try {
    const ids = [...new Set(input.recipientIds.filter((x): x is string => Boolean(x) && x !== ctx.userId))];
    if (ids.length === 0) return;
    const people = await peopleById(ids);
    await createNotificationsForUsers(
      [...people.values()]
        .filter((p) => input.includeClients || p.role !== 'client')
        .map((p) => ({
          userId: p.id,
          kind: 'compliance.task' as const,
          title: input.title,
          body: input.body,
          engagementId: appEngagementId(input.inst.engagementId),
          companyName: input.companyName,
          itemId: input.inst.id,
          href: statutoryHref(p.role, input.obligation.id, input.inst.id),
          actorId: ctx.userId,
          actorName: ctx.name,
        })),
    );
  } catch (err) {
    console.error('[compliance-statutory] bell notification failed', err);
  }
}

/** Q2: the engagement's admin approves; with none set, every active admin hears of it. */
async function adminRecipientIds(engagement: EngagementDbRow): Promise<string[]> {
  if (engagement.adminId) return [engagement.adminId];
  const r = await resolveEngagementRecipients(engagement.id).catch(() => null);
  return (r?.admins ?? []).map((a) => a.userId);
}

async function clientRecipientIds(engagement: EngagementDbRow): Promise<string[]> {
  const r = await resolveEngagementRecipients(engagement.id).catch(() => null);
  return (r?.clients ?? []).map((c) => c.userId);
}

/**
 * Decision C (owner, 14 Dec 2026): a filing goes for review only with at least one proof file
 * (a challan, a return or an acknowledgement), so the reviewer has something to check.
 */
async function assertHasProof(ctx: AuthContext, instanceId: string): Promise<void> {
  const proofs = await listFilingProofs(ctx, instanceId).catch(() => [] as FilingProof[]);
  if (!proofs.length) throw new ComplianceTaskError(409, 'proof_required');
}

/** The chain state of a loaded filing (with the filing-details sender's role, when at the filing check). */
async function chainOf(inst: InstanceRow, engagement: EngagementDbRow, workflow: WorkflowRow | null): Promise<ChainState> {
  const [det] = await db.select({ approvedOn: complianceInstanceDetails.approvedOn }).from(complianceInstanceDetails).where(eq(complianceInstanceDetails.instanceId, inst.id)).limit(1);
  const senderRole = workflow?.filingSentBy ? ((await peopleById([workflow.filingSentBy])).get(workflow.filingSentBy)?.role ?? null) : null;
  return chainStateOf({
    stage: statutoryStage(inst, workflow),
    workflow,
    approvedOn: det?.approvedOn ?? null,
    filed: Boolean(inst.filedOn) || inst.status === 'filed',
    reviewerId: workflow?.reviewerId ?? engagementReviewerId(engagement),
    filingSentByRole: senderRole,
  });
}

/** A refusal from the filing route, as this route's error. */
function asTaskError(e: unknown): never {
  if (e instanceof FilingStatusError) {
    const code = e.status === 403 ? 'not_your_step' : /acknowledgement|challan/i.test(e.message) ? 'filing_proof_required' : 'not_ready_to_file';
    throw new ComplianceTaskError(e.status === 404 ? 404 : e.status === 400 ? 400 : e.status, code);
  }
  throw e;
}

/** Sends the work up from "prepare": a lead's to the manager, a manager's or admin's to the admin. */
async function submitUp(ctx: AuthContext, inst: InstanceRow, obligation: ObligationRow, engagement: EngagementDbRow, reviewerId: string | null, title: string) {
  await assertHasProof(ctx, inst.id);
  const step = submitStep(ctx.role);
  await upsertWorkflow(inst, ctx, {
    stage: 'review',
    reviewStep: step,
    submittedAt: new Date(),
    submittedBy: ctx.userId,
    managerApprovedBy: null,
    managerApprovedAt: null,
    adminApprovedBy: null,
    adminApprovedAt: null,
    reviewNote: null,
  });
  await recordFilingEvent(ctx, { instanceId: inst.id, side: 'sbc', label: step === 'admin' ? 'Sent for admin approval' : 'Sent for manager review' });
  const to = step === 'admin' ? await adminRecipientIds(engagement) : [reviewerId];
  await notifyStatutory(ctx, { inst, obligation, companyName: engagement.companyName, title: `${step === 'admin' ? 'Approve' : 'Ready for review'}: ${title}`, body: engagement.companyName, recipientIds: to });
}

/** One workflow change on a statutory item. Staff only; see the access notes above. */
export async function updateStatutory(ctx: AuthContext, instanceId: string, input: StatutoryAction): Promise<StatutoryDetailDto> {
  if (!STAFF.has(ctx.role)) throw ctx.role === 'client' ? forbidden() : notFound();
  await systemEnsureActivitiesSeeded();
  const { inst, obligation, engagement, workflow } = await scopedStatutory(ctx, instanceId);
  const stage = statutoryStage(inst, workflow);
  const reviewerId = workflow?.reviewerId ?? engagementReviewerId(engagement);
  const title = titleWithPeriod(obligation.particular, inst.periodLabel);
  const actor = { userId: ctx.userId, role: ctx.role };
  const filed = Boolean(inst.filedOn) || inst.status === 'filed';

  switch (input.action) {
    case 'stage': {
      if (filed) throw new ComplianceTaskError(409, 'filed');
      if (input.stage === 'completed') throw new ComplianceTaskError(400, 'invalid_stage');
      if (input.stage === 'not-applicable' && !canManage(ctx.role)) throw forbidden();
      if (input.stage === stage) break;
      if (input.stage === 'review') {
        // Moving to review by hand is a submit, so it follows the chain.
        const chain = await chainOf(inst, engagement, workflow);
        if (!maySubmit(chain, actor)) throw new ComplianceTaskError(409, 'already_in_review');
        await submitUp(ctx, inst, obligation, engagement, reviewerId, title);
        break;
      }
      // Leaving a review step by hand closes the step.
      await upsertWorkflow(inst, ctx, { stage: input.stage, reviewStep: null });
      await recordFilingEvent(ctx, { instanceId: inst.id, side: 'sbc', label: `Moved to ${STAGE_LABEL[input.stage]}` });
      break;
    }
    case 'submit': {
      if (filed) throw new ComplianceTaskError(409, 'filed');
      const chain = await chainOf(inst, engagement, workflow);
      if (!maySubmit(chain, actor)) throw new ComplianceTaskError(409, currentStep(chain) === 'to-file' ? 'not_your_step' : 'already_in_review');
      await submitUp(ctx, inst, obligation, engagement, reviewerId, title);
      break;
    }
    case 'send-filing': {
      await sendFilingForCheck(ctx, inst.id, { filedOn: input.filedOn }).catch(asTaskError);
      break;
    }
    case 'approve':
    case 'send-back': {
      const chain = await chainOf(inst, engagement, workflow);
      const at = currentStep(chain);
      if (at !== 'manager' && at !== 'admin' && at !== 'filing') throw new ComplianceTaskError(409, 'not_in_review');
      // Decision B (owner, 14 Dec 2026): nobody approves their own work.
      if (chain.sentBy && chain.sentBy === ctx.userId) throw new ComplianceTaskError(403, 'own_submission');
      if (at === 'admin' && chain.managerApprovedBy === ctx.userId) throw new ComplianceTaskError(403, 'own_submission');
      if (!mayDecide(chain, actor)) throw new ComplianceTaskError(403, 'not_your_step');
      if (input.action === 'approve') {
        await approveAt(ctx, { inst, obligation, engagement, chain, title, route: input.route, remember: input.remember });
      } else {
        const note = input.note.trim().slice(0, 500);
        if (!note) throw new ComplianceTaskError(400, 'note_required');
        await sendBackAt(ctx, { inst, obligation, engagement, workflow, chain, title, note, reviewerId });
      }
      break;
    }
    case 'assign': {
      if (!canManage(ctx.role)) throw forbidden();
      for (const id of [input.ownerId, input.reviewerId]) {
        if (id && !(await isActiveStaff(id))) throw new ComplianceTaskError(400, 'owner_not_staff');
      }
      if (input.ownerId !== undefined) {
        await db.update(complianceInstances).set({ ownerId: input.ownerId }).where(eq(complianceInstances.id, inst.id));
      }
      if (input.reviewerId !== undefined) await upsertWorkflow(inst, ctx, { reviewerId: input.reviewerId, stage });
      await recordFilingEvent(ctx, { instanceId: inst.id, side: 'sbc', label: 'Owner or reviewer changed' });
      if (input.ownerId && input.ownerId !== inst.ownerId) {
        await notifyStatutory(ctx, { inst, obligation, companyName: engagement.companyName, title: `Assigned to you: ${title}`, body: engagement.companyName, recipientIds: [input.ownerId] });
      }
      break;
    }
  }
  return getStatutoryDetail(ctx, instanceId);
}

interface StepInput {
  inst: InstanceRow;
  obligation: ObligationRow;
  engagement: EngagementDbRow;
  chain: ChainState;
  title: string;
}

/** The person at the current step approves: manager → admin; admin → client or ready to file; filing check → filed. */
async function approveAt(ctx: AuthContext, x: StepInput & { route?: AdminRoute; remember?: boolean }) {
  const { inst, obligation, engagement, chain, title } = x;
  const at = currentStep(chain);
  const company = engagement.companyName;
  if (at === 'filing') {
    await markFilingFiled(ctx, inst.id, {}).catch(asTaskError);
    return;
  }
  if (at === 'admin' && !x.route) throw new ComplianceTaskError(400, 'route_required');
  const route = at === 'admin' ? (x.route ?? null) : null;
  const next = approveTransition(chain, route);
  if (!next || 'file' in next) throw new ComplianceTaskError(409, 'not_in_review');
  const now = new Date();
  if (at === 'manager') {
    await upsertWorkflow(inst, ctx, { stage: next.stage, reviewStep: next.step, managerApprovedBy: ctx.userId, managerApprovedAt: now, reviewNote: null });
    await recordFilingEvent(ctx, { instanceId: inst.id, side: 'sbc', label: 'Manager approved; sent for admin approval' });
    await notifyStatutory(ctx, { inst, obligation, companyName: company, title: `Approve: ${title}`, body: `${company}: the manager reviewed it.`, recipientIds: await adminRecipientIds(engagement) });
    return;
  }
  // The admin step.
  if (x.remember && route) await saveRoute(ctx, inst, route);
  await upsertWorkflow(inst, ctx, { stage: next.stage, reviewStep: next.step, adminRoute: route, adminApprovedBy: ctx.userId, adminApprovedAt: now, reviewNote: null, clientNote: null });
  if (route === 'client') {
    await recordFilingEvent(ctx, { instanceId: inst.id, side: 'sbc', label: 'Sent to the client for approval' });
    await notifyStatutory(ctx, {
      inst,
      obligation,
      companyName: company,
      title: `Please approve: ${title}`,
      body: `${company}: your approval is needed before we file.`,
      recipientIds: await clientRecipientIds(engagement),
      includeClients: true,
    });
    await notifyStatutory(ctx, { inst, obligation, companyName: company, title: `Sent to the client: ${title}`, body: 'The client approves it next.', recipientIds: [inst.ownerId] });
  } else {
    await upsertFilingDetails(ctx, inst.id, { approvedOn: today() });
    await recordFilingEvent(ctx, { instanceId: inst.id, side: 'sbc', label: 'Approved' });
    await notifyStatutory(ctx, { inst, obligation, companyName: company, title: `Approved: ${title}`, body: 'Ready to file', recipientIds: [inst.ownerId] });
  }
}

/** The person at the current step sends it back one level, with a note. */
async function sendBackAt(ctx: AuthContext, x: StepInput & { workflow: WorkflowRow | null; note: string; reviewerId: string | null }) {
  const { inst, obligation, engagement, chain, title, note, workflow } = x;
  const at = currentStep(chain);
  const next = sendBackTransition(chain);
  if (!next) throw new ComplianceTaskError(409, 'not_in_review');
  const company = engagement.companyName;
  if (at === 'filing') {
    // The filing details go back to the person who sent them; the approval stands.
    await upsertWorkflow(inst, ctx, { stage: next.stage, reviewStep: null, reviewNote: note, filingOn: null });
    await recordFilingEvent(ctx, { instanceId: inst.id, side: 'sbc', label: 'Sent back: filing details' });
    await notifyStatutory(ctx, { inst, obligation, companyName: company, title: `Filing details sent back: ${title}`, body: note, recipientIds: [workflow?.filingSentBy ?? inst.ownerId] });
    return;
  }
  if (at === 'admin') {
    await upsertWorkflow(inst, ctx, { stage: next.stage, reviewStep: next.step, reviewNote: note, managerApprovedBy: null, managerApprovedAt: null });
    await recordFilingEvent(ctx, { instanceId: inst.id, side: 'sbc', label: 'Sent back to the manager' });
    await notifyStatutory(ctx, { inst, obligation, companyName: company, title: `Sent back: ${title}`, body: note, recipientIds: [workflow?.managerApprovedBy ?? x.reviewerId, workflow?.submittedBy] });
    return;
  }
  await upsertWorkflow(inst, ctx, { stage: next.stage, reviewStep: null, reviewNote: note });
  await recordFilingEvent(ctx, { instanceId: inst.id, side: 'sbc', label: SENT_BACK_EVENT_LABEL });
  await notifyStatutory(ctx, { inst, obligation, companyName: company, title: `Sent back: ${title}`, body: note, recipientIds: [inst.ownerId, workflow?.submittedBy] });
}

export type ClientReviewAction = { action: 'approve' } | { action: 'query'; note: string };

/**
 * The client's step (Q6, Q7): approve, so the lead files it, or raise a query, which goes back to
 * the lead. The client acts only on its own engagement, and only while the filing waits for it.
 */
export async function clientReviewStatutory(ctx: AuthContext, instanceId: string, input: ClientReviewAction): Promise<StatutoryDetailDto> {
  if (ctx.role !== 'client') throw forbidden();
  const { inst, obligation, engagement, workflow } = await scopedStatutory(ctx, instanceId);
  const chain = await chainOf(inst, engagement, workflow);
  if (currentStep(chain) !== 'client' || chainLevel(ctx.role) !== 'client') throw new ComplianceTaskError(409, 'not_at_client_step');
  const title = titleWithPeriod(obligation.particular, inst.periodLabel);
  const company = engagement.companyName;
  const staffIds = [inst.ownerId, workflow?.submittedBy, workflow?.adminApprovedBy];
  if (input.action === 'approve') {
    await upsertWorkflow(inst, ctx, { stage: 'in-progress', reviewStep: null, clientApprovedBy: ctx.userId, clientApprovedAt: new Date(), clientNote: null });
    // The client's approval is the final approval: the filing may now be filed.
    const now = new Date();
    await db
      .insert(complianceInstanceDetails)
      .values({ instanceId: inst.id, approvedOn: today(), updatedBy: ctx.userId, updatedAt: now })
      .onConflictDoUpdate({ target: complianceInstanceDetails.instanceId, set: { approvedOn: today(), updatedBy: ctx.userId, updatedAt: now } });
    await recordFilingEvent(ctx, { instanceId: inst.id, side: 'client', label: 'Approved by the client' });
    await notifyStatutory(ctx, { inst, obligation, companyName: company, title: `Client approved: ${title}`, body: 'Ready to file', recipientIds: staffIds });
  } else {
    const note = input.note.trim().slice(0, 500);
    if (!note) throw new ComplianceTaskError(400, 'note_required');
    await upsertWorkflow(inst, ctx, { stage: 'rework', reviewStep: null, reviewNote: `Client query: ${note}`, clientNote: note });
    await recordFilingEvent(ctx, { instanceId: inst.id, side: 'client', label: 'Query raised by the client' });
    await notifyStatutory(ctx, { inst, obligation, companyName: company, title: `Client query: ${title}`, body: note, recipientIds: staffIds });
  }
  return getStatutoryDetail(ctx, instanceId);
}
