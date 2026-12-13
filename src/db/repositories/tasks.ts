import 'server-only';
import { and, desc, eq, inArray, isNull, like, notLike, or } from 'drizzle-orm';
import { db } from '@/db/client';
import { engagementLeads, engagementManagers, engagements, profiles, tasks } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import type { StatusCode } from '@/data/checklist';
import type { TaskInstance } from '@/data/engagements';
import {
  assertEngagementAccess,
  listEngagements,
  listScopedEngagementIds,
} from '@/db/repositories/engagements';
import {
  engagementDbId,
  LEGACY_ENGAGEMENT_IDS,
} from '@/lib/projects/legacy-engagement-ids';
import { isAdminOrManager, isFirmWideAdmin, isValidDbRole } from '@/lib/auth';
import {
  canAccessPersonalTodos,
  canMutatePersonalTodo,
  CUSTOM_INTERN_FOCUS_PREFIX,
  entryIdFromPersonalTodoStepId,
  INTERN_FOCUS_TITLE_MAX,
  isPersonalTodoStepId,
  managerVisibleTodoOwnerIds,
  PERSONAL_TODO_STAFF_ROLES,
  PERSONAL_TODO_STEP_PREFIX,
  personalTodoStepId,
  type PersonalTodoDto,
} from '@/lib/intern/personal-todos';
import { taskAssignmentPatch, taskCompletionPatch } from '@/lib/metrics/trend-stamps';
import { queueIndexRefresh } from '@/lib/ask/index-cards/queue';
import { assertNotDemo } from '@/lib/demo-logins';
import { keepLeadOwned } from '@/db/repositories/lead-ownership';
import { recordAuditEvent } from '@/db/repositories/audit-events';

/**
 * TASKS REPOSITORY — replaces vcfo.tasks localStorage.
 *
 * Access (product default, no original RLS):
 *   admin: all
 *   manager: via owned engagements (manager_id / legacy admin_id)
 *   intern/client: rows whose engagement is in their scoped list; a lead (intern) further
 *     gets only the tasks assigned to them or shared by the engagement's leads (`leadOwns`,
 *     via `keepLeadOwned`), so a co-lead's tasks never reach their planner, board or calendar
 *
 * Personal todos (LeadFocusCard) reuse this table with engagement_id null,
 * assigned_to = owner, step_id prefix `todo:`. They are excluded from
 * listTasks / getTaskById. See listPersonalTodos for Path A rules.
 *
 * Every write that changes the status also stamps `completed_at` (`taskCompletionPatch`): set
 * when the task moves to done, cleared when it reopens. The home trend lines read it.
 *
 * Assignee changes (`updateTask`, audit T5): a lead may only take an unassigned task (assign it
 * to themself); admin, super admin and manager may give it to an active staff member, and a lead
 * picked must be on the task's engagement. Delete (`deleteTask`): the person who assigned the
 * task, an admin, super admin or manager; a checklist step's task is refused.
 */

/** A refused task write, with the HTTP status the route answers and a plain message. */
export class TaskWriteError extends Error {
  constructor(
    readonly status: 400 | 403 | 409,
    message: string,
  ) {
    super(message);
  }
}

const STAFF_ROLES = new Set(['super_admin', 'admin', 'manager', 'intern']);

type Row = typeof tasks.$inferSelect;

const APP_TO_DB_STATUS: Partial<Record<StatusCode, string>> = {
  'not-started': 'open',
  'in-progress': 'in-progress',
  completed: 'done',
  'awaiting-client': 'open',
  overdue: 'open',
  'not-applicable': 'open',
};

function dbStatusToApp(status: string): StatusCode {
  if (status === 'open') return 'not-started';
  if (status === 'in-progress') return 'in-progress';
  if (status === 'done') return 'completed';
  const known: StatusCode[] = [
    'not-started',
    'in-progress',
    'awaiting-client',
    'completed',
    'overdue',
    'not-applicable',
  ];
  return (known as string[]).includes(status) ? (status as StatusCode) : 'not-started';
}

function appStatusToDb(status: StatusCode | string): string {
  return APP_TO_DB_STATUS[status as StatusCode] ?? status;
}

function appEngagementId(dbId: string | null): string {
  if (!dbId) return '';
  return LEGACY_ENGAGEMENT_IDS[dbId] ?? dbId;
}

/** A board place from the client: a whole number from 0 to 100000, or null to clear it. */
function normalizeSortOrder(value: unknown): number | null {
  if (value === null) return null;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 100_000) return null;
  return n;
}

export function toAppTask(row: Row): TaskInstance {
  return {
    id: row.id,
    engagementId: appEngagementId(row.engagementId),
    checklistKey: row.stepId ?? '',
    status: dbStatusToApp(row.status),
    assigneeId: row.assignedTo ?? undefined,
    dueAt: row.deadline ? row.deadline.toISOString() : undefined,
    notes: row.description ?? undefined,
    title: row.title,
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : undefined,
    ...(row.completedAt ? { completedAt: row.completedAt.toISOString() } : {}),
    ...(row.assignedBy ? { assignedById: row.assignedBy } : {}),
    ...(row.sortOrder != null ? { sortOrder: row.sortOrder } : {}),
  };
}

/** Adds the name of whoever assigned each task ("Assigned by" in the Work drawer). One query. */
async function withAssignerNames(list: TaskInstance[]): Promise<TaskInstance[]> {
  const ids = [...new Set(list.map((t) => t.assignedById).filter(Boolean) as string[])];
  if (ids.length === 0) return list;
  const rows = await db.select({ id: profiles.id, name: profiles.name }).from(profiles).where(inArray(profiles.id, ids));
  const names = new Map(rows.map((r) => [r.id, r.name ?? '']));
  return list.map((t) => (t.assignedById && names.get(t.assignedById) ? { ...t, assignedByName: names.get(t.assignedById) } : t));
}

async function scopedEngagementIds(ctx: AuthContext): Promise<string[] | 'all'> {
  if (isFirmWideAdmin(ctx.role)) return 'all';
  return listScopedEngagementIds(ctx);
}

/** Leftover demo and test to-dos stay out of the lists unless the admin switch is on. */
const liveTasks = (ctx: Pick<AuthContext, 'demo' | 'showDemo'>) =>
  ctx.demo || ctx.showDemo ? undefined : eq(tasks.isDemo, false);

const notPersonalTodo = or(
  isNull(tasks.stepId),
  notLike(tasks.stepId, `${PERSONAL_TODO_STEP_PREFIX}%`),
);

/**
 * The most recently updated tasks first, capped like the compliance task list. The app provider
 * loads this on every page, so the cap keeps one response bounded as the firm grows.
 */
export const TASK_LIST_LIMIT = 2000;

export async function listTasks(ctx: AuthContext): Promise<TaskInstance[]> {
  const scope = await scopedEngagementIds(ctx);
  if (scope !== 'all' && scope.length === 0) return [];

  const rows = await db
    .select()
    .from(tasks)
    .where(and(scope === 'all' ? notPersonalTodo : and(inArray(tasks.engagementId, scope), notPersonalTodo), liveTasks(ctx)))
    .orderBy(desc(tasks.updatedAt))
    .limit(TASK_LIST_LIMIT);

  const owned = await keepLeadOwned(ctx, rows, (r) => ({ engagementDbId: r.engagementId, ownerProfileId: r.assignedTo }));
  return withAssignerNames(owned.map(toAppTask));
}

export async function getTaskById(
  ctx: AuthContext,
  id: string,
): Promise<TaskInstance | null> {
  const [row] = await db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
  if (!row) return null;
  if (isPersonalTodoStepId(row.stepId)) return null;
  if (row.engagementId) {
    const access = await assertEngagementAccess(ctx, row.engagementId);
    if (!access.ok) return null;
  } else if (!isAdminOrManager(ctx.role)) {
    return null;
  }
  return toAppTask(row);
}

export interface CreateTaskInput {
  engagementId: string;
  title?: string;
  checklistKey?: string;
  status?: StatusCode;
  assigneeId?: string | null;
  dueAt?: string | null;
  notes?: string | null;
}

export async function createTask(
  ctx: AuthContext,
  input: CreateTaskInput,
): Promise<TaskInstance> {
  if (ctx.role === 'client') {
    throw new Error('Clients may not create tasks');
  }
  const access = await assertEngagementAccess(ctx, input.engagementId);
  if (!access.ok) throw new Error('Engagement not found or not permitted');
  // A demo login (src/lib/demo-logins.ts) assigns tasks to itself only, never to a real person.
  if (ctx.demo && input.assigneeId && input.assigneeId !== ctx.userId) assertNotDemo(ctx, 'createTask.assignee');

  const title = input.title?.trim() || input.checklistKey?.trim() || 'Task';
  const status = appStatusToDb(input.status ?? 'not-started');
  const [row] = await db
    .insert(tasks)
    .values({
      engagementId: access.dbId,
      title,
      stepId: input.checklistKey ?? null,
      status,
      ...taskCompletionPatch(null, status),
      assignedTo: input.assigneeId ?? null,
      ...taskAssignmentPatch(ctx.userId, undefined, input.assigneeId ?? null, true),
      deadline: input.dueAt ? new Date(input.dueAt) : null,
      description: input.notes ?? null,
    })
    .returning();
  queueIndexRefresh('task', row.id);
  return toAppTask(row);
}

export async function updateTask(
  ctx: AuthContext,
  id: string,
  patch: Partial<TaskInstance>,
): Promise<TaskInstance | null> {
  const existing = await getTaskById(ctx, id);
  if (!existing) return null;
  if (ctx.role === 'client') {
    throw new Error('Clients may not update tasks');
  }

  // Moving a task: the caller must also have access to the TARGET engagement.
  let targetEngagementDbId: string | undefined;
  if (patch.engagementId !== undefined) {
    targetEngagementDbId = engagementDbId(patch.engagementId);
    const currentDbId = existing.engagementId ? engagementDbId(existing.engagementId) : null;
    if (targetEngagementDbId !== currentDbId) {
      const target = await assertEngagementAccess(ctx, patch.engagementId);
      if (!target.ok) return null;
      targetEngagementDbId = target.dbId;
    }
  }

  if (patch.assigneeId !== undefined) {
    const currentDbId = existing.engagementId ? engagementDbId(existing.engagementId) : null;
    await assertAssignee(ctx, existing.assigneeId ?? null, patch.assigneeId ?? null, targetEngagementDbId ?? currentDbId);
  }
  const title = patch.title !== undefined ? patch.title.trim().slice(0, 200) : undefined;
  if (title !== undefined && !title) throw new TaskWriteError(400, 'Write a title');

  const nextStatus = patch.status !== undefined ? appStatusToDb(patch.status) : undefined;
  const [row] = await db
    .update(tasks)
    .set({
      ...(title !== undefined ? { title } : {}),
      ...(patch.checklistKey !== undefined ? { stepId: patch.checklistKey } : {}),
      ...(nextStatus !== undefined ? { status: nextStatus } : {}),
      ...taskCompletionPatch(appStatusToDb(existing.status), nextStatus),
      ...(patch.assigneeId !== undefined ? { assignedTo: patch.assigneeId ?? null } : {}),
      ...taskAssignmentPatch(ctx.userId, existing.assigneeId ?? null, patch.assigneeId === undefined ? undefined : (patch.assigneeId ?? null)),
      ...(patch.dueAt !== undefined
        ? { deadline: patch.dueAt ? new Date(patch.dueAt) : null }
        : {}),
      ...(patch.notes !== undefined ? { description: patch.notes ?? null } : {}),
      ...(patch.sortOrder !== undefined ? { sortOrder: normalizeSortOrder(patch.sortOrder) } : {}),
      ...(targetEngagementDbId !== undefined ? { engagementId: targetEngagementDbId } : {}),
      updatedAt: new Date(),
    })
    .where(eq(tasks.id, id))
    .returning();
  if (row && (patch.notes !== undefined || patch.engagementId !== undefined || title !== undefined)) queueIndexRefresh('task', row.id);
  return row ? toAppTask(row) : null;
}

/**
 * Checks a new assignee before the write. Unchanged is always fine. A lead may only take an
 * unassigned task. Admin, super admin and manager may clear it or give it to an active staff member; a
 * lead picked must be on the engagement (primary lead or `engagement_leads`).
 */
async function assertAssignee(ctx: AuthContext, current: string | null, next: string | null, engagementDbIdValue: string | null): Promise<void> {
  if ((current ?? null) === (next ?? null)) return;
  if (!isAdminOrManager(ctx.role)) {
    // A lead takes an open task for themself; moving work between people is the manager's call.
    if (current !== null || next !== ctx.userId) throw new TaskWriteError(403, 'Only a manager or admin may give this task to someone else');
    return;
  }
  if (next === null) return;
  // A demo login (src/lib/demo-logins.ts) assigns tasks to itself only, never to a real person.
  if (ctx.demo && next !== ctx.userId) assertNotDemo(ctx, 'updateTask.assignee');
  const [person] = await db
    .select({ id: profiles.id, role: profiles.role, status: profiles.status, removedAt: profiles.removedAt, internId: profiles.internId })
    .from(profiles)
    .where(eq(profiles.id, next))
    .limit(1);
  if (!person || person.status !== 'active' || person.removedAt || !STAFF_ROLES.has(person.role)) {
    throw new TaskWriteError(400, 'Pick an active member of the team');
  }
  if (person.role !== 'intern' || !engagementDbIdValue) return;
  const key = person.internId?.trim() || person.id;
  const [primary] = await db
    .select({ id: engagements.id })
    .from(engagements)
    .where(and(eq(engagements.id, engagementDbIdValue), eq(engagements.internId, key)))
    .limit(1);
  if (primary) return;
  const [co] = await db
    .select({ internId: engagementLeads.internId })
    .from(engagementLeads)
    .where(and(eq(engagementLeads.engagementId, engagementDbIdValue), eq(engagementLeads.internId, key)))
    .limit(1);
  if (!co) throw new TaskWriteError(400, 'That project lead is not on this client');
}

/**
 * Deletes a task made by mistake (audit T5). Allowed for the person who assigned it
 * (`assigned_by`), and for admin, super admin and manager, on a task in their scope. A task
 * outside scope answers null (not found). A checklist step's task is refused: the step owns it.
 * The `tasks.task_id` link of a portal home item clears itself (ON DELETE SET NULL).
 */
export async function deleteTask(ctx: AuthContext, id: string): Promise<TaskInstance | null> {
  if (ctx.role === 'client') throw new TaskWriteError(403, 'Clients may not delete tasks');
  const existing = await getTaskById(ctx, id);
  if (!existing) return null;
  if (existing.checklistKey) throw new TaskWriteError(409, 'This task belongs to a checklist step. Mark it not applicable instead');
  const mayDelete = isAdminOrManager(ctx.role) || (Boolean(existing.assignedById) && existing.assignedById === ctx.userId);
  if (!mayDelete) throw new TaskWriteError(403, 'Only the person who assigned this task, an admin or a manager may delete it');
  const [gone] = await db.delete(tasks).where(eq(tasks.id, existing.id)).returning({ id: tasks.id });
  if (!gone) return null;
  queueIndexRefresh('task', existing.id);
  await recordAuditEvent(ctx, {
    engagementId: existing.engagementId || null,
    action: 'task.deleted',
    summary: `Deleted the task "${existing.title ?? 'Task'}"`,
    metadata: { taskId: existing.id, title: existing.title ?? null, assigneeId: existing.assigneeId ?? null, assignedById: existing.assignedById ?? null },
  });
  return existing;
}

const personalTodoSelect = {
  task: tasks,
  ownerName: profiles.name,
  ownerEmail: profiles.email,
  ownerRole: profiles.role,
};

function toPersonalTodoDto(row: {
  task: Row;
  ownerName: string | null;
  ownerEmail: string;
  ownerRole: string;
}): PersonalTodoDto | null {
  const entryId = entryIdFromPersonalTodoStepId(row.task.stepId);
  if (!entryId || !row.task.assignedTo) return null;
  const name = row.ownerName?.trim() || row.ownerEmail.split('@')[0] || 'Teammate';
  const ownerRole = isValidDbRole(row.ownerRole) ? row.ownerRole : 'intern';
  return {
    id: row.task.id,
    ownerId: row.task.assignedTo,
    ownerName: name,
    ownerRole,
    title: row.task.title,
    done: row.task.status === 'done',
    custom: entryId.startsWith(CUSTOM_INTERN_FOCUS_PREFIX),
    entryId,
    updatedAt: row.task.updatedAt.toISOString(),
  };
}

async function personalTodoOwnerScope(
  ctx: AuthContext,
): Promise<string[] | 'all' | 'none'> {
  if (!canAccessPersonalTodos(ctx.role)) return 'none';
  if (ctx.role === 'intern') return [ctx.userId];
  if (isFirmWideAdmin(ctx.role)) return 'all';

  const engs = await listEngagements(ctx);
  const internKeys = new Set<string>();
  const managerIds = new Set<string>([ctx.userId]);
  const engIds: string[] = [];
  for (const eng of engs) {
    engIds.push(eng.id);
    if (eng.internId?.trim()) internKeys.add(eng.internId.trim());
    if (eng.managerId) managerIds.add(eng.managerId);
  }
  if (engIds.length > 0) {
    const leadRows = await db
      .select({ internId: engagementLeads.internId })
      .from(engagementLeads)
      .where(inArray(engagementLeads.engagementId, engIds));
    for (const row of leadRows) internKeys.add(row.internId);
    const managerRows = await db
      .select({ managerId: engagementManagers.managerId })
      .from(engagementManagers)
      .where(inArray(engagementManagers.engagementId, engIds));
    for (const row of managerRows) managerIds.add(row.managerId);
  }

  const internIds = internKeys.size
    ? (
        await db
          .select({ id: profiles.id })
          .from(profiles)
          .where(
            and(eq(profiles.role, 'intern'), inArray(profiles.internId, [...internKeys])),
          )
      ).map((row) => row.id)
    : [];

  const reports = (
    await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(and(eq(profiles.role, 'intern'), eq(profiles.reportsToManagerId, ctx.userId)))
  ).map((row) => row.id);

  return managerVisibleTodoOwnerIds({
    managerId: ctx.userId,
    reportProfileIds: reports,
    leadProfileIdsOnEngagements: internIds,
    managerProfileIdsOnEngagements: [...managerIds],
  });
}

const personalTodoMarker = and(
  isNull(tasks.engagementId),
  like(tasks.stepId, `${PERSONAL_TODO_STEP_PREFIX}%`),
);

export async function listPersonalTodos(ctx: AuthContext): Promise<PersonalTodoDto[]> {
  const scope = await personalTodoOwnerScope(ctx);
  if (scope === 'none') return [];

  const ownerFilter =
    scope === 'all'
      ? inArray(profiles.role, [...PERSONAL_TODO_STAFF_ROLES])
      : scope.length === 0
        ? eq(profiles.id, '__none__')
        : inArray(tasks.assignedTo, scope);

  const rows = await db
    .select(personalTodoSelect)
    .from(tasks)
    .innerJoin(profiles, eq(profiles.id, tasks.assignedTo))
    .where(and(personalTodoMarker, ownerFilter, liveTasks(ctx)))
    .orderBy(desc(tasks.updatedAt));

  return rows.map(toPersonalTodoDto).filter((row): row is PersonalTodoDto => Boolean(row));
}

async function getPersonalTodoRow(id: string) {
  const [row] = await db
    .select(personalTodoSelect)
    .from(tasks)
    .innerJoin(profiles, eq(profiles.id, tasks.assignedTo))
    .where(and(eq(tasks.id, id), personalTodoMarker))
    .limit(1);
  return row ?? null;
}

export interface UpsertPersonalTodoInput {
  entryId?: string;
  title: string;
  done?: boolean;
  custom?: boolean;
}

export async function upsertPersonalTodo(
  ctx: AuthContext,
  input: UpsertPersonalTodoInput,
): Promise<PersonalTodoDto> {
  if (!canAccessPersonalTodos(ctx.role)) {
    throw new Error('not permitted');
  }
  const title = input.title.trim().slice(0, INTERN_FOCUS_TITLE_MAX);
  if (!title) throw new Error('title_required');

  const custom = input.custom === true;
  const entryId =
    input.entryId?.trim() ||
    `${CUSTOM_INTERN_FOCUS_PREFIX}${crypto.randomUUID()}`;
  const stepId = personalTodoStepId(entryId);
  const status = input.done ? 'done' : 'open';

  const [existing] = await db
    .select()
    .from(tasks)
    .where(
      and(eq(tasks.assignedTo, ctx.userId), eq(tasks.stepId, stepId), personalTodoMarker),
    )
    .limit(1);

  if (existing) {
    if (!canMutatePersonalTodo({ role: ctx.role, userId: ctx.userId }, existing.assignedTo)) {
      throw new Error('not permitted');
    }
    const [row] = await db
      .update(tasks)
      .set({
        title,
        status,
        ...taskCompletionPatch(existing.status, status),
        updatedAt: new Date(),
      })
      .where(eq(tasks.id, existing.id))
      .returning();
    const joined = await getPersonalTodoRow(row.id);
    const dto = joined ? toPersonalTodoDto(joined) : null;
    if (!dto) throw new Error('update_failed');
    return dto;
  }

  const [row] = await db
    .insert(tasks)
    .values({
      engagementId: null,
      assignedTo: ctx.userId,
      title,
      stepId,
      status,
      ...taskCompletionPatch(null, status),
      description: custom ? 'custom' : 'pin',
    })
    .returning();
  const joined = await getPersonalTodoRow(row.id);
  const dto = joined ? toPersonalTodoDto(joined) : null;
  if (!dto) throw new Error('create_failed');
  return dto;
}

export async function updatePersonalTodo(
  ctx: AuthContext,
  id: string,
  patch: { title?: string; done?: boolean },
): Promise<PersonalTodoDto | null> {
  const existing = await getPersonalTodoRow(id);
  if (!existing) return null;
  if (!canMutatePersonalTodo({ role: ctx.role, userId: ctx.userId }, existing.task.assignedTo)) {
    throw new Error('not permitted');
  }

  const title =
    patch.title !== undefined ? patch.title.trim().slice(0, INTERN_FOCUS_TITLE_MAX) : undefined;
  if (title !== undefined && !title) throw new Error('title_required');

  const nextStatus = patch.done !== undefined ? (patch.done ? 'done' : 'open') : undefined;
  const [row] = await db
    .update(tasks)
    .set({
      ...(title !== undefined ? { title } : {}),
      ...(nextStatus !== undefined ? { status: nextStatus } : {}),
      ...taskCompletionPatch(existing.task.status, nextStatus),
      updatedAt: new Date(),
    })
    .where(eq(tasks.id, id))
    .returning();
  if (!row) return null;
  const joined = await getPersonalTodoRow(row.id);
  return joined ? toPersonalTodoDto(joined) : null;
}

export async function deletePersonalTodo(ctx: AuthContext, id: string): Promise<boolean> {
  const existing = await getPersonalTodoRow(id);
  if (!existing) return false;
  if (!canMutatePersonalTodo({ role: ctx.role, userId: ctx.userId }, existing.task.assignedTo)) {
    throw new Error('not permitted');
  }
  await db.delete(tasks).where(eq(tasks.id, id));
  return true;
}

