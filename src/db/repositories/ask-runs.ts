import 'server-only';

import { and, desc, eq, gt, inArray, isNull, lt, max, ne, or, sql } from 'drizzle-orm';
import type { AuthContext } from '@/auth/guards';
import { db } from '@/db/client';
import { ACTOR_PROFILE_COLUMNS, actorContextOf } from '@/db/repositories/actor-context';
import { assertEngagementAccess } from '@/db/repositories/engagements';
import { profiles } from '@/db/schema';
import { askRuns, askRunSteps } from '@/db/schema-ask';
import { AskForbiddenError, assertAskRole } from '@/lib/ask/access';
import type { JsonValue } from '@/lib/ask/changeset/types';
import { maskIdentityNumbers } from '@/lib/ask/mask';

/**
 * Traces of fixed workflows and, later, agent runs. Every run acts as the person who started it, and
 * only that person reads it: `profile_id = ctx.userId` is in every query. The goal and every step
 * pass through the mask, so a stored trace holds no identity number.
 */
export type AskRunRow = typeof askRuns.$inferSelect;

/** A `\u0000` escape that is not itself an escaped backslash. Postgres jsonb rejects it, and PDF text can hold it. */
const NUL_ESCAPE = /(?<!\\)((?:\\\\)*)\\u0000/g;

function maskJson(value: JsonValue | undefined): JsonValue | undefined {
  return value === undefined
    ? undefined
    : (JSON.parse(maskIdentityNumbers(JSON.stringify(value)).replace(NUL_ESCAPE, '$1')) as JsonValue);
}

/** Postgres text columns reject NUL too. */
const noNul = (text: string | undefined) => text?.replaceAll('\u0000', '');

/** A unique violation (Postgres 23505), as Drizzle or the driver reports it. */
function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: unknown; cause?: { code?: unknown } } | null;
  return e?.code === '23505' || e?.cause?.code === '23505';
}

export async function createAskRun(
  ctx: AuthContext,
  input: {
    conversationId: string | null;
    workflow: string;
    goal: string;
    budgetTokens: number;
    status?: 'running' | 'queued';
    state?: JsonValue;
    /** `agent` for the agent loop (src/lib/ask/agent); every other run is a fixed workflow. */
    kind?: 'fixed_workflow' | 'agent';
  },
): Promise<AskRunRow> {
  assertAskRole(ctx);
  // A queued run (a drop) has not started: `started_at` is set when the person presses start.
  const queued = input.status === 'queued';
  const [row] = await db
    .insert(askRuns)
    .values({
      profileId: ctx.userId,
      conversationId: input.conversationId,
      kind: input.kind ?? 'fixed_workflow',
      workflow: input.workflow,
      status: queued ? 'queued' : 'running',
      goal: maskIdentityNumbers(input.goal).slice(0, 2000),
      budgetTokens: input.budgetTokens,
      ...(input.state !== undefined ? { state: maskJson(input.state) } : {}),
      startedAt: queued ? null : new Date(),
    })
    .returning();
  return row!;
}

/** The person's own run, or null for anyone else's. */
export async function getOwnAskRun(ctx: AuthContext, runId: string): Promise<AskRunRow | null> {
  assertAskRole(ctx);
  const [row] = await db
    .select()
    .from(askRuns)
    .where(and(eq(askRuns.id, runId), eq(askRuns.profileId, ctx.userId)))
    .limit(1);
  return row ?? null;
}

/**
 * Marks a queued run as started, once: only a run that is still queued and was never started moves,
 * so a second press of "start" or a replayed request does nothing. Returns false when it did not move.
 */
export async function startQueuedAskRun(ctx: AuthContext, runId: string, patch: { goal: string; state: JsonValue }): Promise<boolean> {
  assertAskRole(ctx);
  const rows = await db
    .update(askRuns)
    .set({ goal: maskIdentityNumbers(patch.goal).slice(0, 2000), state: maskJson(patch.state), startedAt: new Date() })
    .where(and(eq(askRuns.id, runId), eq(askRuns.profileId, ctx.userId), eq(askRuns.status, 'queued'), isNull(askRuns.startedAt)))
    .returning({ id: askRuns.id });
  return rows.length > 0;
}

/**
 * Rebuilds the AuthContext of the person who owns a run, for a background job. The profile is read
 * again, so a person who was disabled or changed role since does not keep their old reach: an
 * inactive profile, an unknown role or a lead without an intern id gets null, as the request guard
 * would give (`actorContextOf`). System-level on purpose: the job has no session, and the run id is
 * all it carries.
 */
export async function askRunActor(runId: string): Promise<{ ctx: AuthContext; run: AskRunRow } | null> {
  const [found] = await db
    .select({ run: askRuns, person: ACTOR_PROFILE_COLUMNS })
    .from(askRuns)
    .innerJoin(profiles, eq(profiles.id, askRuns.profileId))
    .where(eq(askRuns.id, runId))
    .limit(1);
  if (!found) return null;
  const ctx = actorContextOf(found.person);
  return ctx ? { ctx, run: found.run } : null;
}

/** How long a queued or running drop counts as active; an older one is treated as stuck. */
const ACTIVE_HOURS = 6;

/** The drop still working in this conversation, so a reopened panel picks the progress poll back up. */
export async function findActiveAskRun(ctx: AuthContext, conversationId: string, now: Date): Promise<AskRunRow | null> {
  assertAskRole(ctx);
  const [row] = await db
    .select()
    .from(askRuns)
    .where(
      and(
        eq(askRuns.profileId, ctx.userId),
        eq(askRuns.conversationId, conversationId),
        // Only a drop runs in the background; a chat run left 'running' by a dropped stream must not
        // make the panel poll it. The literal matches DROP_WORKFLOW in src/lib/ask/drop/types.ts.
        eq(askRuns.workflow, 'drop'),
        inArray(askRuns.status, ['queued', 'running']),
        gt(askRuns.createdAt, new Date(now.getTime() - ACTIVE_HOURS * 3_600_000)),
      ),
    )
    .orderBy(desc(askRuns.createdAt))
    .limit(1);
  return row ?? null;
}

/**
 * A fill still open on this card for this person (running, or waiting on the page), so a second
 * "Fill into app" does not start a second run over the same rows. Older than ACTIVE_HOURS counts as
 * stuck. The literal matches FILL_WORKFLOW in src/lib/ask/fill/types.ts.
 */
export async function findOpenAskFillRun(ctx: AuthContext, changesetId: string, now: Date): Promise<AskRunRow | null> {
  assertAskRole(ctx);
  const [row] = await db
    .select()
    .from(askRuns)
    .where(
      and(
        eq(askRuns.profileId, ctx.userId),
        eq(askRuns.workflow, 'fill'),
        inArray(askRuns.status, ['running', 'waiting_user']),
        sql`${askRuns.state}->>'changesetId' = ${changesetId}`,
        gt(askRuns.createdAt, new Date(now.getTime() - ACTIVE_HOURS * 3_600_000)),
      ),
    )
    .orderBy(desc(askRuns.createdAt))
    .limit(1);
  return row ?? null;
}

/** How long a settled drop still answers "is it done?" in its conversation. */
const RECENT_DROP_MINUTES = 30;

/**
 * The drop this conversation is talking about: one still queued or running, one still asking "Where
 * should these go?", or one that settled in the last half hour (a card waiting, done or failed). The
 * chat answers "show me the progress" from it instead of guessing. Only the run's own person reads it.
 */
export async function findRecentAskDropRun(ctx: AuthContext, conversationId: string, now: Date): Promise<AskRunRow | null> {
  assertAskRole(ctx);
  const [row] = await db
    .select()
    .from(askRuns)
    .where(
      and(
        eq(askRuns.profileId, ctx.userId),
        eq(askRuns.conversationId, conversationId),
        // The literal matches DROP_WORKFLOW in src/lib/ask/drop/types.ts.
        eq(askRuns.workflow, 'drop'),
        or(
          // Still working, or still waiting on the person's "Where should these go?" answer.
          and(inArray(askRuns.status, ['queued', 'running', 'waiting_reply']), gt(askRuns.createdAt, new Date(now.getTime() - ACTIVE_HOURS * 3_600_000))),
          gt(askRuns.updatedAt, new Date(now.getTime() - RECENT_DROP_MINUTES * 60_000)),
        ),
      ),
    )
    .orderBy(desc(askRuns.createdAt))
    .limit(1);
  return row ?? null;
}

/**
 * Adds what one step of a background run spent to the run's totals. Each Inngest step meters its own
 * calls, so the totals are added, never overwritten, and the budget check sees every step.
 */
export async function addAskRunUsage(
  ctx: AuthContext,
  runId: string,
  usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; model?: string | null },
): Promise<void> {
  await db
    .update(askRuns)
    .set({
      inputTokens: sql`${askRuns.inputTokens} + ${usage.inputTokens}`,
      outputTokens: sql`${askRuns.outputTokens} + ${usage.outputTokens}`,
      cacheReadTokens: sql`${askRuns.cacheReadTokens} + ${usage.cacheReadTokens}`,
      cacheWriteTokens: sql`${askRuns.cacheWriteTokens} + ${usage.cacheWriteTokens}`,
      ...(usage.model ? { model: usage.model } : {}),
    })
    .where(and(eq(askRuns.id, runId), eq(askRuns.profileId, ctx.userId)));
}

/** Locks a run to one engagement, after a repository call confirms the person can reach it. */
export async function lockAskRun(ctx: AuthContext, runId: string, engagementId: string): Promise<boolean> {
  const access = await assertEngagementAccess(ctx, engagementId);
  if (!access.ok) throw new AskForbiddenError('That project is not available.');
  const rows = await db
    .update(askRuns)
    .set({ engagementId: access.dbId })
    .where(and(eq(askRuns.id, runId), eq(askRuns.profileId, ctx.userId)))
    .returning({ id: askRuns.id });
  return rows.length > 0;
}

/**
 * Updates the person's own run. A cancelled run is final: no later write moves it (a job step that
 * was already working when the person pressed Cancel cannot write its status over the cancel).
 */
export async function updateAskRun(
  ctx: AuthContext,
  runId: string,
  patch: Partial<Pick<AskRunRow, 'status' | 'error' | 'model' | 'turns' | 'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'cacheWriteTokens' | 'finishedAt' | 'startedAt'>> & { state?: JsonValue },
): Promise<void> {
  const { state, error, ...rest } = patch;
  await db
    .update(askRuns)
    .set({
      ...rest,
      ...(error !== undefined ? { error: error === null ? null : maskIdentityNumbers(error).slice(0, 2000) } : {}),
      ...(state !== undefined ? { state: maskJson(state) } : {}),
    })
    .where(and(eq(askRuns.id, runId), eq(askRuns.profileId, ctx.userId), ne(askRuns.status, 'cancelled')));
}

/** The statuses in which a background run is still working. */
const WORKING = ['queued', 'running'];

/**
 * The heartbeat of a run that works inside the web server (no Inngest): it moves `updated_at` and
 * marks the state `inline: true`, so the stale check knows a short silence means the server
 * stopped. The flag is merged into the stored JSON in one statement, so it never overwrites what a
 * step wrote. Returns false once the run no longer works (settled, failed or not the person's).
 */
export async function touchInlineAskRun(ctx: AuthContext, runId: string): Promise<boolean> {
  const rows = await db
    .update(askRuns)
    .set({ updatedAt: new Date(), state: sql`coalesce(${askRuns.state}, '{}'::jsonb) || '{"inline":true}'::jsonb` })
    .where(and(eq(askRuns.id, runId), eq(askRuns.profileId, ctx.userId), inArray(askRuns.status, WORKING)))
    .returning({ id: askRuns.id });
  return rows.length > 0;
}

/**
 * Takes a stopped run for recovery, once: only a run still working and silent since before
 * `staleBefore` moves, and the move itself is new activity. Two requests that see the same stopped
 * run at the same moment cannot both take it, because Postgres checks the condition again on the
 * locked row. Returns false when the run moved or another request took it.
 */
export async function claimStaleAskRun(ctx: AuthContext, runId: string, staleBefore: Date): Promise<boolean> {
  const rows = await db
    .update(askRuns)
    .set({ updatedAt: new Date() })
    .where(and(eq(askRuns.id, runId), eq(askRuns.profileId, ctx.userId), inArray(askRuns.status, WORKING), lt(askRuns.updatedAt, staleBefore)))
    .returning({ id: askRuns.id });
  return rows.length > 0;
}

/** The statuses an agent run can be cancelled from. */
const CANCELLABLE = ['queued', 'running', 'waiting_reply', 'waiting_approval'];

/**
 * Cancels the person's own open agent run, once (Phase 4 controls). Returns the run as it was before
 * the cancel, or null when it is not theirs, not an agent run, or already ended.
 */
export async function cancelAskRun(ctx: AuthContext, runId: string, reason = 'cancelled by the person'): Promise<AskRunRow | null> {
  assertAskRole(ctx);
  const before = await getOwnAskRun(ctx, runId);
  if (!before || before.kind !== 'agent' || !CANCELLABLE.includes(before.status)) return null;
  const rows = await db
    .update(askRuns)
    .set({ status: 'cancelled', error: reason.slice(0, 200), finishedAt: new Date() })
    .where(and(eq(askRuns.id, runId), eq(askRuns.profileId, ctx.userId), eq(askRuns.kind, 'agent'), eq(askRuns.status, before.status)))
    .returning({ id: askRuns.id });
  return rows.length > 0 ? before : null;
}

const WAITING_HOURS = 24;

/** A question the chat asked this person in this conversation, still open. */
export async function findWaitingAskRun(ctx: AuthContext, conversationId: string, now: Date): Promise<AskRunRow | null> {
  assertAskRole(ctx);
  const [row] = await db
    .select()
    .from(askRuns)
    .where(
      and(
        eq(askRuns.profileId, ctx.userId),
        eq(askRuns.conversationId, conversationId),
        eq(askRuns.status, 'waiting_reply'),
        gt(askRuns.createdAt, new Date(now.getTime() - WAITING_HOURS * 3_600_000)),
      ),
    )
    .orderBy(desc(askRuns.createdAt))
    .limit(1);
  return row ?? null;
}

export async function appendAskRunStep(
  ctx: AuthContext,
  runId: string,
  step: { kind: 'model' | 'tool' | 'check' | 'approval'; name: string; label?: string; status?: string; input?: JsonValue; output?: JsonValue; changesetId?: string },
): Promise<void> {
  const input = maskJson(step.input);
  const output = maskJson(step.output);
  // Two steps of one run can be written at the same time (files read side by side); the one that
  // loses the next ordinal reads it again rather than failing the run.
  for (let attempt = 0; ; attempt++) {
    const [own] = await db
      .select({ id: askRuns.id, last: max(askRunSteps.ordinal) })
      .from(askRuns)
      .leftJoin(askRunSteps, eq(askRunSteps.runId, askRuns.id))
      .where(and(eq(askRuns.id, runId), eq(askRuns.profileId, ctx.userId)))
      .groupBy(askRuns.id);
    if (!own) return;
    try {
      await db.insert(askRunSteps).values({
        runId,
        ordinal: (own.last ?? -1) + 1,
        kind: step.kind,
        name: noNul(step.name) ?? step.name,
        label: noNul(step.label),
        status: step.status ?? 'done',
        input,
        output,
        changesetId: step.changesetId,
      });
      return;
    } catch (err) {
      if (attempt >= 4 || !isUniqueViolation(err)) throw err;
    }
  }
}
