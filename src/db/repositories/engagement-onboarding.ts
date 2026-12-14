import 'server-only';
import { asc, eq, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { complianceInstances, complianceObligations, engagementOnboarding } from '@/db/schema';
import type {
  EngagementOnboardingRow,
  OnboardingStartPhase,
  OnboardingStatus,
  OnboardingStepKeyDb,
  OnboardingStepStatus,
  OnboardingSteps,
} from '@/db/schema-onboarding';
import type { AuthContext } from '@/auth/guards';
import { isStaffRole } from '@/lib/auth';
import { appEngagementId, engagementDbId } from '@/lib/projects/legacy-engagement-ids';
import {
  START_POINT_STAGE,
  defaultTrackFrom,
  heldRegistrationsOf,
  startPointChecklistState,
  startPointOfStage,
  type HeldRegistration,
  type StartPoint,
} from '@/lib/projects/start-point';
import { checklistStateFromRow, getEngagementById } from './engagements/read';
import { updateChecklistState, updateEngagement } from './engagements/write';
import type { EngagementDbRow } from './engagements/scope';
import { holdsBox } from '@/lib/access/effective';

/**
 * CLIENT ONBOARDING — one row per project that joins at a later start (migration 0081): its start
 * phase, the status of each onboarding step, the SharePoint evidence root and when it went live.
 *
 * Access follows the engagements repository: a project is reachable only through
 * `getEngagementById`, so admins see every project, managers their own and project leads the
 * ones they lead. Clients, developers and partners never see onboarding. Staff who reach the
 * project may edit its onboarding (the start point, registrations held, the calendar build);
 * only admins and managers publish and mark a project live (`canPublish`).
 *
 * Imports `engagements/read` and `engagements/write` directly, not the folder's index, because
 * `engagements/client-provisioning.ts` calls this file and the index re-exports it.
 */

export type OnboardingStepKey = OnboardingStepKeyDb;

export interface OnboardingEvidenceRoot {
  driveId: string;
  itemId: string;
  path?: string | null;
}

/** What the onboarding page reads (`GET /api/engagements/:id/onboarding`). */
export interface OnboardingState {
  /** The app id of the engagement (the id the routes take). */
  engagementId: string;
  companyName: string;
  slug: string | null;
  stage: string;
  /** The start recorded on the onboarding row, else the one the stage stands for. */
  startPoint: StartPoint;
  incorporationDate: string | null;
  complianceStartOn: string | null;
  cin: string | null;
  pan: string | null;
  /** Registrations the checklist records as held. */
  registrations: HeldRegistration[];
  /** Null until onboarding has started for this project. */
  onboarding: {
    startPhase: OnboardingStartPhase;
    status: OnboardingStatus;
    steps: OnboardingSteps;
    evidenceRoot: OnboardingEvidenceRoot | null;
    createdAt: string;
    updatedAt: string;
    liveAt: string | null;
  } | null;
  canEdit: boolean;
  canPublish: boolean;
}

/** One obligation's periods on the calendar, for the Build calendar step. */
export interface OnboardingCalendarCount {
  obligationId: string;
  particular: string;
  frequency: string | null;
  total: number;
  filed: number;
  firstPeriod: string | null;
  firstDue: string | null;
  lastDue: string | null;
}

export interface ApplyStartInput {
  startPoint: StartPoint;
  incorporationDate?: string | null;
  /** First of a month. Missing keeps the stored date, or sets 1 April of this financial year. */
  trackFrom?: string | null;
  /** When given, replaces the registrations recorded as held. */
  registrations?: HeldRegistration[];
  cin?: string | null;
  pan?: string | null;
}

const ONBOARDING_STEP_KEYS: readonly OnboardingStepKey[] = ['start', 'registrations', 'profile', 'calendar', 'import', 'history', 'evidence', 'live'];

export function isOnboardingStepKey(value: string): value is OnboardingStepKey {
  return (ONBOARDING_STEP_KEYS as readonly string[]).includes(value);
}

/** Staff working on their own behalf; a chat read copy never writes. */
function mayEdit(ctx: AuthContext): boolean {
  return isStaffRole(ctx.role) && !ctx.chat;
}

function mayPublish(ctx: AuthContext): boolean {
  // Zoho profiles (Z4): the Onboarding edit box decides who may publish.
  return holdsBox(ctx, 'onboarding.edit') && !ctx.chat;
}

/** The engagement when this person may see its onboarding, else null. */
async function reachable(ctx: AuthContext, engagementId: string): Promise<EngagementDbRow | null> {
  if (!isStaffRole(ctx.role)) return null;
  return getEngagementById(ctx, engagementDbId(engagementId));
}

async function reachableForEdit(ctx: AuthContext, engagementId: string): Promise<EngagementDbRow> {
  if (!mayEdit(ctx)) throw new Error('not_permitted');
  const row = await reachable(ctx, engagementId);
  if (!row) throw new Error('not_found');
  return row;
}

const todayIst = (now = new Date()) => new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);

function stepEntry(ctx: AuthContext, status: OnboardingStepStatus, note?: string | null) {
  return { status, at: new Date().toISOString(), by: ctx.name || ctx.email, ...(note?.trim() ? { note: note.trim() } : {}) };
}

function toState(ctx: AuthContext, eng: EngagementDbRow, row: EngagementOnboardingRow | null): OnboardingState {
  const state = checklistStateFromRow(eng);
  const certificate = state['pre-12']?.responses ?? {};
  return {
    engagementId: appEngagementId(eng.id),
    companyName: eng.companyName,
    slug: eng.slug ?? null,
    stage: eng.stage,
    startPoint: row?.startPhase ?? startPointOfStage(eng.stage),
    incorporationDate: eng.incorporationDate ?? null,
    complianceStartOn: eng.complianceStartOn ?? null,
    cin: certificate.cin?.trim() || null,
    pan: certificate.pan?.trim() || null,
    registrations: heldRegistrationsOf(state),
    onboarding: row
      ? {
          startPhase: row.startPhase,
          status: row.status,
          steps: row.steps ?? {},
          evidenceRoot: row.evidenceRootItemId
            ? { driveId: row.evidenceRootDriveId ?? '', itemId: row.evidenceRootItemId, path: row.evidenceRootPath ?? null }
            : null,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
          liveAt: row.liveAt ? row.liveAt.toISOString() : null,
        }
      : null,
    canEdit: mayEdit(ctx),
    canPublish: mayPublish(ctx),
  };
}

async function onboardingRow(engagementDbIdValue: string): Promise<EngagementOnboardingRow | null> {
  const [row] = await db.select().from(engagementOnboarding).where(eq(engagementOnboarding.engagementId, engagementDbIdValue)).limit(1);
  return row ?? null;
}

/** The onboarding of one project, or null when it is not reachable for this person. */
export async function getOnboarding(ctx: AuthContext, engagementId: string): Promise<OnboardingState | null> {
  const eng = await reachable(ctx, engagementId);
  if (!eng) return null;
  return toState(ctx, eng, await onboardingRow(eng.id));
}

/**
 * Creates or updates the onboarding row and merges step entries into it, in one locked
 * transaction so two saves never drop each other's step.
 */
async function writeOnboarding(
  ctx: AuthContext,
  engagementDbIdValue: string,
  change: {
    startPhase?: OnboardingStartPhase;
    steps?: OnboardingSteps;
    status?: OnboardingStatus;
    liveAt?: Date | null;
    evidenceRoot?: OnboardingEvidenceRoot | null;
  },
): Promise<void> {
  await db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(engagementOnboarding)
      .where(eq(engagementOnboarding.engagementId, engagementDbIdValue))
      .for('update');
    const now = new Date();
    const root =
      change.evidenceRoot === undefined
        ? {}
        : {
            evidenceRootDriveId: change.evidenceRoot?.driveId ?? null,
            evidenceRootItemId: change.evidenceRoot?.itemId ?? null,
            evidenceRootPath: change.evidenceRoot?.path ?? null,
          };
    if (!current) {
      if (!change.startPhase) throw new Error('onboarding_not_started');
      await tx.insert(engagementOnboarding).values({
        engagementId: engagementDbIdValue,
        startPhase: change.startPhase,
        status: change.status ?? 'in_progress',
        steps: change.steps ?? {},
        createdBy: ctx.userId,
        liveAt: change.liveAt ?? null,
        ...root,
      });
      return;
    }
    await tx
      .update(engagementOnboarding)
      .set({
        ...(change.startPhase ? { startPhase: change.startPhase } : {}),
        ...(change.status ? { status: change.status } : {}),
        ...(change.liveAt !== undefined ? { liveAt: change.liveAt } : {}),
        steps: { ...(current.steps ?? {}), ...(change.steps ?? {}) },
        updatedAt: now,
        ...root,
      })
      .where(eq(engagementOnboarding.engagementId, engagementDbIdValue));
  });
}

/**
 * Records the onboarding of a project just created at a later start (called by
 * `createProjectWithClient`). The start step is done; the registrations step too when the create
 * form recorded registrations held.
 */
export async function recordOnboardingStart(
  ctx: AuthContext,
  engagementDbIdValue: string,
  input: { startPhase: OnboardingStartPhase; registrationsRecorded: boolean },
): Promise<void> {
  if (!mayEdit(ctx)) throw new Error('not_permitted');
  const steps: OnboardingSteps = {
    start: stepEntry(ctx, 'done', 'Set when the project was created.'),
    ...(input.registrationsRecorded ? { registrations: stepEntry(ctx, 'done', 'Recorded when the project was created.') } : {}),
  };
  await writeOnboarding(ctx, engagementDbIdValue, { startPhase: input.startPhase, steps });
}

/**
 * Applies a start point to an existing project (the page's Start point and Registrations held
 * steps): the stage, the incorporation date, the track-from month, the checklist steps done before
 * onboarding and the registrations held. Starts onboarding when the project has none yet. Asks for
 * the calendar to be rebuilt when a date or the stage changed.
 */
export async function applyOnboardingStart(ctx: AuthContext, engagementId: string, input: ApplyStartInput): Promise<OnboardingState> {
  const eng = await reachableForEdit(ctx, engagementId);
  if (input.startPoint !== 'incorporation' && !(input.incorporationDate ?? eng.incorporationDate)) {
    throw new Error('incorporation_date_required');
  }
  const stage = START_POINT_STAGE[input.startPoint];
  const incorporationDate = input.incorporationDate ?? eng.incorporationDate ?? null;
  const complianceStartOn =
    input.startPoint === 'incorporation'
      ? eng.complianceStartOn ?? null
      : input.trackFrom ?? eng.complianceStartOn ?? defaultTrackFrom(todayIst());

  const before = checklistStateFromRow(eng);
  const registrations = input.registrations ?? heldRegistrationsOf(before);
  await updateChecklistState(ctx, eng.id, (current) =>
    startPointChecklistState(
      {
        startPoint: input.startPoint,
        incorporationDate,
        companyName: eng.subsidiaryLegalName || eng.companyName,
        cin: input.cin,
        pan: input.pan,
        registrations,
      },
      (current ?? {}) as Parameters<typeof startPointChecklistState>[1],
    ),
  );
  await updateEngagement(ctx, eng.id, { stage, incorporationDate, complianceStartOn });

  await writeOnboarding(ctx, eng.id, {
    startPhase: input.startPoint,
    steps: {
      start: stepEntry(ctx, 'done'),
      ...(input.registrations ? { registrations: stepEntry(ctx, 'done') } : {}),
    },
  });

  const changed =
    eng.stage !== stage || (eng.incorporationDate ?? null) !== incorporationDate || (eng.complianceStartOn ?? null) !== complianceStartOn || Boolean(input.registrations);
  if (changed) {
    const { requestComplianceRegenerate } = await import('@/lib/compliance/regenerate-event');
    await requestComplianceRegenerate(eng.id);
  }
  const fresh = await reachable(ctx, engagementId);
  return toState(ctx, fresh ?? eng, await onboardingRow(eng.id));
}

/** Marks one onboarding step. Marking the project live goes through `markOnboardingLive`. */
export async function markOnboardingStep(
  ctx: AuthContext,
  engagementId: string,
  key: OnboardingStepKey,
  status: OnboardingStepStatus,
  note?: string | null,
): Promise<OnboardingState> {
  if (key === 'live') throw new Error('use_mark_live');
  const eng = await reachableForEdit(ctx, engagementId);
  await writeOnboarding(ctx, eng.id, { steps: { [key]: stepEntry(ctx, status, note) } });
  return toState(ctx, eng, await onboardingRow(eng.id));
}

/** Sets or clears the SharePoint folder the evidence crawl reads. */
export async function setEvidenceRoot(ctx: AuthContext, engagementId: string, root: OnboardingEvidenceRoot | null): Promise<OnboardingState> {
  const eng = await reachableForEdit(ctx, engagementId);
  await writeOnboarding(ctx, eng.id, { evidenceRoot: root });
  return toState(ctx, eng, await onboardingRow(eng.id));
}

/** Admins and managers mark a project live: onboarding is finished and the project runs as usual. */
export async function markOnboardingLive(ctx: AuthContext, engagementId: string): Promise<OnboardingState> {
  if (!mayPublish(ctx)) throw new Error('not_permitted');
  const eng = await reachableForEdit(ctx, engagementId);
  const now = new Date();
  await writeOnboarding(ctx, eng.id, { status: 'live', liveAt: now, steps: { live: stepEntry(ctx, 'done') } });
  return toState(ctx, eng, await onboardingRow(eng.id));
}

/** The calendar's periods per obligation for one project, as the Build calendar step shows them. */
export async function onboardingCalendarCounts(ctx: AuthContext, engagementId: string): Promise<OnboardingCalendarCount[] | null> {
  const eng = await reachable(ctx, engagementId);
  if (!eng) return null;
  const rows = await db
    .select({
      obligationId: complianceInstances.obligationId,
      particular: complianceObligations.particular,
      frequency: complianceObligations.frequency,
      total: sql<number>`count(*)::int`,
      filed: sql<number>`(count(*) filter (where ${complianceInstances.status} = 'filed'))::int`,
      firstPeriod: sql<string | null>`min(${complianceInstances.periodStart})::text`,
      firstDue: sql<string | null>`min(${complianceInstances.dueDate})::text`,
      lastDue: sql<string | null>`max(${complianceInstances.dueDate})::text`,
    })
    .from(complianceInstances)
    .leftJoin(complianceObligations, eq(complianceObligations.id, complianceInstances.obligationId))
    .where(eq(complianceInstances.engagementId, eng.id))
    .groupBy(complianceInstances.obligationId, complianceObligations.particular, complianceObligations.frequency)
    .orderBy(asc(complianceObligations.particular));
  return rows.map((r) => ({
    obligationId: r.obligationId,
    particular: r.particular ?? r.obligationId,
    frequency: r.frequency ?? null,
    total: Number(r.total),
    filed: Number(r.filed),
    firstPeriod: r.firstPeriod,
    firstDue: r.firstDue,
    lastDue: r.lastDue,
  }));
}

/**
 * Builds the project's compliance calendar now, inside the request (production has no Inngest
 * keys), then marks the calendar step done and returns the periods per obligation. The
 * generator is the same one the 06:00 job runs, limited to this project.
 */
export async function buildOnboardingCalendar(
  ctx: AuthContext,
  engagementId: string,
): Promise<{ counts: OnboardingCalendarCount[]; onboarding: OnboardingState }> {
  const eng = await reachableForEdit(ctx, engagementId);
  if (!eng.incorporationDate && !eng.expectedCoiOn) throw new Error('incorporation_date_required');
  const { systemGenerateComplianceInstances } = await import('@/db/repositories/compliance');
  await systemGenerateComplianceInstances(new Date(), { engagementDbId: eng.id });
  const counts = (await onboardingCalendarCounts(ctx, engagementId)) ?? [];
  const periods = counts.reduce((n, c) => n + c.total, 0);
  const row = await onboardingRow(eng.id);
  if (row) {
    await writeOnboarding(ctx, eng.id, { steps: { calendar: stepEntry(ctx, 'done', `${periods} periods across ${counts.length} obligations.`) } });
  }
  return { counts, onboarding: toState(ctx, eng, await onboardingRow(eng.id)) };
}
