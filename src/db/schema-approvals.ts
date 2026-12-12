/**
 * Approval flow tables (owner answers Q5, Q6 and Q12, Dec 2026). Re-exported from
 * src/db/schema.ts so drizzle-kit and the repositories see one schema.
 *
 * Circular import note: this file is evaluated BEFORE schema.ts's body, so `profiles` and
 * `engagements` may only be touched lazily, inside `.references(() => base.x.id)` callbacks.
 *
 *  - staff_leave           — a person marks themselves on leave from one day to another and names a
 *                            delegate (Q6). While the leave is on, the delegate reads and acts on the
 *                            person's engagements and gets their approval mail and bells.
 *  - approval_reminder_log — one row for each reminder (24 hours) and escalation (48 hours) sent
 *                            for one round of one waiting approval (Q5). The unique key is what
 *                            stops a second send.
 *  - approval_link_uses    — one row for each used "Approve" or "Send back" email link (Q12). The
 *                            primary key is the link's id, so a link works once.
 */
import { date, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import * as base from './schema';

export const staffLeave = pgTable(
  'staff_leave',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => base.profiles.id, { onDelete: 'cascade' }),
    delegateId: uuid('delegate_id')
      .notNull()
      .references(() => base.profiles.id, { onDelete: 'cascade' }),
    /** First day away (India date). */
    startsOn: date('starts_on').notNull(),
    /** Last day away (India date). Routing returns the day after. */
    endsOn: date('ends_on').notNull(),
    note: text('note'),
    /** Who saved it: the person, or an admin for them. */
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** Set when the leave is cancelled or replaced by a newer one. */
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  },
  (t) => ({
    profileIdx: index('staff_leave_profile_idx').on(t.profileId),
    delegateIdx: index('staff_leave_delegate_idx').on(t.delegateId),
  }),
);

export const approvalReminderLog = pgTable(
  'approval_reminder_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    engagementId: uuid('engagement_id')
      .notNull()
      .references(() => base.engagements.id, { onDelete: 'cascade' }),
    stepId: text('step_id').notNull(),
    /** `remind` (24 hours) or `escalate` (48 hours). */
    kind: text('kind').notNull(),
    /** When this round of the approval started waiting (the step's own stamp). */
    waitingSince: text('waiting_since').notNull(),
    /** How many people it was sent to. */
    recipients: integer('recipients').notNull().default(0),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    roundKey: uniqueIndex('approval_reminder_log_round_key').on(t.engagementId, t.stepId, t.kind, t.waitingSince),
  }),
);

export const approvalLinkUses = pgTable('approval_link_uses', {
  /** The link's own random id (`j` in the signed token). */
  linkId: text('link_id').primaryKey(),
  profileId: uuid('profile_id').notNull(),
  engagementId: uuid('engagement_id').notNull(),
  stepId: text('step_id').notNull(),
  /** `accept` or `reject`. */
  action: text('action').notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }).notNull().defaultNow(),
});
