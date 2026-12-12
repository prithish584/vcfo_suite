import { getIncorporationPhases, getItem } from '@/data/checklist';
import { plainDay } from '@/lib/date-format';
import {
  notificationDirection,
  type AppNotification,
  type NotificationDetail,
} from '@/lib/checklist/checklist-notifications';
import { formatNotificationTimestampIst } from '@/lib/notifications/notification-dismiss';
import { notificationChecklistItemId } from '@/lib/notifications/notification-target';

/**
 * The exact detail of one notification (owner, 12 Dec 2026): "When I click on a notification I
 * should get a pop-up and the exact detail of what is happening." Pure, so the pop-up, the tests
 * and any list read one answer.
 *
 * The writer may store `detail` in the row's JSON (phase, step, from and to status, reason, due
 * date). Older rows have none, so the phase and step are worked out from the checklist step the
 * row names (`itemId`, else the `/step/<slug>` of its link).
 */

const FIELD_MAX = 280;
const DETAIL_KEYS = ['phase', 'step', 'from', 'to', 'reason', 'dueDate'] as const;

function cleanText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim().slice(0, FIELD_MAX);
  return text || undefined;
}

/** The stored `detail`, kept only when it is an object of short strings; undefined otherwise. */
export function parseNotificationDetail(raw: unknown): NotificationDetail | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const source = raw as Record<string, unknown>;
  const out: NotificationDetail = {};
  for (const key of DETAIL_KEYS) {
    const value = cleanText(source[key]);
    if (value) out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** The stored addresses of a sent row, at most 50; undefined when there are none. */
export function parseNotificationRecipients(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = [...new Set(raw.map(cleanText).filter((v): v is string => Boolean(v)))].slice(0, 50);
  return out.length > 0 ? out : undefined;
}

/** "Phase 1 — Name Application" reads "Phase 1 · Name Application". */
function phaseLabel(title: string): string {
  return title.replace(/\s+[—–-]\s+/, ' · ');
}

/** The phase and step titles of a checklist step, or null for anything that is not one. */
export function checklistPhaseStep(itemId: string | null | undefined): { phase?: string; step: string } | null {
  const id = itemId?.trim();
  if (!id) return null;
  const item = getItem(id);
  if (!item) return null;
  const phase = getIncorporationPhases().find((p) => p.itemIds.includes(id));
  return { step: item.title, ...(phase ? { phase: phaseLabel(phase.title) } : {}) };
}

/** The stored detail, with the phase and step filled in from the checklist where it has none. */
export function resolveNotificationDetail(
  item: Pick<AppNotification, 'itemId' | 'href'> & { detail?: NotificationDetail },
): NotificationDetail {
  const stored = item.detail ?? {};
  const derived = checklistPhaseStep(notificationChecklistItemId(item));
  return {
    ...(derived ?? {}),
    ...Object.fromEntries(Object.entries(stored).filter(([, v]) => Boolean(v))),
  };
}

/** Sent, Skipped or Failed for a sent row; null for a received one. */
export function sentNotificationStatus(kind: AppNotification['kind']): 'Sent' | 'Skipped' | 'Failed' | null {
  if (kind === 'email.sent') return 'Sent';
  if (kind === 'email.skipped') return 'Skipped';
  if (kind === 'email.failed') return 'Failed';
  return null;
}

/** The body of an old sent row is "To a@x", "Not sent to a@x — reason" or "Failed for a@x — reason". */
const SENT_BODY = [
  /^To ([\s\S]+)$/,
  /^Not sent to ([\s\S]+?) — ([\s\S]+)$/,
  /^Would send to ([\s\S]+?)\. ([\s\S]+)$/,
  /^Failed for ([\s\S]+?)(?: — ([\s\S]+))?$/,
  /^Could not deliver to ([\s\S]+?)(?: — ([\s\S]+))?$/,
];

function parseSentBody(body: string): { to?: string; reason?: string } {
  const text = body.trim();
  for (const re of SENT_BODY) {
    const m = text.match(re);
    if (m) return { to: m[1]?.trim(), reason: m[2]?.trim().replace(/\.$/, '') || undefined };
  }
  return text ? { to: text } : {};
}

/** Who a sent row went to, in words: the stored list, else what its body says. */
export function sentNotificationRecipients(item: Pick<AppNotification, 'recipients' | 'body'>): string | null {
  if (item.recipients?.length) return item.recipients.join(', ');
  return parseSentBody(item.body ?? '').to ?? null;
}

/** The title and the message under it; the message is left out when it only repeats the title. */
export function notificationHeadline(item: Pick<AppNotification, 'title' | 'body'>): { title: string; message: string | null } {
  const title = item.title?.trim() || 'Notification';
  const body = item.body?.trim() ?? '';
  return { title, message: body && body !== title ? body : null };
}

export type NotificationDetailRow = {
  key: 'who' | 'to' | 'subject' | 'status' | 'client' | 'phase' | 'step' | 'change' | 'reason' | 'due' | 'when';
  label: string;
  value: string;
  /** Sent rows: the status chip's tone. */
  tone?: 'ok' | 'warn' | 'bad';
};

/**
 * The key–value rows of the pop-up, in reading order. Received: who, client, phase, step, status
 * change, reason, due date, when. Sent: to, subject, status, reason, client, phase, step, when.
 * A row with nothing to say is left out.
 */
export function notificationDetailRows(item: AppNotification): NotificationDetailRow[] {
  const detail = resolveNotificationDetail(item);
  const rows: NotificationDetailRow[] = [];
  const push = (row: NotificationDetailRow | null) => {
    if (row && row.value.trim()) rows.push(row);
  };
  const change =
    detail.from && detail.to ? `${detail.from} → ${detail.to}` : (detail.to ?? (detail.from ? `From ${detail.from}` : ''));
  const when = formatNotificationTimestampIst(item.createdAt);
  const whenRow: NotificationDetailRow | null = when ? { key: 'when', label: 'When', value: `${when} IST` } : null;

  if (notificationDirection(item.kind) === 'sent') {
    const status = sentNotificationStatus(item.kind);
    const parsed = parseSentBody(item.body ?? '');
    push({ key: 'to', label: 'To', value: sentNotificationRecipients(item) ?? '' });
    push({ key: 'subject', label: 'Subject', value: item.title ?? '' });
    if (status) push({ key: 'status', label: 'Status', value: status, tone: status === 'Sent' ? 'ok' : status === 'Skipped' ? 'warn' : 'bad' });
    push({ key: 'reason', label: 'Reason', value: detail.reason ?? (status === 'Sent' ? '' : (parsed.reason ?? '')) });
    push({ key: 'client', label: 'Client', value: item.companyName ?? '' });
    push({ key: 'phase', label: 'Phase', value: detail.phase ?? '' });
    push({ key: 'step', label: 'Step', value: detail.step ?? '' });
    push(whenRow);
    return rows;
  }

  push({ key: 'who', label: 'By', value: item.actorName ?? '' });
  push({ key: 'client', label: 'Client', value: item.companyName ?? '' });
  push({ key: 'phase', label: 'Phase', value: detail.phase ?? '' });
  push({ key: 'step', label: 'Step', value: detail.step ?? '' });
  push({ key: 'change', label: 'Status', value: change });
  push({ key: 'reason', label: 'Reason', value: detail.reason ?? '' });
  push({ key: 'due', label: 'Due', value: detail.dueDate ? plainDueDate(detail.dueDate) : '' });
  push(whenRow);
  return rows;
}

/** "14 Oct 2026" for a YYYY-MM-DD due date; any other text as it is. */
function plainDueDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(value)) return value;
  const day = plainDay(value.slice(0, 10));
  return day === '–' ? value : `${day} ${value.slice(0, 4)}`;
}

/** The pop-up's main button: Download for a file, Open step when the row names a step, else Open. */
export function notificationOpenLabel(
  item: Pick<AppNotification, 'itemId' | 'href'> & { detail?: NotificationDetail },
  href: string | null,
): 'Download' | 'Open step' | 'Open' | null {
  if (!href) return null;
  if (href.startsWith('/api/')) return 'Download';
  return resolveNotificationDetail(item).step ? 'Open step' : 'Open';
}
