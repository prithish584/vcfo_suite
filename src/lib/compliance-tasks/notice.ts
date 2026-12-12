/**
 * The bell notice for one non-statutory compliance task event: its title, body, weight and the
 * detail the pop-up shows (phase, step, from → to, reason, due date). PURE: no db, no clock.
 *
 * The weight follows the owner's plan in `src/lib/notifications/step-milestones.ts`: a request to
 * act (a new or reassigned task, a submit for review, a send-back) and a client's upload are
 * major; an approval and a comment are minor (quiet in the bell unless the person chose
 * "All updates").
 */
import type { NotificationDetail } from '@/lib/checklist/checklist-notifications';
import { complianceTaskEventWeight, type ComplianceTaskEvent, type NotificationWeight } from '@/lib/notifications/step-milestones';
import { STAGE_LABEL, isStage } from './model';

export type ComplianceTaskNoticeTask = {
  name: string;
  dueDate?: string | null;
  periodLabel?: string | null;
  stage?: string | null;
};

export type ComplianceTaskNotice = {
  title: string;
  body: string;
  weight: NotificationWeight;
  detail: NotificationDetail;
};

const PHASE = 'Compliances';

function stageLabel(stage: string | null | undefined): string | undefined {
  return isStage(stage) ? STAGE_LABEL[stage] : undefined;
}

function dueLine(task: ComplianceTaskNoticeTask): string {
  return task.dueDate ? `Due ${task.dueDate}` : '';
}

/**
 * `from` is the stage before the change (for a submit), `note` the reviewer's note (send-back),
 * `text` the comment or the file name.
 */
export function complianceTaskNotice(
  event: ComplianceTaskEvent,
  task: ComplianceTaskNoticeTask,
  extra: { from?: string | null; note?: string | null; text?: string | null } = {},
): ComplianceTaskNotice {
  const name = task.name.trim() || 'Task';
  const dueDate = task.dueDate?.trim() || undefined;
  const base: NotificationDetail = { phase: PHASE, step: name, ...(dueDate ? { dueDate } : {}) };
  const period = task.periodLabel?.trim() || '';
  const text = extra.text?.trim() || '';
  const note = extra.note?.trim() || '';
  let title: string;
  let body: string;
  let detail: NotificationDetail = base;
  switch (event) {
    case 'created':
      title = `New task: ${name}`;
      body = dueLine(task);
      break;
    case 'assigned':
      title = `Assigned to you: ${name}`;
      body = dueLine(task);
      break;
    case 'submitted':
      title = `Ready for review: ${name}`;
      body = period || dueLine(task);
      detail = { ...base, ...(stageLabel(extra.from) ? { from: stageLabel(extra.from) } : {}), to: STAGE_LABEL.review };
      break;
    case 'approved':
      title = `Approved: ${name}`;
      body = period || 'Closed';
      detail = { ...base, from: STAGE_LABEL.review, to: STAGE_LABEL.completed };
      break;
    case 'sent_back':
      title = `Sent back: ${name}`;
      body = note;
      detail = { ...base, from: STAGE_LABEL.review, to: STAGE_LABEL.rework, ...(note ? { reason: note } : {}) };
      break;
    case 'comment':
      title = `Comment on ${name}`;
      body = text.slice(0, 140);
      break;
    case 'client_uploaded':
      title = `File added: ${name}`;
      body = text;
      break;
  }
  // BUG-06: a notice never goes out with an empty body.
  return { title, body: body || title, weight: complianceTaskEventWeight(event), detail };
}
