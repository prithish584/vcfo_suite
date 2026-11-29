import 'server-only';

import { and, asc, desc, eq, isNull, or, sql, type SQL } from 'drizzle-orm';
import { db } from '@/db/client';
import { engagements } from '@/db/schema';
import { askEvalCases, askMemories } from '@/db/schema-ask';
import type { AuthContext } from '@/auth/guards';
import { isFirmWideAdmin } from '@/lib/auth';
import { AskForbiddenError, assertAskRole } from '@/lib/ask/access';
import { MEMORY_LIMITS, type MemoryKind, type MemoryScope, type MemorySource, type MemoryStatus, type MemoryValue, type PromptMemory, type SharedMemory } from '@/lib/ask/memory/memory';
import { isSpecialistId, specialistName } from '@/lib/ask/memory/specialist';
import { assertEngagementAccess } from '@/db/repositories/engagements';

/**
 * ASK VCFO MEMORY (`ask_memories`, `ask_eval_cases`).
 *
 * >>> ACCESS CONTROL (Path A) <<<
 * - A person's own row (`profile_id` = them) is theirs alone to read, switch off and delete.
 * - A shared row (project, agent or firm) is `proposed` until a firm admin or super admin
 *   approves it. Only they list, approve, edit, reject or switch off shared rows.
 * - A project row needs access to that project, checked with `assertEngagementAccess`, both to
 *   propose it and to have it placed in a prompt.
 * - An agent row (a specialist's playbook) names a catalog task in `agent_id`. It is read only
 *   into a run working as that task, never into another agent's run or a plain chat answer.
 * - A client may keep personal preferences and nothing else.
 * - A memory is text. Nothing here grants a permission, and no caller may treat a row as one.
 */

export type AskMemoryRow = typeof askMemories.$inferSelect;
export type AskEvalCaseRow = typeof askEvalCases.$inferSelect;

export const scopeOfRow = (row: Pick<AskMemoryRow, 'profileId' | 'engagementId' | 'agentId'>): MemoryScope =>
  row.profileId ? 'me' : row.engagementId ? 'project' : row.agentId ? 'agent' : 'firm';

const textOf = (value: unknown): string => (value && typeof value === 'object' && 'text' in value ? String((value as MemoryValue).text) : '');

function assertReviewer(ctx: AuthContext): void {
  assertAskRole(ctx);
  if (!isFirmWideAdmin(ctx.role)) throw new AskForbiddenError('Only firm admins review what Ask VCFO remembers');
}

export interface ProposeMemoryInput {
  kind: MemoryKind;
  scope: MemoryScope;
  key: string;
  value: MemoryValue;
  source: MemorySource;
  engagementId?: string | null;
  agentId?: string | null;
  sourceMessageId?: string | null;
  sourceRowId?: string | null;
}

/**
 * Saves a memory. A person's own row is approved at once; a shared row is `proposed`. Saving the
 * same sentence in the same scope again updates the row instead of adding one, and a rejected row
 * stays rejected so the same suggestion does not come back.
 */
export async function proposeMemory(ctx: AuthContext, input: ProposeMemoryInput): Promise<{ id: string; status: MemoryStatus } | null> {
  assertAskRole(ctx);
  if (ctx.role === 'client' && input.scope !== 'me') throw new AskForbiddenError('A client keeps personal preferences only');

  let engagementId: string | null = null;
  if (input.scope === 'project') {
    if (!input.engagementId) return null;
    const access = await assertEngagementAccess(ctx, input.engagementId);
    if (!access.ok) throw new AskForbiddenError('This project is not yours');
    engagementId = access.dbId;
  }
  const profileId = input.scope === 'me' ? ctx.userId : null;
  const agentId = input.scope === 'agent' && isSpecialistId(input.agentId) ? input.agentId : null;
  if (input.scope === 'agent' && !agentId) return null;
  const status: MemoryStatus = input.scope === 'me' ? 'approved' : 'proposed';

  const [row] = await db
    .insert(askMemories)
    .values({
      kind: input.kind,
      profileId,
      engagementId,
      agentId,
      key: input.key,
      value: input.value as never,
      status,
      source: input.source,
      sourceMessageId: input.sourceMessageId ?? null,
      sourceRowId: input.sourceRowId ?? null,
      createdById: ctx.userId,
    })
    .onConflictDoUpdate({
      target: [askMemories.kind, askMemories.profileId, askMemories.engagementId, askMemories.agentId, askMemories.key],
      set: { value: input.value as never, version: sql`${askMemories.version} + 1` },
    })
    .returning({ id: askMemories.id, status: askMemories.status });
  return row ? { id: row.id, status: row.status as MemoryStatus } : null;
}

/**
 * The review queue and the list of shared rows. Firm admins only. Who proposed a row is not returned.
 * `agentId` narrows the list to one specialist's playbook.
 */
export async function listSharedMemories(ctx: AuthContext, status: MemoryStatus, filter: { agentId?: string | null } = {}): Promise<SharedMemory[]> {
  assertReviewer(ctx);
  const conditions: SQL[] = [isNull(askMemories.profileId), eq(askMemories.status, status)];
  if (filter.agentId) conditions.push(eq(askMemories.agentId, filter.agentId));
  const rows = await db
    .select({ memory: askMemories, companyName: engagements.companyName })
    .from(askMemories)
    .leftJoin(engagements, eq(engagements.id, askMemories.engagementId))
    .where(and(...conditions))
    .orderBy(desc(askMemories.createdAt))
    .limit(200);
  return rows.map(({ memory, companyName }) => ({
    id: memory.id,
    kind: memory.kind as MemoryKind,
    scope: scopeOfRow(memory),
    status: memory.status as MemoryStatus,
    enabled: memory.enabled,
    source: memory.source as MemorySource,
    value: { ...(memory.value as unknown as MemoryValue), text: textOf(memory.value) },
    companyName: companyName ?? null,
    agentId: memory.agentId ?? null,
    agentName: specialistName(memory.agentId),
    createdAt: memory.createdAt,
  }));
}

/**
 * A firm admin writes a rule straight into one specialist's playbook. The admin is the reviewer,
 * so the row is approved at once and marked as added by hand. Writing the same sentence again
 * approves and switches on the row that is there.
 */
export async function addAgentRule(ctx: AuthContext, input: { agentId: string; key: string; value: MemoryValue }): Promise<{ id: string } | null> {
  assertReviewer(ctx);
  if (!isSpecialistId(input.agentId)) return null;
  const now = new Date();
  const [row] = await db
    .insert(askMemories)
    .values({
      kind: 'rule',
      profileId: null,
      engagementId: null,
      agentId: input.agentId,
      key: input.key,
      value: input.value as never,
      status: 'approved',
      source: 'manual',
      createdById: ctx.userId,
      reviewedById: ctx.userId,
      reviewedAt: now,
    })
    .onConflictDoUpdate({
      target: [askMemories.kind, askMemories.profileId, askMemories.engagementId, askMemories.agentId, askMemories.key],
      set: { value: input.value as never, status: 'approved', enabled: true, reviewedById: ctx.userId, reviewedAt: now, version: sql`${askMemories.version} + 1` },
    })
    .returning({ id: askMemories.id });
  return row ?? null;
}

/** What the chat remembers for this person alone. */
export async function listMyMemories(ctx: AuthContext): Promise<AskMemoryRow[]> {
  assertAskRole(ctx);
  return db.select().from(askMemories).where(eq(askMemories.profileId, ctx.userId)).orderBy(desc(askMemories.createdAt)).limit(100);
}

export async function deleteMyMemory(ctx: AuthContext, id: string): Promise<boolean> {
  assertAskRole(ctx);
  const gone = await db.delete(askMemories).where(and(eq(askMemories.id, id), eq(askMemories.profileId, ctx.userId))).returning({ id: askMemories.id });
  return gone.length > 0;
}

export interface DecideMemoryInput {
  decision: 'approve' | 'reject';
  /** The reviewer's wording. The proposed sentence is kept when this is absent. */
  value?: MemoryValue;
  key?: string;
  /** Widen a project row to the whole firm, or keep it where it is. */
  scope?: 'keep' | 'firm';
  /** A question that must now be answered the right way. It becomes a regression case. */
  evalCase?: { question: string; expect: string; avoid?: string; shell?: string };
}

/** Approves or rejects a shared row. Approving with an `evalCase` also stores its regression case. */
export async function decideMemory(ctx: AuthContext, id: string, input: DecideMemoryInput): Promise<AskMemoryRow | null> {
  assertReviewer(ctx);
  const patch: Partial<typeof askMemories.$inferInsert> = {
    status: input.decision === 'approve' ? 'approved' : 'rejected',
    reviewedById: ctx.userId,
    reviewedAt: new Date(),
  };
  if (input.value && input.key) {
    patch.value = input.value as never;
    patch.key = input.key;
  }
  if (input.scope === 'firm') {
    patch.engagementId = null;
    patch.agentId = null;
  }
  const [row] = await db
    .update(askMemories)
    .set(patch)
    .where(and(eq(askMemories.id, id), isNull(askMemories.profileId)))
    .returning();
  if (!row) return null;
  if (input.decision === 'approve' && input.evalCase && input.evalCase.question.trim() && input.evalCase.expect.trim()) {
    // Approving the same rule again must not add a second copy of its test.
    await db.delete(askEvalCases).where(and(eq(askEvalCases.memoryId, row.id), eq(askEvalCases.question, input.evalCase.question.trim().slice(0, 500))));
    await db.insert(askEvalCases).values({
      memoryId: row.id,
      shell: input.evalCase.shell ?? 'admin',
      question: input.evalCase.question.trim().slice(0, 500),
      expect: input.evalCase.expect.trim().slice(0, 1000),
      avoid: (input.evalCase.avoid ?? '').trim().slice(0, 1000),
    });
  }
  return row;
}

/** Switches an approved shared row on or off. Firm admins only. A proposed or rejected row has no switch. */
export async function setMemoryEnabled(ctx: AuthContext, id: string, enabled: boolean): Promise<boolean> {
  assertReviewer(ctx);
  const done = await db
    .update(askMemories)
    .set({ enabled })
    .where(and(eq(askMemories.id, id), isNull(askMemories.profileId), eq(askMemories.status, 'approved')))
    .returning({ id: askMemories.id });
  return done.length > 0;
}

/**
 * The rows to place in a prompt: firm rules, the person's own, and the project's and the agent's
 * when one is in play. Project rows are left out when the person cannot reach the project.
 */
export async function listMemoriesForPrompt(ctx: AuthContext, where: { engagementId?: string | null; agentId?: string | null } = {}): Promise<PromptMemory[]> {
  assertAskRole(ctx);
  let engagementId: string | null = null;
  if (where.engagementId) {
    const access = await assertEngagementAccess(ctx, where.engagementId);
    if (access.ok) engagementId = access.dbId;
  }
  const scopes: SQL[] = [eq(askMemories.profileId, ctx.userId)];
  // A client reads no staff rule: firm, project and agent rows are written by staff for staff.
  if (ctx.role !== 'client') {
    scopes.push(and(isNull(askMemories.profileId), isNull(askMemories.engagementId), isNull(askMemories.agentId))!);
    if (engagementId) scopes.push(and(isNull(askMemories.profileId), eq(askMemories.engagementId, engagementId))!);
    if (where.agentId) scopes.push(and(isNull(askMemories.profileId), isNull(askMemories.engagementId), eq(askMemories.agentId, where.agentId))!);
  }
  const total = MEMORY_LIMITS.firm + MEMORY_LIMITS.agent + MEMORY_LIMITS.project + MEMORY_LIMITS.me;
  const rows = await db
    .select()
    .from(askMemories)
    .where(and(eq(askMemories.status, 'approved'), eq(askMemories.enabled, true), or(...scopes)))
    // Oldest first, so the cached firm block keeps its prefix when a rule is added.
    .orderBy(asc(askMemories.createdAt))
    .limit(total * 2);
  return (
    rows
      // The query already scopes the rows; this keeps another specialist's playbook out even so.
      .filter((row) => !row.agentId || row.profileId || row.engagementId || (ctx.role !== 'client' && row.agentId === where.agentId))
      .map((row) => ({ id: row.id, kind: row.kind as MemoryKind, scope: scopeOfRow(row), text: textOf(row.value) }))
      .filter((row) => row.text.length > 0)
  );
}

/** The eval runner reads every active case. It is a script with no session, so it uses the system path. */
export async function systemListEvalCases(): Promise<Array<AskEvalCaseRow & { rule: string; kind: MemoryKind; scope: MemoryScope }>> {
  const rows = await db
    .select({ evalCase: askEvalCases, value: askMemories.value, kind: askMemories.kind, profileId: askMemories.profileId, engagementId: askMemories.engagementId, agentId: askMemories.agentId })
    .from(askEvalCases)
    .innerJoin(askMemories, eq(askMemories.id, askEvalCases.memoryId))
    .where(and(eq(askEvalCases.active, true), eq(askMemories.status, 'approved'), eq(askMemories.enabled, true)))
    .orderBy(asc(askEvalCases.createdAt));
  // The scope comes back so the runner can put a project rule in the prompt of its own case.
  return rows.map((row) => ({ ...row.evalCase, rule: textOf(row.value), kind: row.kind as MemoryKind, scope: scopeOfRow(row) }));
}

export async function systemRecordEvalResult(id: string, result: 'pass' | 'fail'): Promise<void> {
  await db.update(askEvalCases).set({ lastResult: result, lastRunAt: new Date() }).where(eq(askEvalCases.id, id));
}

/** The firm rules alone, for a script or job that has no person (the eval runner). */
export async function systemListFirmMemories(): Promise<PromptMemory[]> {
  const rows = await db
    .select()
    .from(askMemories)
    .where(and(eq(askMemories.status, 'approved'), eq(askMemories.enabled, true), isNull(askMemories.profileId), isNull(askMemories.engagementId), isNull(askMemories.agentId)))
    .orderBy(asc(askMemories.createdAt))
    .limit(MEMORY_LIMITS.firm);
  return rows.map((row) => ({ id: row.id, kind: row.kind as MemoryKind, scope: 'firm' as const, text: textOf(row.value) })).filter((row) => row.text.length > 0);
}
