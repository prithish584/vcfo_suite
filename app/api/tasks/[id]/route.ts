import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/auth/guards';
import { deleteTask, getTaskById, TaskWriteError, updateTask } from '@/db/repositories/tasks';
import type { TaskInstance } from '@/data/engagements';
import { parseJsonBody } from '@/lib/api/parse-body';
import { publicErrorMessage } from '@/lib/api-error';

type RouteContext = { params: Promise<{ id: string }> };

/** GET /api/tasks/[id] */
export async function GET(_request: Request, context: RouteContext) {
  const guard = await requireAuth();
  if (guard.ok === false) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  const { id } = await context.params;
  const task = await getTaskById(guard.ctx, id);
  if (!task) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }
  return NextResponse.json({ task });
}

/**
 * The fields a task edit may carry (audit T5). Unknown keys are dropped. `updatedAt` is accepted
 * because the screens send it with a status change, but the server sets its own time. Who may
 * change the assignee is decided in the repository (`updateTask`).
 */
const patchSchema = z.object({
  status: z.enum(['not-started', 'in-progress', 'awaiting-client', 'completed', 'overdue', 'not-applicable']).optional(),
  title: z.string().trim().min(1, 'Write a title').max(200, 'Title is too long').optional(),
  assigneeId: z.string().uuid('Pick a member of the team').nullable().optional(),
  dueAt: z
    .string()
    .max(40)
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid due date')
    .nullable()
    .optional(),
  notes: z.string().max(4000, 'Notes are too long').nullable().optional(),
  checklistKey: z.string().max(120).optional(),
  engagementId: z.string().trim().min(1).max(120).optional(),
  sortOrder: z.number().int().min(0).max(100_000).nullable().optional(),
  updatedAt: z.string().max(40).optional(),
});

function writeError(err: unknown, fallback: string) {
  if (err instanceof TaskWriteError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  const message = publicErrorMessage(err, fallback);
  const status = message.includes('may not') ? 403 : 500;
  return NextResponse.json({ error: message }, { status });
}

/** PATCH /api/tasks/[id] — status, title, assignee, due date, notes, board place or engagement. */
export async function PATCH(request: Request, context: RouteContext) {
  const guard = await requireAuth();
  if (guard.ok === false) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  const { id } = await context.params;
  const body = await parseJsonBody(request, patchSchema);
  if (body.ok === false) return NextResponse.json({ error: body.error }, { status: body.status });
  const { updatedAt: _updatedAt, ...fields } = body.data;
  void _updatedAt;
  try {
    // `null` clears the due date and the notes; the app type has no null, so the cast says so.
    const task = await updateTask(guard.ctx, id, fields as Partial<TaskInstance>);
    if (!task) {
      return NextResponse.json({ error: 'not_found' }, { status: 404 });
    }
    return NextResponse.json({ task });
  } catch (err) {
    return writeError(err, 'update_failed');
  }
}

/**
 * DELETE /api/tasks/[id] — a task made by mistake. The person who assigned it, an admin, super
 * admin or manager; a checklist step's task answers 409.
 */
export async function DELETE(_request: Request, context: RouteContext) {
  const guard = await requireAuth();
  if (guard.ok === false) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  const { id } = await context.params;
  try {
    const task = await deleteTask(guard.ctx, id);
    if (!task) {
      return NextResponse.json({ error: 'not_found' }, { status: 404 });
    }
    return NextResponse.json({ ok: true, task });
  } catch (err) {
    return writeError(err, 'delete_failed');
  }
}
