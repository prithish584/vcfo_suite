/**
 * DELEGATE ON LEAVE (owner answer Q6, Dec 2026). Pure, client-safe rules shared by the Profile's
 * Leave card, the admin's "Set leave" dialog and the `staff-leave` repository.
 *
 * A staff person marks a first and a last day away (India dates) and names a delegate. While the
 * leave is on (from the first day to the last, both included), the delegate reads and acts on the
 * person's engagements, and their approval mail, reminders and bells go to the delegate too. The
 * day after the last day, routing returns by itself; nothing has to be undone.
 */

export const LEAVE_ROLES = ['super_admin', 'admin', 'manager', 'intern'] as const;

/**
 * The level a role works at. A delegate works at the leaver's own level, so every link and page the
 * leaver's mail opens also opens for them (a manager's link would send an admin to their home).
 */
const LEVEL: Record<string, number> = { intern: 1, manager: 2, admin: 3, super_admin: 3 };

/** The longest leave one entry may cover. A longer absence is a reassignment, not a leave. */
export const MAX_LEAVE_DAYS = 90;

export interface LeaveWindow {
  startsOn: string;
  endsOn: string;
  cancelledAt?: string | Date | null;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** True on every day from the first to the last day, both included. */
export function isLeaveActive(leave: LeaveWindow, today: string): boolean {
  if (leave.cancelledAt) return false;
  return leave.startsOn <= today && today <= leave.endsOn;
}

/** True when the leave is on today or starts later. */
export function isLeaveCurrentOrUpcoming(leave: LeaveWindow, today: string): boolean {
  if (leave.cancelledAt) return false;
  return today <= leave.endsOn;
}

/** Whether a person of `delegateRole` can take over the work of `leaverRole`: the same level. */
export function canDelegateTo(leaverRole: string, delegateRole: string): boolean {
  const from = LEVEL[leaverRole];
  const to = LEVEL[delegateRole];
  if (!from || !to) return false;
  return to === from;
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export interface LeaveInput {
  startsOn: string;
  endsOn: string;
  profileId: string;
  delegateId: string;
}

/** A plain sentence for the first problem, or null when the leave can be saved. */
export function leaveInputProblem(input: LeaveInput, today: string): string | null {
  if (!ISO_DAY.test(input.startsOn) || !ISO_DAY.test(input.endsOn)) return 'Pick a first and a last day.';
  if (input.endsOn < input.startsOn) return 'The last day must be on or after the first day.';
  if (input.endsOn < today) return 'The last day is in the past.';
  if (daysBetween(input.startsOn, input.endsOn) + 1 > MAX_LEAVE_DAYS) {
    return `A leave can cover at most ${MAX_LEAVE_DAYS} days.`;
  }
  if (!input.delegateId) return 'Pick a delegate.';
  if (input.delegateId === input.profileId) return 'Pick someone else as the delegate.';
  return null;
}

/** "12 Dec to 19 Dec 2026", for the card and the delegate's notice. */
export function leaveRangeLabel(startsOn: string, endsOn: string): string {
  const fmt = (iso: string, withYear: boolean) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      ...(withYear ? { year: 'numeric' } : {}),
      timeZone: 'UTC',
    });
  return startsOn === endsOn ? fmt(startsOn, true) : `${fmt(startsOn, false)} to ${fmt(endsOn, true)}`;
}
