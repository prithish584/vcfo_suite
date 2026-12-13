import 'server-only';
import { and, eq, ne } from 'drizzle-orm';
import { db } from '@/db/client';
import { complianceReminderLog, complianceReminderOverrides, complianceTaskAttachments, complianceTasks } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { getActivityRow } from '@/db/repositories/compliance-activities';
import { queueIndexRefresh } from '@/lib/ask/index-cards/queue';
import { bucketKey, deleteObject } from '@/storage/s3';
import { ComplianceTaskError, canManage, forbidden, scopedTask } from './shared';

/**
 * DELETE A NON-STATUTORY TASK (audit T2) — for a task that was created by mistake.
 *
 * Who: admin, super admin and manager (`canManage`), on a task in their scope (`scopedTask`).
 * A lead or a client is refused; a task outside scope reads as not found.
 *
 * What is refused (409), because a delete would leave a wrong record behind:
 *  - a task that stands for a board meeting: the meeting owns it (delete the draft meeting, or
 *    cancel it);
 *  - a task on a statutory activity: statutory work is never deleted, only marked not applicable;
 *  - a task in a repeating series with other occurrences: the repeat job would make it again.
 *    "Not applicable" on the latest occurrence stops the series instead.
 *
 * The checklist, comments, files and events go with the task (ON DELETE CASCADE). The reminder
 * changes and the reminder log have no foreign key, so they are deleted in the same transaction.
 * The stored files are removed from S3 after the commit; a failure there is only logged.
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Deletes one compliance task and every row that hangs on it, inside the caller's transaction.
 * Answers the storage paths of its files, so the caller can remove them after the commit. Also
 * used by the board meeting delete for the meeting's linked task.
 */
export async function deleteTaskRowsTx(tx: Tx, taskId: string): Promise<string[]> {
  const files = await tx
    .select({ storagePath: complianceTaskAttachments.storagePath })
    .from(complianceTaskAttachments)
    .where(eq(complianceTaskAttachments.taskId, taskId));
  await tx.delete(complianceReminderOverrides).where(and(eq(complianceReminderOverrides.subjectKind, 'task'), eq(complianceReminderOverrides.subjectId, taskId)));
  await tx.delete(complianceReminderLog).where(and(eq(complianceReminderLog.subjectKind, 'task'), eq(complianceReminderLog.subjectId, taskId)));
  await tx.delete(complianceTasks).where(eq(complianceTasks.id, taskId));
  return files.map((f) => f.storagePath);
}

/** Removes stored task files after the rows are gone. Best effort: a failure is logged. */
export async function removeTaskFiles(paths: string[]): Promise<void> {
  for (const path of paths) {
    try {
      await deleteObject(bucketKey('engagement-documents', path));
    } catch (err) {
      console.error('[compliance-tasks] could not delete a stored file', err);
    }
  }
}

export async function deleteTask(ctx: AuthContext, taskId: string): Promise<{ id: string; name: string }> {
  if (!canManage(ctx.role)) throw forbidden();
  const { task } = await scopedTask(ctx, taskId);
  if (task.boardMeetingId) throw new ComplianceTaskError(409, 'meeting_task');
  if (task.activityId) {
    const activity = await getActivityRow(task.activityId);
    if (activity && activity.activityGroup !== 'non-statutory') throw new ComplianceTaskError(409, 'statutory_task');
  }
  if (task.seriesId) {
    const [other] = await db
      .select({ id: complianceTasks.id })
      .from(complianceTasks)
      .where(and(eq(complianceTasks.seriesId, task.seriesId), ne(complianceTasks.id, task.id)))
      .limit(1);
    if (other) throw new ComplianceTaskError(409, 'series_task');
  }

  const paths = await db.transaction((tx) => deleteTaskRowsTx(tx, task.id));
  await removeTaskFiles(paths);
  queueIndexRefresh('compliance_task', task.id);
  await recordAuditEvent(ctx, {
    engagementId: task.engagementId,
    action: 'compliance_task.deleted',
    summary: `Deleted the task "${task.name}"`,
    metadata: { taskId: task.id, name: task.name, dueDate: task.dueDate, stage: task.stage },
  });
  return { id: task.id, name: task.name };
}
