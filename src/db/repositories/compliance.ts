import 'server-only';

import { and, asc, eq, gte, inArray, isNull, lte, sql, type SQL } from 'drizzle-orm';
import { db } from '@/db/client';
import {
  complianceInstanceDetails,
  complianceInstanceProofs,
  complianceInstanceWorkflow,
  complianceInstances,
  complianceObligations,
  complianceReminders,
  engagementComplianceTriggers,
  engagements,
  filingEvents,
  profiles,
  regCalendarProposals,
} from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { isAdminOrManager } from '@/lib/auth';
import { generateComplianceInstances, generationWindow, type GenerateInstancesInput } from '@/lib/compliance/generate-instances';
import { engagementGeneratorInput } from '@/lib/compliance/engagement-generator-input';
import { systemObligationProfiles } from './engagement-obligations';
import { systemBranchData, type EngagementBranchData } from './branches';
import { branchRunRows, branchRuns, branchScopeUnits, companyObligationsOn } from '@/lib/branches';
import { extractTriggersFromChecklist } from '@/lib/compliance/extract-triggers';
import type { ChecklistItemStateSlice } from '@/lib/checklist/checklist-state-key';
import { COMPLIANCE_OBLIGATIONS } from '@/lib/compliance/obligations-seed';
import { OBLIGATION_ACTIVITY } from '@/data/compliance-activities';
import {
  periodKey,
  periodRowsToMove,
  withCalendarChanges,
  type CalendarChange,
  type PeriodRow,
} from '@/lib/watch/calendar-proposal';
import { todayIST } from '@/lib/compliance/filings';
import { formatSourceDate } from '@/lib/watch/source-status';
import type {
  ComplianceInstance,
  EngagementComplianceTriggers,
} from '@/lib/compliance/types';

/**
 * COMPLIANCE REPOSITORY.
 *
 * >>> ACCESS CONTROL (Path A) <<<
 * Reproduces 20260708120000_compliance_calendar.sql + v2/v3:
 *
 *   compliance_obligations — admin/manager/intern/client: read
 *   engagement_compliance_triggers / compliance_instances —
 *     admin: all
 *     manager: via owned engagements (manager_id / legacy admin_id)
 *     intern: write via assigned engagement; read same
 *     client: read-only via own engagement
 *
 * `systemGenerateComplianceInstances` is the Inngest
 * cron entry point. It is intentionally unscoped (no AuthContext) and is the
 * ONLY system-job writer for this table — document any new callers as system jobs.
 * Its callers: the `compliance-generate` and `compliance-regenerate` jobs, the inline fallback in
 * `src/lib/compliance/regenerate-event.ts` (production has no Inngest keys), the onboarding
 * "Build calendar" step, and the seed and generate scripts.
 * `systemEnsureObligationsSeeded` writes the static obligation library; it is a system job as well.
 *
 * `moveFilingPeriod` is the one way a due date changes: admin, super admin or manager, and only
 * for a calendar proposal they approved. It writes across the firm, as a statutory date does.
 */

type EngagementComplianceTriggersRow =
  typeof engagementComplianceTriggers.$inferSelect;

function triggersFromRow(
  row: EngagementComplianceTriggersRow,
): EngagementComplianceTriggers {
  return {
    incorporationDate: row.incorporationDate,
    gstRegistrationDate: row.gstRegistrationDate,
    tanRegistrationDate: row.tanRegistrationDate,
    pfRegistrationDate: row.pfRegistrationDate,
    esiRegistrationDate: row.esiRegistrationDate,
    ptRegistrationDate: row.ptRegistrationDate,
    tdsLiabilityStartDate: row.tdsLiabilityStartDate,
    agmDate: row.agmDate,
  };
}

/** The stored trigger row, filled in from the checklist's registration answers. */
export function complianceTriggersFor(
  row: EngagementComplianceTriggersRow,
  checklistState: unknown,
): EngagementComplianceTriggers {
  const state = (checklistState && typeof checklistState === 'object' ? checklistState : {}) as Record<string, ChecklistItemStateSlice>;
  return extractTriggersFromChecklist(state, triggersFromRow(row));
}

interface UpsertComplianceInstanceInput {
  engagementId: string;
  obligationId: string;
  dueDate: string;
  periodStart?: string | null;
  periodEnd?: string | null;
  periodLabel?: string | null;
  fyLabel?: string | null;
  /** '' for the company, `st:XX` or `br:<id>` for a state's or a branch's own copy. */
  branchKey?: string;
  status: string;
  ownerId?: string | null;
}

async function upsertComplianceInstanceRows(
  inputs: UpsertComplianceInstanceInput[],
): Promise<number> {
  if (inputs.length === 0) return 0;

  let written = 0;
  const CHUNK = 100;
  for (let i = 0; i < inputs.length; i += CHUNK) {
    const chunk = inputs.slice(i, i + CHUNK);
    await db
      .insert(complianceInstances)
      .values(
        chunk.map((row) => ({
          engagementId: row.engagementId,
          obligationId: row.obligationId,
          dueDate: row.dueDate,
          periodStart: row.periodStart ?? null,
          periodEnd: row.periodEnd ?? null,
          periodLabel: row.periodLabel ?? '',
          fyLabel: row.fyLabel ?? null,
          branchKey: row.branchKey ?? '',
          status: row.status,
          ownerId: row.ownerId ?? null,
        })),
      )
      .onConflictDoUpdate({
        target: [
          complianceInstances.engagementId,
          complianceInstances.obligationId,
          complianceInstances.dueDate,
          complianceInstances.periodLabel,
          complianceInstances.branchKey,
        ],
        set: {
          // Do not clobber filed/in-progress workflow state on regeneration.
          periodStart: sql`excluded.period_start`,
          periodEnd: sql`excluded.period_end`,
          fyLabel: sql`excluded.fy_label`,
          ownerId: sql`COALESCE(excluded.owner_id, ${complianceInstances.ownerId})`,
        },
      });
    written += chunk.length;
  }
  return written;
}

/**
 * SYSTEM (no AuthContext): ensure the static obligation library rows exist (FK for instances).
 * Inserts only missing rows, so it is safe to call before any write that needs an obligation.
 */
export async function systemEnsureObligationsSeeded(): Promise<void> {
  if (COMPLIANCE_OBLIGATIONS.length === 0) return;
  await db
    .insert(complianceObligations)
    .values(
      COMPLIANCE_OBLIGATIONS.map((o) => ({
        id: o.id,
        complianceArea: o.complianceArea,
        particular: o.particular,
        authority: o.authority,
        frequency: o.frequency,
        triggerType: o.triggerType,
        dueRule: o.dueRule,
        appliesTo: o.appliesTo,
        applicabilityNote: o.applicabilityNote ?? null,
        isConditional: o.isConditional ?? false,
        penaltyRisk: o.penaltyRisk,
        // The activity master link (0030); existing rows get it from systemEnsureActivitiesSeeded.
        activityId: OBLIGATION_ACTIVITY[o.id] ?? null,
      })),
    )
    .onConflictDoNothing();
}

async function resolveOwnerUuid(
  internScopingId: string,
  adminId: string | null,
): Promise<string | null> {
  const [row] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(profiles.internId, internScopingId))
    .limit(1);
  return row?.id ?? adminId ?? null;
}

function instanceToUpsert(
  instance: ComplianceInstance,
  ownerUuid: string | null,
): UpsertComplianceInstanceInput {
  return {
    engagementId: instance.engagementId,
    obligationId: instance.obligationId,
    dueDate: instance.dueDate,
    periodStart: instance.periodStart ?? null,
    periodEnd: instance.periodEnd ?? null,
    periodLabel: instance.periodLabel ?? '',
    fyLabel: instance.fyLabel ?? null,
    branchKey: instance.branchKey ?? '',
    status: instance.status,
    ownerId: ownerUuid,
  };
}

export interface SystemGenerateResult {
  engagements: number;
  generated: number;
  upserted: number;
  /** Open periods removed, marked not applicable, or restored by `reconcileEngagementInstances`. */
  reconciled: number;
  digest: Array<{
    engagementId: string;
    companyName: string;
    upcoming: number;
    overdue: number;
  }>;
}

/** A Postgres uuid, so a bad id given to the one-engagement run reads as "no engagement", not an SQL error. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * SYSTEM JOB — no AuthContext. Called from Inngest `compliance-generate` and `compliance-regenerate`,
 * from the inline fallback when Inngest is missing, and from the onboarding "Build calendar" step.
 * Loads the triggers, builds each engagement's input with the shared builder
 * (`engagement-generator-input.ts`, the same one the browser copy uses), expands it with the pure
 * `generateComplianceInstances`, reconciles the open periods and upserts the rows. A project with a
 * track-from month (`engagements.compliance_start_on`) is generated from that month, not from the
 * 12-month look-back. DB access is intentional here.
 */
export async function systemGenerateComplianceInstances(
  asOfDate: Date = new Date(),
  /** One engagement only (database id), for the on-demand run after a project changes. */
  only?: { engagementDbId: string },
): Promise<SystemGenerateResult> {
  const empty: SystemGenerateResult = { engagements: 0, generated: 0, upserted: 0, reconciled: 0, digest: [] };
  if (only && !UUID.test(only.engagementDbId)) return empty;

  await systemEnsureObligationsSeeded();

  // With `only`, both reads are filtered in SQL, so a one-engagement run does not load the firm.
  const onlyEngagement = only ? eq(engagements.id, only.engagementDbId) : undefined;

  const rows: Array<{
    trigger: EngagementComplianceTriggersRow | null;
    engagement: typeof engagements.$inferSelect;
  }> = await db
    .select({
      trigger: engagementComplianceTriggers,
      engagement: engagements,
    })
    .from(engagementComplianceTriggers)
    .innerJoin(
      engagements,
      eq(engagements.id, engagementComplianceTriggers.engagementId),
    )
    .where(onlyEngagement);

  // Also cover engagements with no triggers table entry yet: incorporated ones, and ones still
  // incorporating whose expected COI date is set (their calendar is projected from that date).
  const withTriggers = new Set(rows.map((r) => r.engagement.id));
  const bare = await db.select().from(engagements).where(onlyEngagement);
  for (const eng of bare) {
    if (withTriggers.has(eng.id)) continue;
    if (!eng.incorporationDate && !eng.expectedCoiOn) continue;
    rows.push({ trigger: null, engagement: eng });
  }

  // Each project's compliance profile (opt-in filings switched on, others switched off).
  const obligationProfiles = await systemObligationProfiles(only ? [only.engagementDbId] : undefined);
  // Each client's branches: an extra state or branch files its own copy of the state-wise filings.
  const branchData = await systemBranchData(only ? [only.engagementDbId] : undefined);
  const changes = await systemApprovedCalendarChanges();
  const existing = await existingPeriodKeys(changes);
  const digest: SystemGenerateResult['digest'] = [];
  const toUpsert: UpsertComplianceInstanceInput[] = [];
  let reconciled = 0;

  for (const { trigger, engagement } of rows) {
    const ownerUuid = await resolveOwnerUuid(
      engagement.internId,
      engagement.adminId,
    );
    // Nothing writes engagement_compliance_triggers yet, so the registration dates come from the
    // registration steps themselves (GST reg-4, PF reg-1, ESI reg-3, TAN reg-2), the same way the
    // client-side calendar reads them (UAT D-T13-01). Before the certificate, the expected COI date
    // stands in for the incorporation date. Every statutory compliance for the legal form is
    // generated, less the ones the questionnaire rules out.
    const input = engagementGeneratorInput({
      engagement: {
        id: engagement.id,
        entityLegalForm: engagement.entityLegalForm,
        incorporationDate: engagement.incorporationDate,
        expectedCoiOn: engagement.expectedCoiOn,
        complianceStartOn: engagement.complianceStartOn,
        complianceQuestionnaire: engagement.complianceQuestionnaire as Record<string, unknown> | null,
        obligationProfile: obligationProfiles.get(engagement.id) ?? null,
      },
      checklistState: engagement.checklistState,
      storedTriggers: trigger ? triggersFromRow(trigger) : null,
      ownerId: ownerUuid ?? engagement.internId,
      asOfDate,
    });
    if (!input) continue;

    const generated = [...generateComplianceInstances(input), ...generateBranchInstances(input, branchData.get(engagement.id))];
    const bounds = generationWindow(input);
    reconciled += await reconcileEngagementInstances(
      engagement.id,
      new Set(generated.map((i) => reconcileKey(i.obligationId, i.periodLabel, i.branchKey))),
      { lowerBound: bounds.reconcileFrom, horizonEnd: bounds.horizonEnd },
    );

    const instances = withCalendarChanges(
      generated,
      changes,
      existing,
      todayIST(asOfDate),
    );

    let upcoming = 0;
    let overdue = 0;
    for (const instance of instances) {
      if (instance.status === 'overdue') overdue += 1;
      else if (instance.status === 'upcoming') upcoming += 1;
      toUpsert.push(instanceToUpsert(instance, ownerUuid));
    }

    digest.push({
      engagementId: engagement.id,
      companyName: engagement.companyName,
      upcoming,
      overdue,
    });
  }

  const upserted = await upsertComplianceInstanceRows(toUpsert);

  return {
    engagements: rows.length,
    generated: toUpsert.length,
    upserted,
    reconciled,
    digest,
  };
}

/**
 * The extra rows for a client's branches: one run of the same generator per extra state and per
 * extra branch, keeping only that unit's own filings (`src/lib/branches/generate.ts`).
 */
function generateBranchInstances(input: GenerateInstancesInput, data: EngagementBranchData | undefined): ComplianceInstance[] {
  if (!data?.branches.length) return [];
  const companyOn = companyObligationsOn({ entityLegalForm: input.entityLegalForm, profile: input.profile, exclude: input.exclude });
  const units = branchScopeUnits({ branches: data.branches, scope: data.scope, companyOn });
  return branchRuns(input, units, data.registrations).flatMap((run) => branchRunRows(run, generateComplianceInstances(run.input)));
}

/** The key reconcile matches a period on: the filing, the period and, for a branch copy, its key. */
export function reconcileKey(obligationId: string, periodLabel: string | null | undefined, branchKey?: string | null): string {
  return `${obligationId}|${periodLabel ?? ''}${branchKey ? `|${branchKey}` : ''}`;
}

/** Obligations the generator owns; manual and event ones are added by people and never touched. */
const GENERATED_OBLIGATIONS = COMPLIANCE_OBLIGATIONS.filter(
  (o) => o.triggerType !== 'manual' && o.triggerType !== 'event',
).map((o) => o.id);

/** One open period as reconcile reads it. */
export interface ReconcileRow {
  id: string;
  obligationId: string;
  periodLabel: string | null;
  /** Absent or '' for the company's own period. */
  branchKey?: string | null;
  dueDate: string;
  windowFrom: string | null;
  stage: string | null;
  stageBy: string | null;
  hasWorkflow: string | null;
  hasDetails: string | null;
  proofs: number;
  events: number;
}

/** The due dates reconcile may act on: from `lowerBound` to `horizonEnd`, both inclusive. */
export interface ReconcileWindow {
  /** Rows due before this date (YYYY-MM-DD) merely aged out of the window; they are never changed. */
  lowerBound: string;
  /** Rows due after this date are beyond what the generator looked at; they are never changed. */
  horizonEnd?: string;
}

/**
 * The pure decision behind `reconcileEngagementInstances`, for open periods of generated obligations.
 * A period inside the window that the generator no longer produces is removed when nobody has worked
 * on it, or marked not applicable by the system when somebody has. A period the generator produces
 * again loses that system mark. A period outside the window is left exactly as it is.
 */
export function planReconcile(
  rows: readonly ReconcileRow[],
  keep: ReadonlySet<string>,
  bounds: ReconcileWindow,
): { remove: string[]; markNa: string[]; restore: string[] } {
  const remove: string[] = [];
  const markNa: string[] = [];
  const restore: string[] = [];
  for (const row of rows) {
    if (row.dueDate < bounds.lowerBound) continue;
    if (bounds.horizonEnd && row.dueDate > bounds.horizonEnd) continue;
    const systemNa = row.stage === 'not-applicable' && row.stageBy === null;
    if (keep.has(reconcileKey(row.obligationId, row.periodLabel, row.branchKey))) {
      if (systemNa) restore.push(row.id);
      continue;
    }
    const touched =
      Boolean(row.hasWorkflow) || Boolean(row.hasDetails) || Boolean(row.windowFrom) || row.proofs > 0 || row.events > 0;
    if (!touched) remove.push(row.id);
    else if (row.stage !== 'not-applicable') markNa.push(row.id);
  }
  return { remove, markNa, restore };
}

/**
 * Brings one engagement's open periods in line with what the generator now produces, after the
 * questionnaire ruled an obligation out, the real incorporation date replaced the expected one, or
 * the track-from month moved.
 *
 *  - A filed period never changes.
 *  - Only periods due inside `bounds` (from `lowerBound` to `horizonEnd`) are looked at. A period
 *    that merely aged out of the generator's look-back is history and stays.
 *  - An open period nobody has worked on (no stage, details, proof, thread or window) that is no
 *    longer generated is removed, so it leaves the calendar.
 *  - One somebody has worked on is kept and marked not applicable by the system (`updated_by`
 *    null). When the period is generated again, that system mark is lifted.
 * Returns the number of periods changed.
 */
async function reconcileEngagementInstances(
  engagementId: string,
  keep: ReadonlySet<string>,
  bounds: ReconcileWindow,
): Promise<number> {
  const open: ReconcileRow[] = await db
    .select({
      id: complianceInstances.id,
      obligationId: complianceInstances.obligationId,
      periodLabel: complianceInstances.periodLabel,
      branchKey: complianceInstances.branchKey,
      dueDate: complianceInstances.dueDate,
      windowFrom: complianceInstances.windowFrom,
      stage: complianceInstanceWorkflow.stage,
      stageBy: complianceInstanceWorkflow.updatedBy,
      hasWorkflow: complianceInstanceWorkflow.instanceId,
      hasDetails: complianceInstanceDetails.instanceId,
      proofs: sql<number>`(select count(*)::int from ${complianceInstanceProofs} where ${complianceInstanceProofs.instanceId} = ${complianceInstances.id})`,
      events: sql<number>`(select count(*)::int from ${filingEvents} where ${filingEvents.instanceId} = ${complianceInstances.id})`,
    })
    .from(complianceInstances)
    .leftJoin(complianceInstanceWorkflow, eq(complianceInstanceWorkflow.instanceId, complianceInstances.id))
    .leftJoin(complianceInstanceDetails, eq(complianceInstanceDetails.instanceId, complianceInstances.id))
    .where(
      and(
        eq(complianceInstances.engagementId, engagementId),
        isNull(complianceInstances.filedOn),
        sql`${complianceInstances.status} <> 'filed'`,
        inArray(complianceInstances.obligationId, GENERATED_OBLIGATIONS),
        gte(complianceInstances.dueDate, bounds.lowerBound),
        bounds.horizonEnd ? lte(complianceInstances.dueDate, bounds.horizonEnd) : undefined,
      ),
    );

  const { remove, markNa, restore } = planReconcile(open, keep, bounds);

  if (remove.length) await db.delete(complianceInstances).where(inArray(complianceInstances.id, remove));
  if (restore.length) await db.delete(complianceInstanceWorkflow).where(inArray(complianceInstanceWorkflow.instanceId, restore));
  if (markNa.length) {
    await db
      .insert(complianceInstanceWorkflow)
      .values(markNa.map((instanceId) => ({ instanceId, engagementId, stage: 'not-applicable', updatedBy: null })))
      .onConflictDoUpdate({
        target: complianceInstanceWorkflow.instanceId,
        set: { stage: 'not-applicable', updatedBy: null, updatedAt: new Date() },
      });
  }
  return remove.length + restore.length + markNa.length;
}

// ---------- Approved due-date changes ----------

type InstanceReader = Pick<typeof db, 'select'>;

/** A filed row stays where it is, and so does one a person marked not applicable. */
const closedRow = sql<boolean>`${complianceInstances.filedOn} is not null or ${complianceInstances.status} = 'filed' or coalesce(${complianceInstanceWorkflow.stage}, '') = 'not-applicable'`;

function periodRows(reader: InstanceReader, where: SQL | undefined) {
  return reader
    .select({
      id: complianceInstances.id,
      engagementId: complianceInstances.engagementId,
      obligationId: complianceInstances.obligationId,
      periodLabel: sql<string>`coalesce(${complianceInstances.periodLabel}, '')`,
      branchKey: complianceInstances.branchKey,
      dueDate: complianceInstances.dueDate,
      ownerId: complianceInstances.ownerId,
      filed: closedRow,
    })
    .from(complianceInstances)
    .innerJoin(engagements, and(eq(engagements.id, complianceInstances.engagementId), isNull(engagements.deletedAt)))
    .leftJoin(complianceInstanceWorkflow, eq(complianceInstanceWorkflow.instanceId, complianceInstances.id))
    .where(where);
}

/** SYSTEM (no AuthContext): every period of these filings, so a proposal is worked out across the firm. */
export async function systemFilingPeriodRows(obligationIds: readonly string[]): Promise<PeriodRow[]> {
  if (obligationIds.length === 0) return [];
  return periodRows(db, inArray(complianceInstances.obligationId, [...obligationIds]));
}

/** SYSTEM (no AuthContext): approved moves, oldest first. A rejected proposal never appears here. */
export async function systemApprovedCalendarChanges(): Promise<CalendarChange[]> {
  return db
    .select({
      obligationId: regCalendarProposals.obligationId,
      period: regCalendarProposals.period,
      oldDueDate: regCalendarProposals.oldDueDate,
      newDueDate: regCalendarProposals.newDueDate,
    })
    .from(regCalendarProposals)
    .where(eq(regCalendarProposals.status, 'approved'))
    .orderBy(asc(regCalendarProposals.decidedAt));
}

async function existingPeriodKeys(changes: readonly CalendarChange[]): Promise<Set<string>> {
  if (changes.length === 0) return new Set();
  const rows = await db
    .select({ engagementId: complianceInstances.engagementId, obligationId: complianceInstances.obligationId, periodLabel: complianceInstances.periodLabel, branchKey: complianceInstances.branchKey })
    .from(complianceInstances)
    .where(inArray(complianceInstances.obligationId, [...new Set(changes.map((change) => change.obligationId))]));
  return new Set(rows.map((row) => periodKey(row.engagementId, row.obligationId, row.periodLabel ?? '', row.branchKey ?? '')));
}

export interface MovedFiling {
  id: string;
  engagementId: string;
  ownerId: string | null;
}

/**
 * Moves one filing period to its new date, inside the caller's transaction, for the proposal it just
 * approved. Rows keep their ids, so proofs, workflow and history stay attached. A filing not yet
 * reminded of keeps the same lead time, and one no longer late stops reading as overdue.
 */
export async function moveFilingPeriod(
  ctx: AuthContext,
  change: { obligationId: string; period: string; oldDueDate: string | null; newDueDate: string },
  tx: Pick<typeof db, 'select' | 'insert' | 'update'>,
): Promise<MovedFiling[]> {
  if (!isAdminOrManager(ctx.role)) throw new Error('not permitted');
  const { newDueDate } = change;
  const rows = await periodRows(tx, and(eq(complianceInstances.obligationId, change.obligationId), eq(complianceInstances.periodLabel, change.period)));
  // A state's or a branch's copy moves on its own: the company's row on the new date does not hold it back.
  const placeOf = (row: { engagementId: string; branchKey?: string | null }) => `${row.engagementId}|${row.branchKey ?? ''}`;
  const alreadyThere = new Set(rows.filter((row) => row.dueDate === newDueDate).map(placeOf));
  const moving = periodRowsToMove(rows, change.oldDueDate, newDueDate).filter((row) => !alreadyThere.has(placeOf(row)));
  if (moving.length === 0) return [];
  const ids = moving.map((row) => row.id);
  await tx
    .update(complianceReminders)
    .set({ remindOn: sql`${complianceReminders.remindOn} + (${newDueDate}::date - ${complianceInstances.dueDate})` })
    .from(complianceInstances)
    .where(and(eq(complianceReminders.instanceId, complianceInstances.id), inArray(complianceInstances.id, ids), isNull(complianceReminders.sentAt)));
  await tx
    .update(complianceInstances)
    .set({
      dueDate: newDueDate,
      status: sql`case when ${complianceInstances.status} = 'overdue' and ${newDueDate}::date >= ${todayIST(new Date())}::date then 'upcoming' else ${complianceInstances.status} end`,
    })
    .where(inArray(complianceInstances.id, ids));
  const newDay = formatSourceDate(new Date(`${newDueDate}T12:00:00+05:30`));
  await tx.insert(filingEvents).values(
    moving.map((row) => ({
      instanceId: row.id,
      side: 'sbc',
      label: `Due date moved from ${formatSourceDate(new Date(`${row.dueDate}T12:00:00+05:30`))} to ${newDay}, from an official update`,
      actorId: ctx.userId,
    })),
  );
  return moving.map((row) => ({ id: row.id, engagementId: row.engagementId, ownerId: row.ownerId }));
}

/**
 * SYSTEM (Inngest only — no AuthContext): the compliance instances that may get a WhatsApp
 * nudge today. Only what a template variable needs — obligation name, company name, due
 * date — plus the frequency and the days left, so the job can apply each recipient's own
 * reminder days (`dueNudgeToday`, notification_prefs.remind_days).
 *
 * Rows:
 *   overdue — due yesterday (IST), any frequency, sent to clients and leads;
 *   due     — due in 1 to 7 IST days. With no personal choice a monthly filing nudges 5 days
 *             before and a quarterly one 7 days before, as before; a client who chose 7, 3 or
 *             1 days is nudged that many days before instead.
 * Filed instances and soft-deleted projects are excluded.
 */
export async function systemListComplianceNudges(today: Date): Promise<ComplianceNudgeRow[]> {
  const { ymdInIst, parseIstNoon } = await import('@/lib/intern/intern-work');

  const shift = (days: number): string => {
    const base = parseIstNoon(ymdInIst(today));
    base.setDate(base.getDate() + days);
    return ymdInIst(base);
  };

  const dueYesterday = shift(-1);
  const ahead = [1, 2, 3, 4, 5, 6, 7].map((d) => [shift(d), d] as const);
  const daysTo = new Map<string, number>(ahead);

  try {
    const rows = await db
      .select({
        instanceId: complianceInstances.id,
        engagementDbId: complianceInstances.engagementId,
        dueDate: complianceInstances.dueDate,
        status: complianceInstances.status,
        companyName: engagements.companyName,
        deletedAt: engagements.deletedAt,
        incorporationDate: engagements.incorporationDate,
        stage: complianceInstanceWorkflow.stage,
        obligationName: complianceObligations.particular,
        frequency: complianceObligations.frequency,
      })
      .from(complianceInstances)
      .innerJoin(engagements, eq(engagements.id, complianceInstances.engagementId))
      .innerJoin(
        complianceObligations,
        eq(complianceObligations.id, complianceInstances.obligationId),
      )
      .leftJoin(complianceInstanceWorkflow, eq(complianceInstanceWorkflow.instanceId, complianceInstances.id))
      .where(inArray(complianceInstances.dueDate, [dueYesterday, ...ahead.map(([d]) => d)]));

    const out: ComplianceNudgeRow[] = [];
    for (const row of rows) {
      // Soft-deleted projects are hidden everywhere else — do not message them.
      if (row.deletedAt) continue;
      if (row.status === 'filed') continue;
      // Before the certificate the calendar is projected from the expected COI date; nothing is
      // really due yet, so nobody is messaged. A period marked not applicable is not chased either.
      if (!row.incorporationDate) continue;
      if (row.stage === 'not-applicable') continue;
      const base = {
        instanceId: row.instanceId,
        engagementDbId: row.engagementDbId,
        companyName: row.companyName,
        obligationName: row.obligationName,
        dueDate: row.dueDate,
        frequency: row.frequency,
      };
      if (row.dueDate === dueYesterday) {
        out.push({ kind: 'compliance_overdue', daysToDue: -1, ...base });
        continue;
      }
      const days = daysTo.get(row.dueDate);
      if (days === undefined) continue;
      out.push({
        kind: row.frequency === 'monthly' ? 'compliance_due_monthly' : 'compliance_due_quarterly',
        daysToDue: days,
        ...base,
      });
    }
    return out;
  } catch (err) {
    console.error('[compliance] nudge scan failed', err);
    return [];
  }
}

export interface ComplianceNudgeRow {
  kind: 'compliance_due_monthly' | 'compliance_due_quarterly' | 'compliance_overdue';
  instanceId: string;
  engagementDbId: string;
  companyName: string;
  obligationName: string;
  dueDate: string;
  frequency: string;
  /** IST days from today to the due date; -1 for the overdue nudge. */
  daysToDue: number;
}
