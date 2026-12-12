import { quietHoursEnd } from '@/lib/notify/prefs-gate';

/**
 * FIRM QUIET HOURS AND THE 9 AM DIGEST (owner answer Q10, 12 Dec 2026).
 *
 * From 8 PM to 8 AM India time, an automatic notice that is not urgent does not go out by email
 * or WhatsApp. It is held (`notification_holds`), and the 9 AM morning digest
 * (`src/jobs/morning-digest.ts`) sends each person one email that lists what was held for them.
 * The bell is not gated: the in-app row is written at once, day or night.
 *
 * URGENT, kept tight on purpose. A notice skips quiet hours only when it is about an item that
 * falls due TODAY (India date). Such an item can still be done tonight, and it is late tomorrow.
 * Nothing else is urgent: not an overdue item (already late; the morning is soon enough), not an
 * approval, a send-back, an escalation or a client action.
 *
 * NOT GATED AT ALL, because they are not notifications: sign-in and one-time codes, password and
 * invite mail, welcome mail, a mail a person writes and sends (Remind, Send email, Ask VCFO), mail
 * sent from a person's own Outlook mailbox, and the digests. Only the purposes in
 * `isHoldableEmailPurpose` and the WhatsApp nudges are held.
 *
 * The person's own WhatsApp quiet hours (Profile › Notifications) still apply on top of this.
 *
 * Switch: `NOTIFICATION_QUIET_HOURS=off` turns holding off (the test setup does this so the suite
 * does not depend on the clock). PURE: no db.
 */

export const FIRM_TIME_ZONE = 'Asia/Kolkata';

/** 20:00 to 08:00, India time. The start is inclusive, the end exclusive. */
export const FIRM_QUIET_HOURS = { start: '20:00', end: '08:00', tz: FIRM_TIME_ZONE } as const;

/** The morning digest goes out at 09:00 India time. */
export const MORNING_DIGEST_TIME = '09:00';

/** The Inngest cron for the morning digest. */
export const MORNING_DIGEST_CRON = `TZ=${FIRM_TIME_ZONE} 0 9 * * *`;

/** False only when `NOTIFICATION_QUIET_HOURS` is `off` (or `false`, `0`). */
export function quietHoursEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const raw = (env.NOTIFICATION_QUIET_HOURS ?? '').trim().toLowerCase();
  return !(raw === 'off' || raw === 'false' || raw === '0');
}

/** True from 20:00 up to (not including) 08:00, India time. */
export function inFirmQuietHours(now: Date): boolean {
  return (
    quietHoursEnd(
      { whatsapp: {}, quietHours: true, quietStart: FIRM_QUIET_HOURS.start, quietEnd: FIRM_QUIET_HOURS.end, tz: FIRM_QUIET_HOURS.tz },
      now,
    ) !== null
  );
}

/** The India date of `now`, "2026-12-12". */
export function istDay(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: FIRM_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Whole days from today (India date) to `dueIso` ("YYYY-MM-DD"); null for a bad date. */
export function daysUntilIst(dueIso: string | null | undefined, now: Date): number | null {
  const due = (dueIso ?? '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return null;
  const a = Date.parse(`${istDay(now)}T00:00:00Z`);
  const b = Date.parse(`${due}T00:00:00Z`);
  if (Number.isNaN(b)) return null;
  return Math.round((b - a) / 86_400_000);
}

export interface UrgencyInput {
  /** The item's due date, "YYYY-MM-DD". */
  dueDate?: string | null;
  /** Or the days to due, when the caller has worked them out (0 is today). */
  daysToDue?: number | null;
}

/** Urgent = about an item that falls due today (India date). See the file comment. */
export function isUrgentNotice(input: UrgencyInput, now: Date): boolean {
  const days =
    typeof input.daysToDue === 'number' && Number.isFinite(input.daysToDue) ? input.daysToDue : daysUntilIst(input.dueDate, now);
  return days === 0;
}

/** True when an automatic, non-urgent notice must wait for the 9 AM digest instead of going now. */
export function shouldHoldForQuietHours(
  input: UrgencyInput & { now: Date },
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (!quietHoursEnabled(env)) return false;
  if (!inFirmQuietHours(input.now)) return false;
  return !isUrgentNotice(input, input.now);
}

/**
 * The automatic notification mail that quiet hours may hold, by `sendEmail` purpose. Everything
 * else (codes, invites, welcome mail, a person's own sends, digests, receivables) is never held.
 * A job that sends a reminder or an alert should use one of these purposes to be covered.
 */
const HOLDABLE_PREFIXES = ['progress.', 'alert.', 'approval.', 'escalation.', 'board_meeting.reminder.'];
const HOLDABLE_EXACT = new Set([
  'request-list.reminder',
  'compliance.reminder',
  'tasks.assigned',
  'step_opened.client',
  'expiry.alert',
]);

export function isHoldableEmailPurpose(purpose: string | null | undefined): boolean {
  const p = (purpose ?? '').trim();
  if (!p) return false;
  return HOLDABLE_EXACT.has(p) || HOLDABLE_PREFIXES.some((prefix) => p.startsWith(prefix));
}

/** A short plain-text summary of a held mail for the digest line: the first 240 characters. */
export function holdSummary(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim().slice(0, 240);
}
